import fs from 'node:fs';
import path from 'node:path';
import exifr from 'exifr';
import sharp from 'sharp';
type SharpInstance = ReturnType<typeof sharp>;
type SharpMetadata = Awaited<ReturnType<SharpInstance['metadata']>>;
type SharpOverlay = Parameters<SharpInstance['composite']>[0][number];
import { formatToExtension, IMAGE_FORMAT_MATRIX } from '../../shared/formats';
import type {
  ImageAnnotationShape,
  ImageCollageSpec,
  ImageOperationSpec,
  ImageOutputFormat,
  MediaProbe,
  RedactRegion,
} from '../../shared/types';
import {
  commitTempFileAtomic,
  createSiblingTempPath,
  ensureDirectory,
  preserveFileTimestamps,
  safeUnlink,
} from '../security/paths';
import { sanitizeSvgContent } from '../security/svgSanitizer';

function escapeXml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function decodeBmpToRgba(buf: Buffer): { width: number; height: number; rgba: Buffer } {
  if (buf.length < 54 || buf.toString('ascii', 0, 2) !== 'BM') {
    throw new Error('Invalid BMP file signature.');
  }
  const pixelOffset = buf.readUInt32LE(10);
  const width = buf.readInt32LE(18);
  const rawHeight = buf.readInt32LE(22);
  const topDown = rawHeight < 0;
  const height = Math.abs(rawHeight);
  const bpp = buf.readUInt16LE(28);
  const compression = buf.readUInt32LE(30);

  if (width <= 0 || height <= 0 || (bpp !== 24 && bpp !== 32) || (compression !== 0 && compression !== 3)) {
    throw new Error(`Unsupported BMP layout (${bpp}bpp, compression=${compression}).`);
  }

  const rgba = Buffer.alloc(width * height * 4);
  const bytesPerPixel = bpp / 8;
  const rowStride = Math.floor((bpp * width + 31) / 32) * 4;

  for (let y = 0; y < height; y++) {
    const srcRow = topDown ? y : height - 1 - y;
    const rowStart = pixelOffset + srcRow * rowStride;
    for (let x = 0; x < width; x++) {
      const srcIdx = rowStart + x * bytesPerPixel;
      const dstIdx = (y * width + x) * 4;
      if (srcIdx + bytesPerPixel > buf.length) break;
      rgba[dstIdx] = buf[srcIdx + 2] ?? 0; // R
      rgba[dstIdx + 1] = buf[srcIdx + 1] ?? 0; // G
      rgba[dstIdx + 2] = buf[srcIdx] ?? 0; // B
      rgba[dstIdx + 3] = bpp === 32 ? (buf[srcIdx + 3] ?? 255) : 255; // A
    }
  }
  return { width, height, rgba };
}

export function encodeRgbaToBmp(width: number, height: number, rgba: Buffer): Buffer {
  const rowStride = width * 4;
  const pixelDataSize = rowStride * height;
  const fileSize = 54 + pixelDataSize;
  const buf = Buffer.alloc(fileSize);

  // BITMAPFILEHEADER
  buf.write('BM', 0, 2, 'ascii');
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(54, 10);

  // BITMAPINFOHEADER
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22); // bottom-up
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(32, 28);
  buf.writeUInt32LE(0, 30);
  buf.writeUInt32LE(pixelDataSize, 34);
  buf.writeInt32LE(2835, 38);
  buf.writeInt32LE(2835, 42);

  for (let y = 0; y < height; y++) {
    const dstRow = height - 1 - y;
    for (let x = 0; x < width; x++) {
      const srcIdx = (y * width + x) * 4;
      const dstIdx = 54 + dstRow * rowStride + x * 4;
      buf[dstIdx] = rgba[srcIdx + 2] ?? 0; // B
      buf[dstIdx + 1] = rgba[srcIdx + 1] ?? 0; // G
      buf[dstIdx + 2] = rgba[srcIdx] ?? 0; // R
      buf[dstIdx + 3] = rgba[srcIdx + 3] ?? 255; // A
    }
  }
  return buf;
}

export function decodeLargestIcoEntry(buf: Buffer): Buffer {
  if (buf.length < 22 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) {
    throw new Error('Invalid ICO container.');
  }
  const count = buf.readUInt16LE(4);
  let bestOffset = 0;
  let bestSize = 0;
  let bestWidth = -1;

  for (let i = 0; i < count; i++) {
    const off = 6 + i * 16;
    if (off + 16 > buf.length) break;
    const w = buf.readUInt8(off) || 256;
    const size = buf.readUInt32LE(off + 8);
    const dataOffset = buf.readUInt32LE(off + 12);
    if (w >= bestWidth && dataOffset + size <= buf.length) {
      bestWidth = w;
      bestOffset = dataOffset;
      bestSize = size;
    }
  }

  if (!bestSize) {
    throw new Error('No readable icon entries found inside ICO file.');
  }
  const slice = buf.subarray(bestOffset, bestOffset + bestSize);
  // PNG magic header inside ICO
  if (slice.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) {
    return slice;
  }
  throw new Error('ICO entry uses legacy DIB bitmap encoding without PNG payload.');
}

export async function encodeBufferToIco(pngInput: Buffer, sizes: number[] = [16, 32, 48, 64, 128, 256]): Promise<Buffer> {
  const validSizes = sizes.filter((s) => s >= 16 && s <= 256);
  const targetSizes = validSizes.length > 0 ? validSizes : [16, 32, 48, 256];
  const entriesPng = await Promise.all(
    targetSizes.map((size) =>
      sharp(pngInput)
        .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer()
    )
  );

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entriesPng.length, 4);

  const dirEntries: Buffer[] = [];
  let offset = 6 + entriesPng.length * 16;
  for (let i = 0; i < entriesPng.length; i++) {
    const sz = targetSizes[i]!;
    const data = entriesPng[i]!;
    const entry = Buffer.alloc(16);
    entry.writeUInt8(sz === 256 ? 0 : sz, 0);
    entry.writeUInt8(sz === 256 ? 0 : sz, 1);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += data.length;
  }
  return Buffer.concat([header, ...dirEntries, ...entriesPng]);
}

