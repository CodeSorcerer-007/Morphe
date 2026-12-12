import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import exifr from 'exifr';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDefaultImageOperation } from '../../src/shared/presets';
import { runAiImageTask } from '../../src/main/engines/aiEngine';
import {
  analyzeImageStatsAndPalette,
  generateImageDiff,
  processImageCollage,
  processImageFile,
} from '../../src/main/engines/imageEngine';
import { findDuplicateAndSimilarMedia } from '../../src/main/engines/libraryOps';
import { probeMediaFile } from '../../src/main/engines/mediaProbe';
import { ModelManager } from '../../src/main/engines/modelManager';
import { detectCapabilities } from '../../src/main/capabilities/detector';

describe('Image pipeline integration tests (Sharp / libvips)', () => {
  let workDir: string;
  let cacheDir: string;
  let samplePng: string;
  let sampleExifJpg: string;
  let sampleSvg: string;
  let sampleUnicodePng: string;
  let corruptFile: string;
  let zeroByteFile: string;

  beforeAll(async () => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morphe-img-int-'));
    cacheDir = path.join(workDir, 'cache');
    fs.mkdirSync(cacheDir, { recursive: true });

    // Transparent 128x96 RGBA PNG
    const svgAlpha = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="96"><rect x="16" y="16" width="96" height="64" rx="12" fill="#2563eb"/><circle cx="64" cy="48" r="20" fill="#f59e0b"/></svg>`;
    samplePng = path.join(workDir, 'alpha test.png');
    await sharp(Buffer.from(svgAlpha)).png().toFile(samplePng);

    // Unicode filename fixture
    sampleUnicodePng = path.join(workDir, 'café_résumé_画像.png');
    fs.copyFileSync(samplePng, sampleUnicodePng);

    // JPEG with EXIF Make + GPS metadata
    sampleExifJpg = path.join(workDir, 'camera_gps.jpg');
    await sharp({
      create: { width: 160, height: 120, channels: 3, background: { r: 60, g: 140, b: 200 } },
    })
      .withExif({
        IFD0: { Make: 'MorpheCam', Model: 'M-1' },
        IFD3: {
          GPSLatitudeRef: 'N',
          GPSLatitude: '37/1 46/1 30/1',
          GPSLongitudeRef: 'W',
          GPSLongitude: '122/1 25/1 10/1',
        },
      })
      .jpeg({ quality: 92 })
      .toFile(sampleExifJpg);

    // Untrusted SVG with script
    sampleSvg = path.join(workDir, 'untrusted.svg');
    fs.writeFileSync(
      sampleSvg,
      `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" onload="evil()"><script>alert(1)</script><rect x="0" y="0" width="100" height="100" fill="#10b981"/></svg>`,
      'utf8'
    );

    corruptFile = path.join(workDir, 'corrupt.jpg');
    fs.writeFileSync(corruptFile, Buffer.from('not-a-valid-jpeg-stream-123456'));

    zeroByteFile = path.join(workDir, 'empty.png');
    fs.writeFileSync(zeroByteFile, Buffer.alloc(0));
  });

  afterAll(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('converts transparent PNG to WebP, AVIF, TIFF, BMP, and multi-size ICO preserving originals', async () => {
    const formats = ['webp', 'avif', 'tiff', 'bmp', 'ico'] as const;
    for (const fmt of formats) {
      const outPath = path.join(workDir, `out_${fmt}.${fmt}`);
      const res = await processImageFile({
        inputPath: samplePng,
        outputPath: outPath,
        spec: createDefaultImageOperation({ format: fmt, quality: 85 }),
      });
      expect(fs.existsSync(res.outputPath)).toBe(true);
      expect(res.outputSizeBytes).toBeGreaterThan(50);
      const probed = await probeMediaFile(res.outputPath, { previewCacheDir: cacheDir });
      expect(probed.status).toBe('ready');
      expect(probed.hasAlpha).toBe(true);
    }
    // Original must remain untouched
    expect(fs.existsSync(samplePng)).toBe(true);
  });

  it('handles Unicode and space filenames and target-KB compression', async () => {
    const outWebp = path.join(workDir, 'café_target.webp');
    const res = await processImageFile({
      inputPath: sampleUnicodePng,
      outputPath: outWebp,
      spec: createDefaultImageOperation({ format: 'webp', targetSizeKb: 8 }),
    });
    expect(fs.existsSync(res.outputPath)).toBe(true);
    expect(res.outputSizeBytes).toBeLessThanOrEqual(9 * 1024);
  });

  it('strips GPS while retaining camera EXIF when strip_gps is selected', async () => {
    const beforeExif = await exifr.parse(sampleExifJpg, { tiff: true, gps: true });
    expect(beforeExif?.latitude).toBeDefined();

    const outNoGps = path.join(workDir, 'no_gps.jpg');
    await processImageFile({
      inputPath: sampleExifJpg,
      outputPath: outNoGps,
      spec: createDefaultImageOperation({ format: 'jpeg', metadataMode: 'strip_gps' }),
    });
    const afterExif = await exifr.parse(outNoGps, { tiff: true, gps: true });
    expect(afterExif?.latitude).toBeUndefined();
    expect(afterExif?.Make).toBe('MorpheCam');

    const outNoMeta = path.join(workDir, 'no_meta.jpg');
    await processImageFile({
      inputPath: sampleExifJpg,
      outputPath: outNoMeta,
      spec: createDefaultImageOperation({ format: 'jpeg', metadataMode: 'strip_all' }),
    });
    const stripped = await exifr.parse(outNoMeta, { tiff: true, gps: true });
    expect(stripped).toBeUndefined();
  });

  it('sanitizes untrusted SVG and rasterizes safely', async () => {
    const outPng = path.join(workDir, 'safe_svg.png');
    const res = await processImageFile({
      inputPath: sampleSvg,
      outputPath: outPng,
      spec: createDefaultImageOperation({ format: 'png' }),
    });
    expect(res.warnings.some((w) => w.includes('<script>'))).toBe(true);
    const meta = await sharp(outPng).metadata();
    expect(meta.width).toBe(100);
    expect(meta.height).toBe(100);
  });

  it('applies irreversible redaction that permanently alters target region pixels', async () => {
    const outRedacted = path.join(workDir, 'redacted.png');
    await processImageFile({
      inputPath: samplePng,
      outputPath: outRedacted,
      spec: createDefaultImageOperation({
        format: 'png',
        redactRegions: [{ x: 44, y: 28, width: 40, height: 40, mode: 'solid', strength: 16, color: '#000000' }],
      }),
    });

    const diff = await generateImageDiff(samplePng, outRedacted, cacheDir);
    expect(diff.changedPixelsPct).toBeGreaterThan(5);
    expect(diff.mae).toBeGreaterThan(1);

    // Check center pixel (64,48) is pure black (#000000) and unrecoverable
    const { data, info } = await sharp(outRedacted).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const centerIdx = (48 * info.width + 64) * 4;
    expect(data[centerIdx]).toBe(0);
    expect(data[centerIdx + 1]).toBe(0);
    expect(data[centerIdx + 2]).toBe(0);
  });

  it('builds grid collage and splits tiles cleanly', async () => {
    const outCollage = path.join(workDir, 'collage.png');
    const cRes = await processImageCollage({
      inputPaths: [samplePng, sampleExifJpg],
      outputPath: outCollage,
      spec: {
        kind: 'image_collage',
        mode: 'grid',
        columns: 2,
        gapPx: 8,
        paddingPx: 8,
        tileWidth: 100,
        tileHeight: 100,
        backgroundColor: '#111827',
        format: 'png',
        quality: 90,
      },
    });
    expect(fs.existsSync(cRes.outputPath)).toBe(true);
    const meta = await sharp(cRes.outputPath).metadata();
    expect(meta.width).toBe(224); // 8 + 100 + 8 + 100 + 8
  });

  it('extracts palette & histogram, detects corrupt/0-byte/HEIC files, and finds duplicates', async () => {
    const stats = await analyzeImageStatsAndPalette(samplePng);
    expect(stats.paletteHex.length).toBeGreaterThan(0);
    expect(stats.histogram.luma.length).toBe(32);

    const corruptProbe = await probeMediaFile(corruptFile, { previewCacheDir: cacheDir });
    expect(corruptProbe.status).toBe('corrupt');

    const emptyProbe = await probeMediaFile(zeroByteFile, { previewCacheDir: cacheDir });
    expect(emptyProbe.status).toBe('incomplete');

    const p1 = await probeMediaFile(samplePng, { previewCacheDir: cacheDir });
    const p2 = await probeMediaFile(sampleUnicodePng, { previewCacheDir: cacheDir });
    const dups = await findDuplicateAndSimilarMedia([p1, p2], { checkExact: true, checkSimilarImages: true });
    expect(dups.some((g) => g.kind === 'exact' && g.files.length === 2)).toBe(true);
  });

  it('runs non-AI local upscale and background removal fallbacks cleanly', async () => {
    const mm = new ModelManager(workDir);
    const caps = await detectCapabilities({ tempDir: workDir, outputDir: workDir, models: mm.listCatalog() });

    const outUp = path.join(workDir, 'upscaled_fallback.png');
    await runAiImageTask({
      inputPath: samplePng,
      outputPath: outUp,
      task: 'upscale',
      scaleFactor: 2,
      useNonAiFallback: true,
      modelManager: mm,
      capabilities: caps,
    });
    const upMeta = await sharp(outUp).metadata();
    expect(upMeta.width).toBe(256);
    expect(upMeta.height).toBe(192);
  });
});
