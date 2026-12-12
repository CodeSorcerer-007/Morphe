import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import exifr from 'exifr';
import sharp from 'sharp';
type SharpMetadata = Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
import {
  inferMediaKindByExtension,
  SUPPORTED_IMAGE_EXTENSIONS,
  SUPPORTED_VIDEO_EXTENSIONS,
} from '../../shared/formats';
import type {
  MediaChapterInfo,
  MediaMetadataSummary,
  MediaProbe,
  MediaStreamInfo,
} from '../../shared/types';
import { ensureDirectory, validateInputPath } from '../security/paths';
import { sanitizeSvgContent } from '../security/svgSanitizer';
import { runFfprobeRaw } from './ffmpegRunner';

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function formatAspectRatio(w?: number, h?: number): string | undefined {
  if (!w || !h || w <= 0 || h <= 0) return undefined;
  const g = gcd(w, h);
  return `${Math.round(w / g)}:${Math.round(h / g)}`;
}

function parseFrameRate(rateStr?: string): number | undefined {
  if (!rateStr) return undefined;
  const parts = rateStr.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && Number.isFinite(num / den)) {
      return Math.round((num / den) * 1000) / 1000;
    }
  }
  const val = Number(rateStr);
  return Number.isFinite(val) && val > 0 ? val : undefined;
}

function readIcoHeaderDimensions(buf: Buffer): { width: number; height: number; count: number } | null {
  if (buf.length < 22) return null;
  const reserved = buf.readUInt16LE(0);
  const type = buf.readUInt16LE(2);
  const count = buf.readUInt16LE(4);
  if (reserved !== 0 || type !== 1 || count <= 0) return null;
  let maxW = 0;
  let maxH = 0;
  for (let i = 0; i < count && 6 + (i + 1) * 16 <= buf.length; i++) {
    const off = 6 + i * 16;
    const w = buf.readUInt8(off) || 256;
    const h = buf.readUInt8(off + 1) || 256;
    if (w >= maxW) {
      maxW = w;
      maxH = h;
    }
  }
  return { width: maxW, height: maxH, count };
}

function readBmpHeaderDimensions(buf: Buffer): { width: number; height: number; bitDepth: number } | null {
  if (buf.length < 30) return null;
  if (buf.toString('ascii', 0, 2) !== 'BM') return null;
  const width = Math.abs(buf.readInt32LE(18));
  const height = Math.abs(buf.readInt32LE(22));
  const bitDepth = buf.readUInt16LE(28);
  return { width, height, bitDepth };
}