async function loadInputIntoSharp(
  inputPath: string,
  animated: boolean
): Promise<{ instance: SharpInstance; warnings: string[]; sanitizedSvgText?: string }> {
  const ext = path.extname(inputPath).toLowerCase();
  const warnings: string[] = [];

  if (ext === '.svg') {
    const rawSvg = fs.readFileSync(inputPath, 'utf8');
    const clean = sanitizeSvgContent(rawSvg);
    if (clean.modified) warnings.push(...clean.warnings);
    return {
      instance: sharp(Buffer.from(clean.sanitized, 'utf8'), { density: 72 }),
      warnings,
      sanitizedSvgText: clean.sanitized,
    };
  }

  if (ext === '.bmp') {
    const { width, height, rgba } = decodeBmpToRgba(fs.readFileSync(inputPath));
    return {
      instance: sharp(rgba, { raw: { width, height, channels: 4 } }),
      warnings,
    };
  }

  if (ext === '.ico') {
    const pngEntry = decodeLargestIcoEntry(fs.readFileSync(inputPath));
    return {
      instance: sharp(pngEntry),
      warnings,
    };
  }

  return {
    instance: sharp(inputPath, { failOn: 'none', animated }),
    warnings,
  };
}

function applySmartCompression(
  spec: ImageOperationSpec,
  meta: SharpMetadata
): { effective: ImageOperationSpec; notes: string[] } {
  if (!spec.smartCompress) return { effective: spec, notes: [] };
  const notes: string[] = [];
  const next: ImageOperationSpec = structuredClone(spec);

  const hasAlpha = Boolean(meta.hasAlpha);
  const pixels = (meta.width ?? 1920) * (meta.height ?? 1080);
  const target = spec.smartTarget ?? 'balanced';

  if (next.format === 'same') {
    if (target === 'smallest') {
      next.format = 'avif';
      notes.push('Smart compression chose AVIF for smallest size.');
    } else if (hasAlpha) {
      next.format = 'webp';
      notes.push('Smart compression chose WebP to preserve alpha transparency efficiently.');
    } else if (target === 'high_quality') {
      next.format = 'webp';
      notes.push('Smart compression chose high-quality WebP.');
    } else {
      next.format = 'webp';
      notes.push('Smart compression chose WebP for strong quality-per-byte.');
    }
  }

  const qualityMap = {
    smallest: 58,
    email: 72,
    web: 80,
    balanced: 82,
    high_quality: 92,
  };
  next.quality = qualityMap[target];
  next.chromaSubsampling = target === 'high_quality' ? '4:4:4' : '4:2:0';

  if (target === 'email' && pixels > 2560 * 1440 && !next.resize.enabled) {
    next.resize = {
      enabled: true,
      mode: 'longest',
      edgePx: 1920,
      keepAspect: true,
      fit: 'inside',
      preventUpscale: true,
    };
    notes.push('Smart compression capped longest edge at 1920px for email target.');
  }

  notes.push(`Applied quality ${next.quality} (${target}) with ${next.chromaSubsampling} chroma subsampling.`);
  return { effective: next, notes };
}

function needsPixelToneAdjust(color: ImageOperationSpec['color']): boolean {
  return (
    color.temperature !== 0 ||
    color.tint !== 0 ||
    color.highlights !== 0 ||
    color.shadows !== 0 ||
    color.vibrance !== 0 ||
    color.exposure !== 0 ||
    color.dehaze !== 0 ||
    color.levelsBlack > 0 ||
    color.levelsWhite < 255
  );
}