async function generateImageThumbnail(
  filePath: string,
  cacheDir: string,
  ext: string,
  modifiedMs: number
): Promise<string | undefined> {
  try {
    ensureDirectory(cacheDir);
    const key = crypto
      .createHash('sha1')
      .update(`${filePath}:${modifiedMs}:thumb`)
      .digest('hex');
    const outPath = path.join(cacheDir, `${key}.webp`);
    if (fs.existsSync(outPath)) {
      return `morphe-media://cache/${key}.webp`;
    }

    if (ext === '.svg') {
      const raw = fs.readFileSync(filePath, 'utf8');
      const { sanitized } = sanitizeSvgContent(raw);
      await sharp(Buffer.from(sanitized, 'utf8'))
        .resize(240, 240, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toFile(outPath);
      return `morphe-media://cache/${key}.webp`;
    }

    await sharp(filePath, { failOn: 'none', animated: false })
      .rotate()
      .resize(240, 240, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(outPath);
    return `morphe-media://cache/${key}.webp`;
  } catch {
    return undefined;
  }
}

export async function probeMediaFile(
  rawFilePath: string,
  options: {
    ffprobePath?: string;
    ffmpegPath?: string;
    previewCacheDir: string;
    generateThumbnail?: boolean;
  }
): Promise<MediaProbe> {
  const check = validateInputPath(rawFilePath);
  const parsed = path.parse(rawFilePath);
  const ext = parsed.ext.toLowerCase();
  const baseId = crypto.createHash('sha1').update(check.resolvedPath || rawFilePath).digest('hex').slice(0, 16);

  const emptyMeta: MediaMetadataSummary = {
    hasExif: false,
    hasGps: false,
    tags: {},
  };

  if (!check.valid) {
    return {
      id: baseId,
      filePath: rawFilePath,
      fileName: parsed.base,
      ext,
      sizeBytes: 0,
      modifiedMs: 0,
      kind: inferMediaKindByExtension(ext),
      status: 'corrupt',
      statusReason: check.error ?? 'File unavailable',
      format: ext.replace(/^\./, '') || 'unknown',
      streams: [],
      chapters: [],
      metadata: emptyMeta,
      warnings: [],
      errors: [check.error ?? 'File cannot be read.'],
    };
  }

  if (check.sizeBytes === 0) {
    return {
      id: baseId,
      filePath: check.resolvedPath,
      fileName: parsed.base,
      ext,
      sizeBytes: 0,
      modifiedMs: check.modifiedMs,
      kind: inferMediaKindByExtension(ext),
      status: 'incomplete',
      statusReason: 'File is 0 bytes (empty or incomplete download).',
      format: ext.replace(/^\./, ''),
      streams: [],
      chapters: [],
      metadata: emptyMeta,
      warnings: [],
      errors: ['File size is 0 bytes.'],
    };
  }

  const kindGuess = inferMediaKindByExtension(ext);

  // Image / GIF inspection path
  if (kindGuess === 'image' || kindGuess === 'gif') {
    const warnings: string[] = [];
    const errors: string[] = [];

    if (ext === '.heic' || ext === '.heif') {
      return {
        id: baseId,
        filePath: check.resolvedPath,
        fileName: parsed.base,
        ext,
        sizeBytes: check.sizeBytes,
        modifiedMs: check.modifiedMs,
        kind: 'image',
        status: 'unsupported',
        statusReason: 'HEIC/HEIF decoding is unavailable in the bundled LGPL libvips / FFmpeg Essentials build.',
        format: 'heic',
        streams: [],
        chapters: [],
        metadata: emptyMeta,
        warnings: ['HEIF/HEIC requires a system or external patent-licensed decoder not bundled in this build.'],
        errors: [],
      };
    }

    if (['.dng', '.cr2', '.nef', '.arw'].includes(ext)) {
      return {
        id: baseId,
        filePath: check.resolvedPath,
        fileName: parsed.base,
        ext,
        sizeBytes: check.sizeBytes,
        modifiedMs: check.modifiedMs,
        kind: 'image',
        status: 'unsupported',
        statusReason: `Camera RAW (${ext.toUpperCase()}) decoding requires LibRaw/dcraw, which is not bundled in this release.`,
        format: ext.replace(/^\./, ''),
        streams: [],
        chapters: [],
        metadata: emptyMeta,
        warnings: [`RAW camera format ${ext.toUpperCase()} is currently unsupported without external LibRaw.`],
        errors: [],
      };
    }

    if (ext === '.ico') {
      const buf = fs.readFileSync(check.resolvedPath);
      const ico = readIcoHeaderDimensions(buf);
      if (!ico) {
        return {
          id: baseId,
          filePath: check.resolvedPath,
          fileName: parsed.base,
          ext,
          sizeBytes: check.sizeBytes,
          modifiedMs: check.modifiedMs,
          kind: 'image',
          status: 'corrupt',
          statusReason: 'Invalid or truncated ICO header.',
          format: 'ico',
          streams: [],
          chapters: [],
          metadata: emptyMeta,
          warnings: [],
          errors: ['ICO header verification failed.'],
        };
      }
      return {
        id: baseId,
        filePath: check.resolvedPath,
        fileName: parsed.base,
        ext,
        sizeBytes: check.sizeBytes,
        modifiedMs: check.modifiedMs,
        kind: 'image',
        status: 'ready',
        format: 'ico',
        width: ico.width,
        height: ico.height,
        aspectRatio: formatAspectRatio(ico.width, ico.height),
        hasAlpha: true,
        frameCount: ico.count,
        streams: [],
        chapters: [],
        metadata: emptyMeta,
        warnings: [],
        errors: [],
      };
    }

    if (ext === '.bmp') {
      const buf = fs.readFileSync(check.resolvedPath);
      const bmp = readBmpHeaderDimensions(buf);
      if (!bmp) {
        return {
          id: baseId,
          filePath: check.resolvedPath,
          fileName: parsed.base,
          ext,
          sizeBytes: check.sizeBytes,
          modifiedMs: check.modifiedMs,
          kind: 'image',
          status: 'corrupt',
          statusReason: 'Invalid BMP file header.',
          format: 'bmp',
          streams: [],
          chapters: [],
          metadata: emptyMeta,
          warnings: [],
          errors: ['BMP signature missing or truncated.'],
        };
      }
      return {
        id: baseId,
        filePath: check.resolvedPath,
        fileName: parsed.base,
        ext,
        sizeBytes: check.sizeBytes,
        modifiedMs: check.modifiedMs,
        kind: 'image',
        status: 'ready',
        format: 'bmp',
        width: bmp.width,
        height: bmp.height,
        aspectRatio: formatAspectRatio(bmp.width, bmp.height),
        bitDepth: bmp.bitDepth,
        hasAlpha: bmp.bitDepth === 32,
        streams: [],
        chapters: [],
        metadata: emptyMeta,
        warnings: [],
        errors: [],
      };
    }

    let sharpMeta: SharpMetadata | null = null;
    let status: MediaProbe['status'] = 'ready';
    let statusReason: string | undefined;

    try {
      if (ext === '.svg') {
        const rawSvg = fs.readFileSync(check.resolvedPath, 'utf8');
        const sanitized = sanitizeSvgContent(rawSvg);
        if (sanitized.modified) {
          warnings.push(...sanitized.warnings);
          status = 'warning';
          statusReason = 'Untrusted SVG active scripts/external links stripped during inspection.';
        }
        sharpMeta = await sharp(Buffer.from(sanitized.sanitized, 'utf8'), { failOn: 'warning' }).metadata();
      } else {
        sharpMeta = await sharp(check.resolvedPath, { failOn: 'warning', animated: true }).metadata();
      }
    } catch (strictErr) {
      // Retry leniently to distinguish recoverable warnings vs hard corruption
      try {
        sharpMeta = await sharp(check.resolvedPath, { failOn: 'none', animated: true }).metadata();
        status = 'warning';
        statusReason = strictErr instanceof Error ? strictErr.message : 'Image has minor structural warnings.';
        warnings.push(statusReason);
      } catch (hardErr) {
        const msg = hardErr instanceof Error ? hardErr.message : String(hardErr);
        return {
          id: baseId,
          filePath: check.resolvedPath,
          fileName: parsed.base,
          ext,
          sizeBytes: check.sizeBytes,
          modifiedMs: check.modifiedMs,
          kind: kindGuess,
          status: 'corrupt',
          statusReason: msg,
          format: ext.replace(/^\./, ''),
          streams: [],
          chapters: [],
          metadata: emptyMeta,
          warnings: [],
          errors: [msg],
        };
      }
    }

    // Parse EXIF/GPS safely
    const metadataSummary: MediaMetadataSummary = {
      hasExif: Boolean(sharpMeta.exif),
      hasGps: false,
      dpiX: sharpMeta.density,
      dpiY: sharpMeta.density,
      iccProfileName: sharpMeta.icc ? 'Embedded ICC Profile' : undefined,
      orientation: sharpMeta.orientation,
      tags: {},
    };

    try {
      const parsedExif = await exifr.parse(check.resolvedPath, {
        tiff: true,
        exif: true,
        gps: true,
        icc: false,
        iptc: false,
        xmp: false,
        translateValues: true,
      });
      if (parsedExif && typeof parsedExif === 'object') {
        metadataSummary.hasExif = true;
        if (typeof parsedExif.latitude === 'number' && typeof parsedExif.longitude === 'number') {
          metadataSummary.hasGps = true;
          metadataSummary.gpsLat = parsedExif.latitude;
          metadataSummary.gpsLon = parsedExif.longitude;
        }
        if (parsedExif.Make) metadataSummary.cameraMake = String(parsedExif.Make);
        if (parsedExif.Model) metadataSummary.cameraModel = String(parsedExif.Model);
        if (parsedExif.DateTimeOriginal) {
          metadataSummary.dateTaken =
            parsedExif.DateTimeOriginal instanceof Date
              ? parsedExif.DateTimeOriginal.toISOString()
              : String(parsedExif.DateTimeOriginal);
        }
        for (const [k, v] of Object.entries(parsedExif)) {
          if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
            metadataSummary.tags[k] = v;
          }
        }
      }
    } catch {
      // ignore non-EXIF images
    }

    const pages = sharpMeta.pages ?? 1;
    const isAnimated = pages > 1;
    const pageHeight =
      isAnimated && sharpMeta.pageHeight
        ? sharpMeta.pageHeight
        : sharpMeta.height && isAnimated && sharpMeta.pages
          ? Math.round(sharpMeta.height / sharpMeta.pages)
          : sharpMeta.height;

    const thumbnailUrl = options.generateThumbnail
      ? await generateImageThumbnail(check.resolvedPath, options.previewCacheDir, ext, check.modifiedMs)
      : undefined;

    // For GIF, also grab duration via ffprobe if available
    let durationSec: number | undefined;
    let frameRate: number | undefined;
    if (ext === '.gif' && options.ffprobePath) {
      try {
        const ff = await runFfprobeRaw(options.ffprobePath, check.resolvedPath);
        const fmt = (ff.format ?? {}) as Record<string, unknown>;
        const streams = (ff.streams ?? []) as Array<Record<string, unknown>>;
        const vs = streams.find((s) => s.codec_type === 'video');
        durationSec = fmt.duration ? Number(fmt.duration) : undefined;
        frameRate = parseFrameRate(vs?.avg_frame_rate as string | undefined);
      } catch {
        // ignore
      }
    }

    return {
      id: baseId,
      filePath: check.resolvedPath,
      fileName: parsed.base,
      ext,
      sizeBytes: check.sizeBytes,
      modifiedMs: check.modifiedMs,
      kind: isAnimated && ext === '.gif' ? 'gif' : kindGuess,
      status,
      statusReason,
      format: sharpMeta.format ?? ext.replace(/^\./, ''),
      width: sharpMeta.width,
      height: pageHeight,
      aspectRatio: formatAspectRatio(sharpMeta.width, pageHeight),
      durationSec,
      frameRate,
      bitDepth: sharpMeta.depth === 'ushort' ? 16 : 8,
      colorSpace: sharpMeta.space,
      hasAlpha: Boolean(sharpMeta.hasAlpha),
      isAnimated,
      frameCount: pages,
      streams: [],
      chapters: [],
      metadata: metadataSummary,
      warnings,
      errors,
      thumbnailUrl,
    };
  }

  // Video / Audio inspection via FFprobe
  if (SUPPORTED_VIDEO_EXTENSIONS.has(ext) || kindGuess === 'video') {
    if (!options.ffprobePath || !fs.existsSync(options.ffprobePath)) {
      return {
        id: baseId,
        filePath: check.resolvedPath,
        fileName: parsed.base,
        ext,
        sizeBytes: check.sizeBytes,
        modifiedMs: check.modifiedMs,
        kind: 'video',
        status: 'unsupported',
        statusReason: 'FFprobe is unavailable; cannot inspect video streams.',
        format: ext.replace(/^\./, ''),
        streams: [],
        chapters: [],
        metadata: emptyMeta,
        warnings: [],
        errors: ['FFprobe binary not detected.'],
      };
    }

    try {
      const raw = await runFfprobeRaw(options.ffprobePath, check.resolvedPath);
      const fmt = (raw.format ?? {}) as Record<string, unknown>;
      const rawStreams = (Array.isArray(raw.streams) ? raw.streams : []) as Array<Record<string, unknown>>;
      const rawChapters = (Array.isArray(raw.chapters) ? raw.chapters : []) as Array<Record<string, unknown>>;

      const streams: MediaStreamInfo[] = rawStreams.map((s) => {
        const tags = (s.tags ?? {}) as Record<string, unknown>;
        const disp = (s.disposition ?? {}) as Record<string, number>;
        const rFps = parseFrameRate(s.r_frame_rate as string | undefined);
        const avgFps = parseFrameRate(s.avg_frame_rate as string | undefined);
        const isVfr = Boolean(rFps && avgFps && Math.abs(rFps - avgFps) > 0.25);
        return {
          index: Number(s.index ?? 0),
          type: (s.codec_type as MediaStreamInfo['type']) ?? 'data',
          codec: String(s.codec_name ?? 'unknown'),
          codecLongName: s.codec_long_name ? String(s.codec_long_name) : undefined,
          language: tags.language ? String(tags.language) : undefined,
          title: tags.title ? String(tags.title) : undefined,
          isDefault: disp.default === 1,
          width: typeof s.width === 'number' ? s.width : undefined,
          height: typeof s.height === 'number' ? s.height : undefined,
          frameRate: avgFps ?? rFps,
          isVfr,
          bitRateBps: s.bit_rate ? Number(s.bit_rate) : undefined,
          pixFmt: s.pix_fmt ? String(s.pix_fmt) : undefined,
          colorSpace: s.color_space ? String(s.color_space) : undefined,
          colorTransfer: s.color_transfer ? String(s.color_transfer) : undefined,
          colorPrimaries: s.color_primaries ? String(s.color_primaries) : undefined,
          bitDepth: s.bits_per_raw_sample ? Number(s.bits_per_raw_sample) : undefined,
          channels: typeof s.channels === 'number' ? s.channels : undefined,
          sampleRate: s.sample_rate ? Number(s.sample_rate) : undefined,
        };
      });

      const chapters: MediaChapterInfo[] = rawChapters.map((c, idx) => {
        const tags = (c.tags ?? {}) as Record<string, unknown>;
        return {
          id: Number(c.id ?? idx),
          startSec: Number(c.start_time ?? 0),
          endSec: Number(c.end_time ?? 0),
          title: tags.title ? String(tags.title) : undefined,
        };
      });

      const primaryVideo = streams.find((s) => s.type === 'video');
      const primaryAudio = streams.find((s) => s.type === 'audio');
      const rawVideoObj = rawStreams.find((s) => s.codec_type === 'video') ?? {};
      const sideData = Array.isArray(rawVideoObj.side_data_list)
        ? (rawVideoObj.side_data_list as Array<Record<string, unknown>>)
        : [];
      const rotEntry = sideData.find((d) => typeof d.rotation === 'number');
      const tagsRot = Number((rawVideoObj.tags as Record<string, unknown> | undefined)?.rotate ?? 0);
      const rotationDeg =
        typeof rotEntry?.rotation === 'number'
          ? Math.abs(Math.round(rotEntry.rotation))
          : Number.isFinite(tagsRot)
            ? Math.abs(Math.round(tagsRot))
            : 0;

      const hdrInfo =
        primaryVideo?.colorTransfer === 'smpte2084'
          ? 'HDR10 / PQ'
          : primaryVideo?.colorTransfer === 'arib-std-b67'
            ? 'HLG HDR'
            : undefined;

      const durationSec = fmt.duration ? Number(fmt.duration) : undefined;
      const warnings: string[] = [];
      if (primaryVideo?.isVfr) {
        warnings.push('Variable frame rate (VFR) detected; CFR normalization is recommended when trimming or editing.');
      }
      if (rotationDeg !== 0) {
        warnings.push(`Video contains ${rotationDeg}° rotation metadata.`);
      }

      const formatTags = (fmt.tags ?? {}) as Record<string, unknown>;
      const tagMap: Record<string, string | number | boolean> = {};
      for (const [k, v] of Object.entries(formatTags)) {
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          tagMap[k] = v;
        }
      }

      return {
        id: baseId,
        filePath: check.resolvedPath,
        fileName: parsed.base,
        ext,
        sizeBytes: check.sizeBytes,
        modifiedMs: check.modifiedMs,
        kind: 'video',
        status: warnings.length > 0 ? 'warning' : 'ready',
        statusReason: warnings[0],
        format: String(fmt.format_name ?? ext.replace(/^\./, '')).split(',')[0] ?? ext.replace(/^\./, ''),
        container: String(fmt.format_long_name ?? ext),
        width: primaryVideo?.width,
        height: primaryVideo?.height,
        aspectRatio: formatAspectRatio(primaryVideo?.width, primaryVideo?.height),
        displayAspectRatio: rawVideoObj.display_aspect_ratio
          ? String(rawVideoObj.display_aspect_ratio)
          : undefined,
        durationSec,
        frameRate: primaryVideo?.frameRate,
        isVfr: primaryVideo?.isVfr,
        bitrateBps: fmt.bit_rate ? Number(fmt.bit_rate) : undefined,
        videoCodec: primaryVideo?.codec,
        audioCodec: primaryAudio?.codec,
        bitDepth: primaryVideo?.bitDepth ?? (primaryVideo?.pixFmt?.includes('10') ? 10 : 8),
        colorSpace: primaryVideo?.colorSpace,
        rotationDeg,
        hdrInfo,
        streams,
        chapters,
        metadata: {
          hasExif: Object.keys(tagMap).length > 0,
          hasGps: Boolean(tagMap.location || tagMap['com.apple.quicktime.location.ISO6709']),
          tags: tagMap,
        },
        warnings,
        errors: [],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isEncrypted = /encrypt|drm|protected/i.test(msg);
      return {
        id: baseId,
        filePath: check.resolvedPath,
        fileName: parsed.base,
        ext,
        sizeBytes: check.sizeBytes,
        modifiedMs: check.modifiedMs,
        kind: 'video',
        status: isEncrypted ? 'encrypted' : 'corrupt',
        statusReason: msg,
        format: ext.replace(/^\./, ''),
        streams: [],
        chapters: [],
        metadata: emptyMeta,
        warnings: [],
        errors: [msg],
      };
    }
  }

  return {
    id: baseId,
    filePath: check.resolvedPath,
    fileName: parsed.base,
    ext,
    sizeBytes: check.sizeBytes,
    modifiedMs: check.modifiedMs,
    kind: 'unknown',
    status: 'unsupported',
    statusReason: `File extension "${ext || '(none)'}" is not a supported image or video format.`,
    format: ext.replace(/^\./, '') || 'unknown',
    streams: [],
    chapters: [],
    metadata: emptyMeta,
    warnings: [],
    errors: [`Unsupported format: ${ext || 'unknown'}`],
  };
}

export function isSupportedMediaExtension(ext: string): boolean {
  const lower = ext.toLowerCase();
  return SUPPORTED_IMAGE_EXTENSIONS.has(lower) || SUPPORTED_VIDEO_EXTENSIONS.has(lower);
}