async function applyPixelToneAdjustBuffer(
  inputBuffer: Buffer,
  color: ImageOperationSpec['color']
): Promise<Buffer> {
  const { data, info } = await sharp(inputBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const out = Buffer.from(data);
  const expMul = Math.pow(2, color.exposure);
  const tempShift = (color.temperature / 100) * 32;
  const tintShift = (color.tint / 100) * 28;
  const black = color.levelsBlack;
  const white = Math.max(black + 1, color.levelsWhite);
  const levelScale = 255 / (white - black);
  const vibranceAmt = color.vibrance / 100;
  const shadowAmt = color.shadows / 100;
  const highlightAmt = color.highlights / 100;
  const dehazeAmt = color.dehaze / 100;

  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

  for (let i = 0; i < out.length; i += 4) {
    let r = out[i]!;
    let g = out[i + 1]!;
    let b = out[i + 2]!;

    // Levels & exposure
    r = (r - black) * levelScale * expMul;
    g = (g - black) * levelScale * expMul;
    b = (b - black) * levelScale * expMul;

    // Temperature (warm R / cool B) & Tint (green/magenta)
    r += tempShift - tintShift * 0.4;
    g += tintShift;
    b -= tempShift + tintShift * 0.4;

    // Dehaze simple local black-point & midtone contrast boost
    if (dehazeAmt > 0) {
      const minCh = Math.min(r, g, b);
      const lift = minCh * dehazeAmt * 0.28;
      r = (r - lift) * (1 + dehazeAmt * 0.22);
      g = (g - lift) * (1 + dehazeAmt * 0.22);
      b = (b - lift) * (1 + dehazeAmt * 0.22);
    }

    // Shadows & highlights luminance curve
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (shadowAmt !== 0 && lum < 0.5) {
      const weight = (0.5 - lum) * 2;
      const delta = shadowAmt * weight * 55;
      r += delta;
      g += delta;
      b += delta;
    }
    if (highlightAmt !== 0 && lum > 0.5) {
      const weight = (lum - 0.5) * 2;
      const delta = highlightAmt * weight * 55;
      r += delta;
      g += delta;
      b += delta;
    }

    // Vibrance (boosts less-saturated pixels more strongly)
    if (vibranceAmt !== 0) {
      const maxCh = Math.max(r, g, b);
      const avg = (r + g + b) / 3;
      const sat = (maxCh - avg) / 255;
      const boost = vibranceAmt * (1 - Math.min(1, sat * 2.2));
      r += (r - avg) * boost;
      g += (g - avg) * boost;
      b += (b - avg) * boost;
    }

    out[i] = clamp(r);
    out[i + 1] = clamp(g);
    out[i + 2] = clamp(b);
  }

  return sharp(out, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png()
    .toBuffer();
}

async function applyIrreversibleRedactions(
  baseBuffer: Buffer,
  width: number,
  height: number,
  regions: RedactRegion[]
): Promise<Buffer> {
  if (regions.length === 0) return baseBuffer;
  const composites: SharpOverlay[] = [];

  for (const reg of regions) {
    const left = Math.max(0, Math.min(width - 1, Math.round(reg.x)));
    const top = Math.max(0, Math.min(height - 1, Math.round(reg.y)));
    const w = Math.max(1, Math.min(width - left, Math.round(reg.width)));
    const h = Math.max(1, Math.min(height - top, Math.round(reg.height)));

    let patchBuf: Buffer;
    if (reg.mode === 'solid') {
      patchBuf = await sharp({
        create: { width: w, height: h, channels: 4, background: reg.color ?? '#0f172a' },
      })
        .png()
        .toBuffer();
    } else if (reg.mode === 'pixelate') {
      const block = Math.max(4, Math.min(48, Math.round(reg.strength || 14)));
      const smallW = Math.max(1, Math.round(w / block));
      const smallH = Math.max(1, Math.round(h / block));
      const cropped = await sharp(baseBuffer)
        .extract({ left, top, width: w, height: h })
        .resize(smallW, smallH, { kernel: 'nearest' })
        .toBuffer();
      patchBuf = await sharp(cropped)
        .resize(w, h, { kernel: 'nearest' })
        .png()
        .toBuffer();
    } else {
      const sigma = Math.max(2, Math.min(50, reg.strength || 16));
      patchBuf = await sharp(baseBuffer)
        .extract({ left, top, width: w, height: h })
        .blur(sigma)
        .png()
        .toBuffer();
    }

    composites.push({ input: patchBuf, left, top });
  }

  return sharp(baseBuffer).composite(composites).png().toBuffer();
}

function buildAnnotationsSvg(width: number, height: number, shapes: ImageAnnotationShape[]): string {
  const elements = shapes.map((s) => {
    const stroke = escapeXml(s.color || '#ef4444');
    const sw = Math.max(1, s.strokeWidth || 3);
    if (s.kind === 'rect') {
      const x = Math.min(s.x1, s.x2 ?? s.x1);
      const y = Math.min(s.y1, s.y2 ?? s.y1);
      const w = Math.abs((s.x2 ?? s.x1) - s.x1);
      const h = Math.abs((s.y2 ?? s.y1) - s.y1);
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${stroke}" stroke-width="${sw}" rx="4"/>`;
    }
    if (s.kind === 'line') {
      return `<line x1="${s.x1}" y1="${s.y1}" x2="${s.x2 ?? s.x1}" y2="${s.y2 ?? s.y1}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round"/>`;
    }
    if (s.kind === 'arrow') {
      const x2 = s.x2 ?? s.x1;
      const y2 = s.y2 ?? s.y1;
      const angle = Math.atan2(y2 - s.y1, x2 - s.x1);
      const headLen = Math.max(12, sw * 4);
      const ax1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
      const ay1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
      const ax2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
      const ay2 = y2 - headLen * Math.sin(angle + Math.PI / 6);
      return `<g stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" fill="none"><line x1="${s.x1}" y1="${s.y1}" x2="${x2}" y2="${y2}"/><polyline points="${ax1},${ay1} ${x2},${y2} ${ax2},${ay2}"/></g>`;
    }
    const fontSize = Math.max(12, s.fontSize || 28);
    return `<text x="${s.x1}" y="${s.y1}" font-family="Segoe UI, Arial, sans-serif" font-size="${fontSize}" font-weight="600" fill="${stroke}">${escapeXml(s.text ?? '')}</text>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${elements.join('')}</svg>`;
}

async function buildWatermarkOverlay(
  width: number,
  height: number,
  wm: ImageOperationSpec['watermark']
): Promise<SharpOverlay[]> {
  if (!wm.enabled) return [];
  const margin = Math.max(0, wm.marginPx ?? 24);
  const opacity = Math.max(0.05, Math.min(1, wm.opacity ?? 0.45));

  if (wm.mode === 'image' && wm.imagePath && fs.existsSync(wm.imagePath)) {
    const targetW = Math.max(16, Math.round((width * (wm.imageScalePct ?? 20)) / 100));
    const rawMark = await sharp(wm.imagePath)
      .resize({ width: targetW, withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    // Modulate alpha channel by watermark opacity
    const pixels = Buffer.from(rawMark.data);
    for (let i = 3; i < pixels.length; i += 4) {
      pixels[i] = Math.round(pixels[i]! * opacity);
    }
    const markBuf = await sharp(pixels, {
      raw: { width: rawMark.info.width, height: rawMark.info.height, channels: 4 },
    })
      .png()
      .toBuffer();

    const mw = rawMark.info.width;
    const mh = rawMark.info.height;
    if (wm.position === 'tiled') {
      const items: SharpOverlay[] = [];
      for (let y = margin; y < height; y += mh + Math.max(48, Math.round(mh * 0.8))) {
        for (let x = margin; x < width; x += mw + Math.max(48, Math.round(mw * 0.8))) {
          items.push({ input: markBuf, left: x, top: y });
        }
      }
      return items;
    }

    const pos = computeOverlayCoords(width, height, mw, mh, wm.position, margin);
    return [{ input: markBuf, left: pos.left, top: pos.top }];
  }

  const text = escapeXml(wm.text?.trim() || 'Morphe');
  const fontSize = Math.max(10, wm.fontSize ?? Math.max(18, Math.round(width * 0.032)));
  const fill = escapeXml(wm.color ?? '#ffffff');
  const stroke = escapeXml(wm.outlineColor ?? '#000000');
  const fontFamily = escapeXml(wm.fontFamily ?? 'Segoe UI, Arial, sans-serif');

  if (wm.position === 'tiled') {
    const stepX = Math.max(180, text.length * fontSize * 0.9);
    const stepY = Math.max(120, fontSize * 4);
    const lines: string[] = [];
    for (let y = fontSize + margin; y < height; y += stepY) {
      for (let x = margin; x < width; x += stepX) {
        lines.push(
          `<text x="${x}" y="${y}" transform="rotate(-24 ${x} ${y})" font-family="${fontFamily}" font-size="${fontSize}" font-weight="600" fill="${fill}" fill-opacity="${opacity}" stroke="${stroke}" stroke-opacity="${opacity * 0.7}" stroke-width="1.5">${text}</text>`
        );
      }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${lines.join('')}</svg>`;
    return [{ input: Buffer.from(svg, 'utf8'), left: 0, top: 0 }];
  }

  let anchor = 'middle';
  let tx = Math.round(width / 2);
  let ty = Math.round(height / 2);
  if (wm.position === 'top-left') {
    anchor = 'start';
    tx = margin;
    ty = margin + fontSize;
  } else if (wm.position === 'top-right') {
    anchor = 'end';
    tx = width - margin;
    ty = margin + fontSize;
  } else if (wm.position === 'bottom-left') {
    anchor = 'start';
    tx = margin;
    ty = height - margin;
  } else if (wm.position === 'bottom-right') {
    anchor = 'end';
    tx = width - margin;
    ty = height - margin;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><text x="${tx}" y="${ty}" text-anchor="${anchor}" font-family="${fontFamily}" font-size="${fontSize}" font-weight="600" fill="${fill}" fill-opacity="${opacity}" stroke="${stroke}" stroke-opacity="${opacity * 0.8}" stroke-width="${Math.max(1, Math.round(fontSize / 16))}">${text}</text></svg>`;
  return [{ input: Buffer.from(svg, 'utf8'), left: 0, top: 0 }];
}

function computeOverlayCoords(
  canvasW: number,
  canvasH: number,
  itemW: number,
  itemH: number,
  position: ImageOperationSpec['watermark']['position'],
  margin: number
): { left: number; top: number } {
  switch (position) {
    case 'top-left':
      return { left: margin, top: margin };
    case 'top-right':
      return { left: Math.max(0, canvasW - itemW - margin), top: margin };
    case 'bottom-left':
      return { left: margin, top: Math.max(0, canvasH - itemH - margin) };
    case 'bottom-right':
      return {
        left: Math.max(0, canvasW - itemW - margin),
        top: Math.max(0, canvasH - itemH - margin),
      };
    default:
      return {
        left: Math.max(0, Math.round((canvasW - itemW) / 2)),
        top: Math.max(0, Math.round((canvasH - itemH) / 2)),
      };
  }
}

async function encodeToTargetFormat(
  pipeline: SharpInstance,
  format: ImageOutputFormat,
  quality: number,
  spec: ImageOperationSpec,
  preserveAlphaInTiff: boolean
): Promise<Buffer> {
  const q = Math.max(1, Math.min(100, Math.round(quality)));
  switch (format) {
    case 'jpeg':
      return pipeline
        .jpeg({
          quality: q,
          mozjpeg: true,
          progressive: true,
          chromaSubsampling: spec.chromaSubsampling ?? '4:2:0',
        })
        .toBuffer();
    case 'png':
      return pipeline
        .png({
          compressionLevel: Math.max(0, Math.min(9, spec.pngEffort ?? 6)),
          palette: !spec.lossless && q < 100,
          quality: q,
          effort: Math.max(1, Math.min(10, spec.pngEffort ?? 6)),
        })
        .toBuffer();
    case 'webp':
      return pipeline
        .webp({
          quality: q,
          lossless: spec.lossless,
          effort: Math.max(0, Math.min(6, spec.webpEffort ?? 4)),
        })
        .toBuffer();
    case 'avif':
      return pipeline
        .avif({
          quality: q,
          lossless: spec.lossless,
          effort: Math.max(0, Math.min(9, spec.avifEffort ?? 4)),
        })
        .toBuffer();
    case 'tiff':
      return pipeline
        .tiff({
          quality: q,
          compression: spec.lossless || preserveAlphaInTiff ? 'lzw' : 'jpeg',
        })
        .toBuffer();
    case 'gif':
      return pipeline
        .gif({
          effort: 7,
          colours: 256,
        })
        .toBuffer();
    case 'bmp': {
      const { data, info } = await pipeline.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      return encodeRgbaToBmp(info.width, info.height, data);
    }
    case 'ico': {
      const pngBuf = await pipeline.png().toBuffer();
      return encodeBufferToIco(pngBuf, spec.icoSizes);
    }
    case 'svg': {
      return pipeline.png().toBuffer();
    }
  }
}

export async function processImageFile(options: {
  inputPath: string;
  outputPath: string;
  spec: ImageOperationSpec;
  signal?: AbortSignal;
  onProgress?: (pct: number, step: string) => void;
}): Promise<{ outputPath: string; outputSizeBytes: number; warnings: string[] }> {
  const { inputPath, outputPath, signal, onProgress } = options;
  if (signal?.aborted) throw new Error('CANCELLED');

  onProgress?.(10, 'Loading source image...');
  const ext = path.extname(inputPath).toLowerCase();
  const isAnimatedInput = ext === '.gif' || ext === '.webp';

  const loaded = await loadInputIntoSharp(inputPath, isAnimatedInput);
  const warnings = [...loaded.warnings];

  const sourceMeta = await loaded.instance.metadata();
  const { effective, notes } = applySmartCompression(options.spec, sourceMeta);
  warnings.push(...notes);

  const targetFormat: ImageOutputFormat =
    effective.format === 'same'
      ? ((sourceMeta.format === 'heif' ? 'avif' : sourceMeta.format) as ImageOutputFormat) || 'png'
      : effective.format;

  // Special case: sanitized SVG-to-SVG pass-through when no raster transform requested
  if (ext === '.svg' && targetFormat === 'svg' && loaded.sanitizedSvgText !== undefined) {
    const tempOut = createSiblingTempPath(outputPath);
    try {
      fs.writeFileSync(tempOut, loaded.sanitizedSvgText, 'utf8');
      commitTempFileAtomic(tempOut, outputPath);
      if (effective.preserveTimestamps) preserveFileTimestamps(inputPath, outputPath);
      return {
        outputPath,
        outputSizeBytes: fs.statSync(outputPath).size,
        warnings,
      };
    } catch (err) {
      safeUnlink(tempOut);
      throw err;
    }
  }

  const targetDesc = IMAGE_FORMAT_MATRIX[targetFormat];
  const keepAnimated = Boolean(sourceMeta.pages && sourceMeta.pages > 1 && targetDesc.supportsAnimation);

  if (sourceMeta.pages && sourceMeta.pages > 1 && !targetDesc.supportsAnimation) {
    warnings.push(`${targetDesc.label} is static; exported the first frame only.`);
  }

  onProgress?.(25, 'Applying geometry & color pipeline...');
  let work = keepAnimated
    ? (await loadInputIntoSharp(inputPath, true)).instance
    : (await loadInputIntoSharp(inputPath, false)).instance;

  // Always auto-orient first so pixel orientation matches visual appearance even if EXIF is stripped
  if (effective.autoOrient) {
    work = work.rotate();
  }

  // Color space conversion
  if (effective.colorSpace && effective.colorSpace !== 'keep') {
    const spaceMap = {
      srgb: 'srgb',
      p3: 'rgb16',
      cmyk: 'cmyk',
      grey: 'b-w',
    } as const;
    work = work.toColourspace(spaceMap[effective.colorSpace]);
  }

  // Crop before resize
  if (effective.crop.enabled) {
    const preMeta = await sharp(await work.clone().png().toBuffer()).metadata();
    const imgW = preMeta.width ?? 1;
    const imgH = preMeta.height ?? 1;
    const isPct = effective.crop.unit === 'percent';
    const left = Math.max(0, Math.round(isPct ? (effective.crop.x / 100) * imgW : effective.crop.x));
    const top = Math.max(0, Math.round(isPct ? (effective.crop.y / 100) * imgH : effective.crop.y));
    const width = Math.max(
      1,
      Math.min(imgW - left, Math.round(isPct ? (effective.crop.width / 100) * imgW : effective.crop.width))
    );
    const height = Math.max(
      1,
      Math.min(imgH - top, Math.round(isPct ? (effective.crop.height / 100) * imgH : effective.crop.height))
    );
    work = work.extract({ left, top, width, height });
  }

  if (effective.flipV) work = work.flip();
  if (effective.flipH) work = work.flop();
  if (effective.rotateDeg && effective.rotateDeg % 360 !== 0) {
    work = work.rotate(effective.rotateDeg, {
      background: targetDesc.supportsAlpha ? { r: 0, g: 0, b: 0, alpha: 0 } : effective.flattenColor ?? '#ffffff',
    });
  }

  // Resize
  if (effective.resize.enabled) {
    const r = effective.resize;
    const baseMeta = await sharp(await work.clone().png().toBuffer()).metadata();
    const curW = baseMeta.width ?? 1;
    const curH = baseMeta.height ?? 1;
    let targetW: number | undefined;
    let targetH: number | undefined;

    if (r.mode === 'exact') {
      targetW = r.width || undefined;
      targetH = r.height || undefined;
    } else if (r.mode === 'percent') {
      const pct = (r.percent ?? 100) / 100;
      if (pct !== 1) {
        targetW = Math.max(1, Math.round(curW * pct));
        targetH = Math.max(1, Math.round(curH * pct));
      }
    } else if (r.mode === 'longest' && r.edgePx) {
      if (curW >= curH) targetW = r.edgePx;
      else targetH = r.edgePx;
    } else if (r.mode === 'shortest' && r.edgePx) {
      if (curW <= curH) targetW = r.edgePx;
      else targetH = r.edgePx;
    }

    if (targetW || targetH) {
      work = work.resize({
        width: targetW,
        height: targetH,
        fit: r.keepAspect && r.mode === 'exact' ? 'inside' : r.fit,
        withoutEnlargement: Boolean(r.preventUpscale),
        background: r.padColor ?? (targetDesc.supportsAlpha ? { r: 0, g: 0, b: 0, alpha: 0 } : '#ffffff'),
      });
    }
  }

  // Border / padding
  if (effective.border?.enabled && effective.border.paddingPx > 0) {
    const pad = Math.round(effective.border.paddingPx);
    work = work.extend({
      top: pad,
      bottom: pad,
      left: pad,
      right: pad,
      background: effective.border.color || '#000000',
    });
  }

  // Conventional color & enhancement
  const c = effective.color;
  if (c.brightness !== 0 || c.saturation !== 0 || c.hue !== 0) {
    work = work.modulate({
      brightness: Math.max(0.1, 1 + c.brightness / 100),
      saturation: Math.max(0, 1 + c.saturation / 100),
      hue: c.hue,
    });
  }
  if (c.contrast !== 0) {
    const slope = Math.max(0.2, 1 + c.contrast / 100);
    const offset = 128 * (1 - slope);
    work = work.linear(slope, offset);
  }
  if (c.gamma && Math.abs(c.gamma - 1.0) > 0.02) {
    work = work.gamma(Math.max(1.0, Math.min(3.0, c.gamma)));
  }
  if (c.normalize) {
    work = work.normalize();
  }
  if (c.grayscale) {
    work = work.grayscale();
  }
  if (c.denoise > 0) {
    const med = Math.max(3, Math.min(9, Math.round(c.denoise) | 1));
    work = work.median(med);
  }
  if (c.sharpen > 0) {
    work = work.sharpen({ sigma: Math.max(0.3, c.sharpen * 0.6), m1: 1.0, m2: 2.0 });
  }

  if (signal?.aborted) throw new Error('CANCELLED');
  onProgress?.(55, 'Applying pixel filters, redactions, and overlays...');

  // Materialize intermediate buffer when pixel-level ops, redactions, annotations, or watermarks are needed
  const hasPixelOps =
    needsPixelToneAdjust(c) ||
    effective.redactRegions.length > 0 ||
    effective.annotations.length > 0 ||
    effective.watermark.enabled ||
    (effective.border?.enabled && (effective.border.roundedRadiusPx ?? 0) > 0);

  if (hasPixelOps && !keepAnimated) {
    let stageBuf: Buffer = await work.png().toBuffer();
    if (needsPixelToneAdjust(c)) {
      stageBuf = await applyPixelToneAdjustBuffer(stageBuf, c);
    }

    const stageMeta = await sharp(stageBuf).metadata();
    const w = stageMeta.width ?? 1;
    const h = stageMeta.height ?? 1;

    if (effective.redactRegions.length > 0) {
      stageBuf = await applyIrreversibleRedactions(stageBuf, w, h, effective.redactRegions);
    }

    const overlays: SharpOverlay[] = [];
    if (effective.annotations.length > 0) {
      overlays.push({
        input: Buffer.from(buildAnnotationsSvg(w, h, effective.annotations), 'utf8'),
        left: 0,
        top: 0,
      });
    }
    if (effective.watermark.enabled) {
      overlays.push(...(await buildWatermarkOverlay(w, h, effective.watermark)));
    }
    if (overlays.length > 0) {
      stageBuf = await sharp(stageBuf).composite(overlays).png().toBuffer();
    }

    if (effective.border?.enabled && effective.border.roundedRadiusPx > 0) {
      const r = Math.min(Math.floor(Math.min(w, h) / 2), effective.border.roundedRadiusPx);
      const maskSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="0" y="0" width="${w}" height="${h}" rx="${r}" ry="${r}" fill="#fff"/></svg>`;
      stageBuf = await sharp(stageBuf)
        .ensureAlpha()
        .composite([{ input: Buffer.from(maskSvg, 'utf8'), blend: 'dest-in' }])
        .png()
        .toBuffer();
    }

    work = sharp(stageBuf);
  }

  // Transparency flattening warning & handling
  const finalPreMeta = await sharp(await work.clone().toBuffer()).metadata().catch(() => sourceMeta);
  if (finalPreMeta.hasAlpha && !targetDesc.supportsAlpha) {
    warnings.push(`Flattened alpha channel onto ${effective.flattenColor ?? '#ffffff'} for ${targetDesc.label}.`);
    work = work.flatten({ background: effective.flattenColor ?? '#ffffff' });
  }

  // Metadata handling
  if (effective.metadataMode === 'keep' && (targetDesc.supportsExif || targetDesc.supportsIcc)) {
    // Re-attach ICC and non-orientation EXIF cleanly from source if same format supports it
    work = work.keepIccProfile();
    if (sourceMeta.exif && targetDesc.supportsExif) {
      work = work.keepExif();
    }
  } else if (effective.metadataMode === 'strip_gps') {
    work = work.keepIccProfile();
    if (targetDesc.supportsExif) {
      try {
        const parsed = await exifr.parse(inputPath, { tiff: true, exif: true, gps: false });
        if (parsed && typeof parsed === 'object') {
          const ifd0: Record<string, string> = {};
          if (parsed.Make) ifd0.Make = String(parsed.Make);
          if (parsed.Model) ifd0.Model = String(parsed.Model);
          if (parsed.Software) ifd0.Software = String(parsed.Software);
          if (parsed.Copyright) ifd0.Copyright = String(parsed.Copyright);
          if (Object.keys(ifd0).length > 0) {
            work = work.withExif({ IFD0: ifd0 });
          }
        }
      } catch {
        // ignore if source has no readable EXIF
      }
    }
  }

  if (effective.resize.enabled && effective.resize.dpi) {
    work = work.withMetadata({ density: effective.resize.dpi });
  }

  if (signal?.aborted) throw new Error('CANCELLED');
  onProgress?.(78, `Encoding ${targetDesc.label}...`);

  let encodedBuf: Buffer;
  const preserveTiffAlpha = Boolean(finalPreMeta.hasAlpha);
  if (
    effective.targetSizeKb &&
    effective.targetSizeKb > 0 &&
    (targetFormat === 'jpeg' || targetFormat === 'webp' || targetFormat === 'avif')
  ) {
    const targetBytes = effective.targetSizeKb * 1024;
    let low = 12;
    let high = 96;
    let bestBuf: Buffer | null = null;
    for (let iter = 0; iter < 6; iter++) {
      const mid = Math.round((low + high) / 2);
      const attempt = await encodeToTargetFormat(work.clone(), targetFormat, mid, effective, preserveTiffAlpha);
      if (attempt.length <= targetBytes) {
        bestBuf = attempt;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    if (!bestBuf) {
      encodedBuf = await encodeToTargetFormat(work.clone(), targetFormat, 10, effective, preserveTiffAlpha);
      warnings.push(
        `Could not reach ${effective.targetSizeKb} KB without extreme degradation; produced smallest quality-10 output (${Math.round(encodedBuf.length / 1024)} KB).`
      );
    } else {
      encodedBuf = bestBuf;
    }
  } else {
    encodedBuf = await encodeToTargetFormat(work, targetFormat, effective.quality, effective, preserveTiffAlpha);
  }

  // Atomic commit via sibling temporary file
  const tempOut = createSiblingTempPath(outputPath);
  try {
    fs.writeFileSync(tempOut, encodedBuf);
    // Verify the encoded output buffer can actually be decoded cleanly without holding a Windows file handle on tempOut
    if (targetFormat !== 'bmp' && targetFormat !== 'ico' && targetFormat !== 'svg') {
      await sharp(encodedBuf).metadata();
    }
    commitTempFileAtomic(tempOut, outputPath);
    if (effective.preserveTimestamps) {
      preserveFileTimestamps(inputPath, outputPath);
    }
    onProgress?.(100, 'Image saved and verified.');
    return {
      outputPath,
      outputSizeBytes: fs.statSync(outputPath).size,
      warnings: Array.from(new Set(warnings)),
    };
  } catch (err) {
    safeUnlink(tempOut);
    throw err;
  }
}

export async function processImageCollage(options: {
  inputPaths: string[];
  outputPath: string;
  spec: ImageCollageSpec;
  signal?: AbortSignal;
  onProgress?: (pct: number, step: string) => void;
}): Promise<{ outputPath: string; outputSizeBytes: number; warnings: string[] }> {
  const { inputPaths, outputPath, spec, signal, onProgress } = options;
  if (inputPaths.length === 0) throw new Error('No input images provided for collage/tile operation.');

  if (spec.mode === 'split_tiles') {
    const source = inputPaths[0]!;
    const loaded = await loadInputIntoSharp(source, false);
    const meta = await loaded.instance.metadata();
    const w = meta.width ?? 1;
    const h = meta.height ?? 1;
    const cols = Math.max(1, spec.columns || 2);
    const rows = Math.max(1, spec.rows || 2);
    const tileW = Math.floor(w / cols);
    const tileH = Math.floor(h / rows);
    if (tileW < 1 || tileH < 1) {
      throw new Error('Grid dimensions exceed image pixel dimensions.');
    }

    const baseParsed = path.parse(outputPath);
    const tileDir = ensureDirectory(path.join(baseParsed.dir, `${baseParsed.name}_tiles`));
    let firstTilePath = '';
    let totalBytes = 0;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (signal?.aborted) throw new Error('CANCELLED');
        const tileOut = path.join(tileDir, `${baseParsed.name}_r${r + 1}_c${c + 1}${formatToExtension(spec.format)}`);
        const tileBuf = await loaded.instance
          .clone()
          .extract({ left: c * tileW, top: r * tileH, width: tileW, height: tileH })
          .toFormat(spec.format, { quality: spec.quality })
          .toBuffer();
        fs.writeFileSync(tileOut, tileBuf);
        totalBytes += tileBuf.length;
        if (!firstTilePath) firstTilePath = tileOut;
        onProgress?.(Math.round(((r * cols + c + 1) / (rows * cols)) * 95), `Saved tile r${r + 1} c${c + 1}`);
      }
    }

    return {
      outputPath: firstTilePath,
      outputSizeBytes: totalBytes,
      warnings: [`Created ${rows * cols} tile images inside ${tileDir}`],
    };
  }

  // Grid / Contact Sheet / Join Tiles
  const cols = Math.max(1, spec.columns || 3);
  const tileW = spec.tileWidth ?? 360;
  const tileH = spec.tileHeight ?? (spec.mode === 'contact_sheet' ? 240 : 360);
  const labelH = spec.includeLabels ? 28 : 0;
  const gap = Math.max(0, spec.gapPx);
  const pad = Math.max(0, spec.paddingPx);
  const rows = Math.ceil(inputPaths.length / cols);

  const canvasW = pad * 2 + cols * tileW + Math.max(0, cols - 1) * gap;
  const canvasH = pad * 2 + rows * (tileH + labelH) + Math.max(0, rows - 1) * gap;

  const overlays: SharpOverlay[] = [];
  for (let i = 0; i < inputPaths.length; i++) {
    if (signal?.aborted) throw new Error('CANCELLED');
    const file = inputPaths[i]!;
    const col = i % cols;
    const row = Math.floor(i / cols);
    const left = pad + col * (tileW + gap);
    const top = pad + row * (tileH + labelH + gap);

    const loaded = await loadInputIntoSharp(file, false);
    const thumb = await loaded.instance
      .rotate()
      .resize(tileW, tileH, {
        fit: spec.mode === 'join_tiles' ? 'fill' : 'cover',
        background: spec.backgroundColor,
      })
      .png()
      .toBuffer();
    overlays.push({ input: thumb, left, top });

    if (spec.includeLabels) {
      const label = escapeXml(path.basename(file)).slice(0, 32);
      const labelSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tileW}" height="${labelH}"><text x="6" y="19" font-family="Segoe UI, Arial" font-size="13" fill="#e2e8f0">${label}</text></svg>`;
      overlays.push({ input: Buffer.from(labelSvg, 'utf8'), left, top: top + tileH });
    }
    onProgress?.(Math.round(((i + 1) / inputPaths.length) * 80), `Compositing ${path.basename(file)}...`);
  }

  const tempOut = createSiblingTempPath(outputPath);
  try {
    await sharp({
      create: {
        width: canvasW,
        height: canvasH,
        channels: 4,
        background: spec.backgroundColor || '#111827',
      },
    })
      .composite(overlays)
      .toFormat(spec.format, { quality: spec.quality })
      .toFile(tempOut);

    commitTempFileAtomic(tempOut, outputPath);
    onProgress?.(100, 'Collage exported.');
    return {
      outputPath,
      outputSizeBytes: fs.statSync(outputPath).size,
      warnings: [],
    };
  } catch (err) {
    safeUnlink(tempOut);
    throw err;
  }
}

export async function analyzeImageStatsAndPalette(inputPath: string): Promise<{
  width: number;
  height: number;
  channels: number;
  isOpaque: boolean;
  dominantRgb: { r: number; g: number; b: number };
  paletteHex: string[];
  histogram: { r: number[]; g: number[]; b: number[]; luma: number[] };
  channelStats: Array<{ channel: string; min: number; max: number; mean: number; stdev: number }>;
}> {
  const loaded = await loadInputIntoSharp(inputPath, false);
  const stats = await loaded.instance.clone().stats();

  const { data, info } = await loaded.instance
    .clone()
    .rotate()
    .resize(160, 160, { fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const bins = 32;
  const rHist = new Array<number>(bins).fill(0);
  const gHist = new Array<number>(bins).fill(0);
  const bHist = new Array<number>(bins).fill(0);
  const lHist = new Array<number>(bins).fill(0);
  const colorCounts = new Map<string, number>();

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]!;
    if (a < 32) continue;
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    rHist[Math.min(bins - 1, Math.floor((r / 256) * bins))]!++;
    gHist[Math.min(bins - 1, Math.floor((g / 256) * bins))]!++;
    bHist[Math.min(bins - 1, Math.floor((b / 256) * bins))]!++;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    lHist[Math.min(bins - 1, Math.floor((lum / 256) * bins))]!++;

    // Quantize to 24-level buckets for dominant palette extraction
    const qr = Math.min(255, Math.round(r / 24) * 24);
    const qg = Math.min(255, Math.round(g / 24) * 24);
    const qb = Math.min(255, Math.round(b / 24) * 24);
    const hex = `#${qr.toString(16).padStart(2, '0')}${qg.toString(16).padStart(2, '0')}${qb.toString(16).padStart(2, '0')}`;
    colorCounts.set(hex, (colorCounts.get(hex) ?? 0) + 1);
  }

  const paletteHex = Array.from(colorCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([hex]) => hex);

  const channelNames = ['Red', 'Green', 'Blue', 'Alpha'];
  const channelStats = stats.channels.map((ch: { min: number; max: number; mean: number; stdev: number }, idx: number) => ({
    channel: channelNames[idx] ?? `Ch${idx}`,
    min: ch.min,
    max: ch.max,
    mean: Math.round(ch.mean * 10) / 10,
    stdev: Math.round(ch.stdev * 10) / 10,
  }));

  const meta = await loaded.instance.metadata();
  return {
    width: meta.width ?? info.width,
    height: meta.height ?? info.height,
    channels: stats.channels.length,
    isOpaque: stats.isOpaque,
    dominantRgb: stats.dominant,
    paletteHex,
    histogram: { r: rHist, g: gHist, b: bHist, luma: lHist },
    channelStats,
  };
}

export async function generateImageDiff(
  pathA: string,
  pathB: string,
  cacheDir: string
): Promise<{ diffDataUrl: string; mae: number; changedPixelsPct: number }> {
  ensureDirectory(cacheDir);
  const aLoaded = await loadInputIntoSharp(pathA, false);
  const bLoaded = await loadInputIntoSharp(pathB, false);

  const aBuf = await aLoaded.instance.rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const bBuf = await bLoaded.instance
    .rotate()
    .resize(aBuf.info.width, aBuf.info.height, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const diffRaw = Buffer.alloc(aBuf.data.length);
  let sumAbs = 0;
  let changed = 0;
  const totalPixels = aBuf.info.width * aBuf.info.height;

  for (let i = 0; i < aBuf.data.length; i += 4) {
    const dr = Math.abs(aBuf.data[i]! - bBuf.data[i]!);
    const dg = Math.abs(aBuf.data[i + 1]! - bBuf.data[i + 1]!);
    const db = Math.abs(aBuf.data[i + 2]! - bBuf.data[i + 2]!);
    const mean = (dr + dg + db) / 3;
    sumAbs += mean;
    if (mean > 2) changed++;

    // Highlight differences visibly in bright amber-red on dark background
    diffRaw[i] = Math.min(255, dr * 4);
    diffRaw[i + 1] = Math.min(255, dg * 3);
    diffRaw[i + 2] = Math.min(255, db * 4);
    diffRaw[i + 3] = 255;
  }

  const pngOut = await sharp(diffRaw, {
    raw: { width: aBuf.info.width, height: aBuf.info.height, channels: 4 },
  })
    .png()
    .toBuffer();

  return {
    diffDataUrl: `data:image/png;base64,${pngOut.toString('base64')}`,
    mae: Math.round((sumAbs / Math.max(1, totalPixels)) * 100) / 100,
    changedPixelsPct: Math.round((changed / Math.max(1, totalPixels)) * 10000) / 100,
  };
}

export async function generateImagePreviewDataUrl(
  probe: MediaProbe,
  spec: ImageOperationSpec,
  maxDim = 1200
): Promise<{ previewDataUrl: string; isReducedResolution: boolean; warnings: string[] }> {
  const tempPreview = path.join(
    path.dirname(probe.filePath),
    `.morphe-preview-${Date.now()}-${Math.random().toString(16).slice(2)}.webp`
  );
  // Write preview into OS temp dir instead of source directory so source folder is untouched!
  const osTmp = path.join(process.env.TEMP ?? process.cwd(), `morphe-prev-${Date.now()}.webp`);
  try {
    const previewSpec: ImageOperationSpec = structuredClone(spec);
    previewSpec.format = 'webp';
    const isReduced = Math.max(probe.width ?? 0, probe.height ?? 0) > maxDim;
    if (isReduced && !previewSpec.resize.enabled) {
      previewSpec.resize = {
        enabled: true,
        mode: 'longest',
        edgePx: maxDim,
        keepAspect: true,
        fit: 'inside',
        preventUpscale: true,
      };
    }
    const res = await processImageFile({
      inputPath: probe.filePath,
      outputPath: osTmp,
      spec: previewSpec,
    });
    const buf = fs.readFileSync(res.outputPath);
    return {
      previewDataUrl: `data:image/webp;base64,${buf.toString('base64')}`,
      isReducedResolution: isReduced,
      warnings: res.warnings,
    };
  } finally {
    safeUnlink(tempPreview);
    safeUnlink(osTmp);
  }
}
