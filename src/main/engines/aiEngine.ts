import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { AppSettings, CapabilityReport, MediaProbe } from '../../shared/types';
import {
  commitTempFileAtomic,
  createSiblingTempPath,
  createTempPath,
  ensureDirectory,
  getFreeDiskSpaceBytes,
  safeUnlink,
} from '../security/paths';
import { runFfmpeg, runFfprobeRaw } from './ffmpegRunner';
import { ModelManager } from './modelManager';

type OrtModule = typeof import('onnxruntime-node');

function loadOrt(): OrtModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('onnxruntime-node') as OrtModule;
}

async function createBestSession(
  ort: OrtModule,
  modelPath: string,
  preferGpu: boolean
): Promise<{ session: import('onnxruntime-node').InferenceSession; backendUsed: 'DirectML GPU' | 'CPU' }> {
  if (preferGpu) {
    try {
      const session = await ort.InferenceSession.create(modelPath, {
        executionProviders: ['dml'],
      });
      return { session, backendUsed: 'DirectML GPU' };
    } catch {
      // Fall back transparently to CPU if DirectML does not support a model's graph ops
    }
  }
  const session = await ort.InferenceSession.create(modelPath, {
    executionProviders: ['cpu'],
  });
  return { session, backendUsed: 'CPU' };
}

function rgbToYCbCr(r: number, g: number, b: number): [number, number, number] {
  const y = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return [y, cb, cr];
}

function yCbCrToRgb(yNorm: number, cb: number, cr: number): [number, number, number] {
  const y = Math.max(0, Math.min(1, yNorm)) * 255;
  const r = y + 1.402 * (cr - 128);
  const g = y - 0.344136 * (cb - 128) - 0.714136 * (cr - 128);
  const b = y + 1.772 * (cb - 128);
  return [
    Math.max(0, Math.min(255, Math.round(r))),
    Math.max(0, Math.min(255, Math.round(g))),
    Math.max(0, Math.min(255, Math.round(b))),
  ];
}

export async function runAiImageTask(options: {
  inputPath: string;
  outputPath: string;
  task: 'upscale' | 'denoise' | 'bg_remove' | 'restore' | 'face_restore';
  scaleFactor?: 2 | 4;
  modelId?: string;
  useNonAiFallback?: boolean;
  modelManager: ModelManager;
  capabilities: CapabilityReport;
  signal?: AbortSignal;
  onProgress?: (pct: number, step: string) => void;
}): Promise<{ outputPath: string; outputSizeBytes: number; warnings: string[] }> {
  const {
    inputPath,
    outputPath,
    task,
    scaleFactor = 2,
    modelId,
    useNonAiFallback = false,
    modelManager,
    capabilities,
    signal,
    onProgress,
  } = options;

  if (signal?.aborted) throw new Error('CANCELLED');
  const warnings: string[] = [];
  const tempOut = createSiblingTempPath(outputPath);

  try {
    // 1. Background Removal (U2-Net-p ONNX or non-AI border key fallback)
    if (task === 'bg_remove') {
      const targetModelId = modelId ?? 'u2netp-bg-remove';
      const installedPath = !useNonAiFallback ? modelManager.getInstalledModelPath(targetModelId) : null;

      if (installedPath && capabilities.aiEngine.ortAvailable) {
        onProgress?.(10, 'Loading U2-Net-p segmentation model...');
        const ort = loadOrt();
        const { session, backendUsed } = await createBestSession(
          ort,
          installedPath,
          capabilities.aiEngine.gpuAccelerated
        );

        const orig = await sharp(inputPath).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const origW = orig.info.width;
        const origH = orig.info.height;

        const { data: resizedRgb } = await sharp(inputPath)
          .rotate()
          .removeAlpha()
          .resize(320, 320, { fit: 'fill' })
          .raw()
          .toBuffer({ resolveWithObject: true });

        // ImageNet normalization NCHW [1, 3, 320, 320]
        const mean = [0.485, 0.456, 0.406];
        const std = [0.229, 0.224, 0.225];
        const inputArr = new Float32Array(3 * 320 * 320);
        const planeSize = 320 * 320;
        for (let i = 0; i < planeSize; i++) {
          inputArr[i] = (resizedRgb[i * 3]! / 255 - mean[0]!) / std[0]!;
          inputArr[planeSize + i] = (resizedRgb[i * 3 + 1]! / 255 - mean[1]!) / std[1]!;
          inputArr[2 * planeSize + i] = (resizedRgb[i * 3 + 2]! / 255 - mean[2]!) / std[2]!;
        }

        if (signal?.aborted) throw new Error('CANCELLED');
        onProgress?.(45, `Running subject segmentation (${backendUsed})...`);
        const inputName = session.inputNames[0] ?? 'input.1';
        const outputName = session.outputNames[0] ?? '1959';
        const res = await session.run({ [inputName]: new ort.Tensor('float32', inputArr, [1, 3, 320, 320]) });
        const matteData = res[outputName]?.data as Float32Array;

        let minV = Infinity;
        let maxV = -Infinity;
        for (let i = 0; i < matteData.length; i++) {
          const v = matteData[i]!;
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
        const span = Math.max(1e-6, maxV - minV);
        const matte8 = Buffer.alloc(planeSize);
        for (let i = 0; i < planeSize; i++) {
          matte8[i] = Math.max(0, Math.min(255, Math.round(((matteData[i]! - minV) / span) * 255)));
        }

        onProgress?.(80, 'Compositing full-resolution alpha mask...');
        const fullMask = await sharp(matte8, { raw: { width: 320, height: 320, channels: 1 } })
          .resize(origW, origH, { kernel: 'cubic' })
          .raw()
          .toBuffer();

        const rgbaOut = Buffer.from(orig.data);
        for (let p = 0; p < origW * origH; p++) {
          const srcAlpha = rgbaOut[p * 4 + 3]!;
          rgbaOut[p * 4 + 3] = Math.round((srcAlpha * fullMask[p]!) / 255);
        }

        await sharp(rgbaOut, { raw: { width: origW, height: origH, channels: 4 } })
          .png()
          .toFile(tempOut);

        commitTempFileAtomic(tempOut, outputPath);
        warnings.push(`AI Background Removal executed locally via ${backendUsed} (U2-Net-p).`);
        onProgress?.(100, 'Background removed.');
        return { outputPath, outputSizeBytes: fs.statSync(outputPath).size, warnings };
      }

      // Non-AI fallback: corner-sampled chroma/background distance keying
      onProgress?.(30, 'Applying traditional corner-sampled background removal fallback...');
      const orig = await sharp(inputPath).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const w = orig.info.width;
      const h = orig.info.height;
      const rgba = Buffer.from(orig.data);
      const corners = [
        0,
        (w - 1) * 4,
        ((h - 1) * w) * 4,
        ((h - 1) * w + (w - 1)) * 4,
      ];
      let bgR = 0;
      let bgG = 0;
      let bgB = 0;
      for (const idx of corners) {
        bgR += rgba[idx]!;
        bgG += rgba[idx + 1]!;
        bgB += rgba[idx + 2]!;
      }
      bgR /= 4;
      bgG /= 4;
      bgB /= 4;

      const threshold = 42;
      for (let i = 0; i < rgba.length; i += 4) {
        const dr = rgba[i]! - bgR;
        const dg = rgba[i + 1]! - bgG;
        const db = rgba[i + 2]! - bgB;
        const dist = Math.sqrt(dr * dr + dg * dg + db * db);
        if (dist < threshold) {
          rgba[i + 3] = 0;
        } else if (dist < threshold + 18) {
          rgba[i + 3] = Math.round(((dist - threshold) / 18) * 255);
        }
      }
      await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toFile(tempOut);
      commitTempFileAtomic(tempOut, outputPath);
      warnings.push('Used non-AI border color-key fallback (install U2-Net-p in Settings for general subject segmentation).');
      onProgress?.(100, 'Background keyed.');
      return { outputPath, outputSizeBytes: fs.statSync(outputPath).size, warnings };
    }

    // 2. Super-Resolution Upscale (ESPCN-x3 or Swin2SR-x2 or Lanczos3 fallback)
    const srModelId = modelId ?? (modelManager.getInstalledModelPath('swin2sr-x2') ? 'swin2sr-x2' : 'espcn-x3-sr');
    const srPath = !useNonAiFallback ? modelManager.getInstalledModelPath(srModelId) : null;

    if (task === 'upscale' && srPath && capabilities.aiEngine.ortAvailable) {
      const ort = loadOrt();
      const { session, backendUsed } = await createBestSession(
        ort,
        srPath,
        capabilities.aiEngine.gpuAccelerated
      );

      if (srModelId === 'espcn-x3-sr') {
        const orig = await sharp(inputPath).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const w = orig.info.width;
        const h = orig.info.height;
        const modelScale = 3;
        const outW = w * modelScale;
        const outH = h * modelScale;

        // Convert to Y, Cb, Cr planes
        const yPlane = new Float32Array(w * h);
        const cbPlane = Buffer.alloc(w * h);
        const crPlane = Buffer.alloc(w * h);
        const aPlane = Buffer.alloc(w * h);
        for (let i = 0; i < w * h; i++) {
          const [y, cb, cr] = rgbToYCbCr(orig.data[i * 4]!, orig.data[i * 4 + 1]!, orig.data[i * 4 + 2]!);
          yPlane[i] = y;
          cbPlane[i] = Math.max(0, Math.min(255, Math.round(cb)));
          crPlane[i] = Math.max(0, Math.min(255, Math.round(cr)));
          aPlane[i] = orig.data[i * 4 + 3]!;
        }

        const tileSize = 224;
        const stride = 192;
        const yAccum = new Float32Array(outW * outH);
        const wAccum = new Float32Array(outW * outH);

        const cols = Math.max(1, Math.ceil(Math.max(0, w - tileSize) / stride) + 1);
        const rows = Math.max(1, Math.ceil(Math.max(0, h - tileSize) / stride) + 1);
        const totalTiles = cols * rows;
        let tileIdx = 0;

        for (let ty = 0; ty < rows; ty++) {
          const y0 = Math.min(Math.max(0, h - tileSize), ty * stride);
          for (let tx = 0; tx < cols; tx++) {
            if (signal?.aborted) throw new Error('CANCELLED');
            const x0 = Math.min(Math.max(0, w - tileSize), tx * stride);
            const tileIn = new Float32Array(tileSize * tileSize);

            for (let py = 0; py < tileSize; py++) {
              const sy = Math.min(h - 1, y0 + py);
              for (let px = 0; px < tileSize; px++) {
                const sx = Math.min(w - 1, x0 + px);
                tileIn[py * tileSize + px] = yPlane[sy * w + sx]!;
              }
            }

            const inputTensor = new ort.Tensor('float32', tileIn, [1, 1, tileSize, tileSize]);
            const outMap = await session.run({ [session.inputNames[0] ?? 'input']: inputTensor });
            const outY = outMap[session.outputNames[0] ?? 'output']?.data as Float32Array;

            const outTileSize = tileSize * modelScale;
            for (let py = 0; py < outTileSize; py++) {
              const oy = y0 * modelScale + py;
              if (oy >= outH) continue;
              for (let px = 0; px < outTileSize; px++) {
                const ox = x0 * modelScale + px;
                if (ox >= outW) continue;
                const dstIdx = oy * outW + ox;
                yAccum[dstIdx] = (yAccum[dstIdx] ?? 0) + outY[py * outTileSize + px]!;
                wAccum[dstIdx] = (wAccum[dstIdx] ?? 0) + 1;
              }
            }

            tileIdx++;
            onProgress?.(
              Math.round((tileIdx / totalTiles) * 85),
              `AI Super-Resolution (${backendUsed}) tile ${tileIdx}/${totalTiles}...`
            );
          }
        }

        const cbUp = await sharp(cbPlane, { raw: { width: w, height: h, channels: 1 } })
          .resize(outW, outH, { kernel: 'lanczos3' })
          .raw()
          .toBuffer();
        const crUp = await sharp(crPlane, { raw: { width: w, height: h, channels: 1 } })
          .resize(outW, outH, { kernel: 'lanczos3' })
          .raw()
          .toBuffer();
        const aUp = await sharp(aPlane, { raw: { width: w, height: h, channels: 1 } })
          .resize(outW, outH, { kernel: 'lanczos3' })
          .raw()
          .toBuffer();

        const rgbaUp = Buffer.alloc(outW * outH * 4);
        for (let i = 0; i < outW * outH; i++) {
          const yNorm = yAccum[i]! / Math.max(1, wAccum[i]!);
          const [r, g, b] = yCbCrToRgb(yNorm, cbUp[i]!, crUp[i]!);
          rgbaUp[i * 4] = r;
          rgbaUp[i * 4 + 1] = g;
          rgbaUp[i * 4 + 2] = b;
          rgbaUp[i * 4 + 3] = aUp[i]!;
        }

        let finalImg = sharp(rgbaUp, { raw: { width: outW, height: outH, channels: 4 } });
        if ((scaleFactor as number) !== 3) {
          finalImg = finalImg.resize(w * scaleFactor, h * scaleFactor, { kernel: 'lanczos3' });
        }
        await finalImg.png().toFile(tempOut);
        commitTempFileAtomic(tempOut, outputPath);
        warnings.push(
          `AI-enhanced ${scaleFactor}x super-resolution ran locally via ${backendUsed} (ESPCN-x3). Inferred detail is AI-reconstructed, not original ground-truth pixels.`
        );
        onProgress?.(100, 'AI upscale completed.');
        return { outputPath, outputSizeBytes: fs.statSync(outputPath).size, warnings };
      }

      // Generic RGB NCHW tiled 2x SR (Swin2SR-x2)
      const orig = await sharp(inputPath).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const w = orig.info.width;
      const h = orig.info.height;
      const modelScale = 2;
      const outW = w * modelScale;
      const outH = h * modelScale;
      const tile = 64; // Swin2SR-64 native window-friendly tile
      const stride = 56;
      const rAcc = new Float32Array(outW * outH);
      const gAcc = new Float32Array(outW * outH);
      const bAcc = new Float32Array(outW * outH);
      const wtAcc = new Float32Array(outW * outH);

      const cols = Math.max(1, Math.ceil(Math.max(0, w - tile) / stride) + 1);
      const rows = Math.max(1, Math.ceil(Math.max(0, h - tile) / stride) + 1);
      const total = cols * rows;
      let done = 0;

      for (let ty = 0; ty < rows; ty++) {
        const y0 = Math.min(Math.max(0, h - tile), ty * stride);
        for (let tx = 0; tx < cols; tx++) {
          if (signal?.aborted) throw new Error('CANCELLED');
          const x0 = Math.min(Math.max(0, w - tile), tx * stride);
          const inputArr = new Float32Array(3 * tile * tile);
          const plane = tile * tile;

          for (let py = 0; py < tile; py++) {
            const sy = Math.min(h - 1, y0 + py);
            for (let px = 0; px < tile; px++) {
              const sx = Math.min(w - 1, x0 + px);
              const idx = (sy * w + sx) * 4;
              const pIdx = py * tile + px;
              inputArr[pIdx] = orig.data[idx]! / 255;
              inputArr[plane + pIdx] = orig.data[idx + 1]! / 255;
              inputArr[2 * plane + pIdx] = orig.data[idx + 2]! / 255;
            }
          }

          const outMap = await session.run({
            [session.inputNames[0] ?? 'pixel_values']: new ort.Tensor('float32', inputArr, [1, 3, tile, tile]),
          });
          const outTensor = outMap[session.outputNames[0] ?? 'reconstruction']?.data as Float32Array;
          const outTile = tile * modelScale;
          const outPlane = outTile * outTile;

          for (let py = 0; py < outTile; py++) {
            const oy = y0 * modelScale + py;
            if (oy >= outH) continue;
            for (let px = 0; px < outTile; px++) {
              const ox = x0 * modelScale + px;
              if (ox >= outW) continue;
              const op = py * outTile + px;
              const dst = oy * outW + ox;
              rAcc[dst] = (rAcc[dst] ?? 0) + outTensor[op]!;
              gAcc[dst] = (gAcc[dst] ?? 0) + outTensor[outPlane + op]!;
              bAcc[dst] = (bAcc[dst] ?? 0) + outTensor[2 * outPlane + op]!;
              wtAcc[dst] = (wtAcc[dst] ?? 0) + 1;
            }
          }
          done++;
          onProgress?.(Math.round((done / total) * 85), `Swin2SR (${backendUsed}) tile ${done}/${total}...`);
        }
      }

      const rgbaOut = Buffer.alloc(outW * outH * 4);
      for (let i = 0; i < outW * outH; i++) {
        const wt = Math.max(1, wtAcc[i]!);
        rgbaOut[i * 4] = Math.max(0, Math.min(255, Math.round((rAcc[i]! / wt) * 255)));
        rgbaOut[i * 4 + 1] = Math.max(0, Math.min(255, Math.round((gAcc[i]! / wt) * 255)));
        rgbaOut[i * 4 + 2] = Math.max(0, Math.min(255, Math.round((bAcc[i]! / wt) * 255)));
        rgbaOut[i * 4 + 3] = 255;
      }

      let finalImg = sharp(rgbaOut, { raw: { width: outW, height: outH, channels: 4 } });
      if (scaleFactor === 4) {
        finalImg = finalImg.resize(w * 4, h * 4, { kernel: 'lanczos3' });
      }
      await finalImg.png().toFile(tempOut);
      commitTempFileAtomic(tempOut, outputPath);
      warnings.push(
        `AI-enhanced ${scaleFactor}x super-resolution ran locally via ${backendUsed} (Swin2SR-x2). Generated detail is AI-inferred.`
      );
      onProgress?.(100, 'AI upscale completed.');
      return { outputPath, outputSizeBytes: fs.statSync(outputPath).size, warnings };
    }

    // 3. Traditional non-AI fallback for upscale / denoise / restore / face_restore
    onProgress?.(40, `Running non-AI fallback for ${task}...`);
    const meta = await sharp(inputPath).rotate().metadata();
    let work = sharp(inputPath).rotate();
    if (task === 'upscale') {
      const targetW = (meta.width ?? 640) * scaleFactor;
      const targetH = (meta.height ?? 480) * scaleFactor;
      work = work.resize(targetW, targetH, { kernel: 'lanczos3' }).sharpen({ sigma: 0.75, m1: 0.8, m2: 1.8 });
      warnings.push(`Upscaled ${scaleFactor}x using non-AI Lanczos3 + edge-aware sharpening fallback.`);
    } else {
      work = work.median(3).normalize().sharpen({ sigma: 0.7 });
      warnings.push(
        `Applied non-AI noise reduction & contrast restoration fallback (no dedicated ${task} ONNX model installed).`
      );
    }
    await work.png().toFile(tempOut);
    commitTempFileAtomic(tempOut, outputPath);
    onProgress?.(100, 'Enhancement completed.');
    return { outputPath, outputSizeBytes: fs.statSync(outputPath).size, warnings };
  } catch (err) {
    safeUnlink(tempOut);
    throw err;
  }
}

export async function runAiVideoUpscale(options: {
  inputPath: string;
  outputPath: string;
  probe: MediaProbe;
  scaleFactor: 2 | 4;
  previewDurationSec?: number;
  modelId?: string;
  modelManager: ModelManager;
  settings: AppSettings;
  capabilities: CapabilityReport;
  signal?: AbortSignal;
  onProgress?: (pct: number, step: string) => void;
}): Promise<{ outputPath: string; outputSizeBytes: number; warnings: string[] }> {
  const {
    inputPath,
    outputPath,
    probe,
    scaleFactor,
    previewDurationSec,
    modelId,
    modelManager,
    settings,
    capabilities,
    signal,
    onProgress,
  } = options;

  if (!capabilities.ffmpeg.available) {
    throw new Error('FFmpeg is required for video AI processing.');
  }

  const workDir = createTempPath(settings.tempDir, '.vidai');
  ensureDirectory(workDir);
  const inFramesDir = ensureDirectory(path.join(workDir, 'in'));
  const outFramesDir = ensureDirectory(path.join(workDir, 'out'));
  const tempOut = createSiblingTempPath(outputPath);

  try {
    const dur = previewDurationSec ? Math.min(previewDurationSec, probe.durationSec ?? previewDurationSec) : (probe.durationSec ?? 5);
    const fps = probe.frameRate ?? 24;
    const estFrames = Math.ceil(dur * fps);
    const estBytesNeeded = estFrames * (probe.width ?? 1280) * (probe.height ?? 720) * scaleFactor * 0.6;
    const freeBytes = getFreeDiskSpaceBytes(settings.tempDir);
    if (freeBytes >= 0 && freeBytes < estBytesNeeded) {
      throw new Error(
        `Insufficient temporary disk space (~${Math.round(estBytesNeeded / (1024 * 1024))} MB estimated, ${Math.round(freeBytes / (1024 * 1024))} MB available). Try a shorter preview segment.`
      );
    }

    onProgress?.(5, 'Extracting frames for local AI upscaling...');
    const extractArgs = ['-y'];
    if (previewDurationSec && previewDurationSec > 0) extractArgs.push('-t', String(previewDurationSec));
    extractArgs.push('-i', inputPath, path.join(inFramesDir, 'frame_%06d.png'));

    await runFfmpeg({
      ffmpegPath: capabilities.ffmpeg.path,
      durationSec: dur,
      signal,
      args: extractArgs,
    });

    const frames = fs.readdirSync(inFramesDir).filter((f) => f.endsWith('.png')).sort();
    if (frames.length === 0) throw new Error('No frames extracted from video.');

    const warnings: string[] = [];
    for (let i = 0; i < frames.length; i++) {
      if (signal?.aborted) throw new Error('CANCELLED');
      const f = frames[i]!;
      const res = await runAiImageTask({
        inputPath: path.join(inFramesDir, f),
        outputPath: path.join(outFramesDir, f),
        task: 'upscale',
        scaleFactor,
        modelId,
        modelManager,
        capabilities,
        signal,
      });
      if (i === 0) warnings.push(...res.warnings);
      onProgress?.(10 + Math.round(((i + 1) / frames.length) * 75), `Upscaling frame ${i + 1}/${frames.length}...`);
    }

    onProgress?.(88, 'Re-encoding upscaled frames with original audio...');
    const reencodeArgs = [
      '-y',
      '-framerate',
      String(fps),
      '-i',
      path.join(outFramesDir, 'frame_%06d.png'),
      '-i',
      inputPath,
      '-map',
      '0:v:0',
      '-map',
      '1:a?',
      '-c:v',
      'libx264',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'copy',
      '-shortest',
      '-movflags',
      '+faststart',
      tempOut,
    ];
    await runFfmpeg({
      ffmpegPath: capabilities.ffmpeg.path,
      durationSec: dur,
      signal,
      args: reencodeArgs,
    });

    await runFfprobeRaw(capabilities.ffmpeg.ffprobePath, tempOut);
    commitTempFileAtomic(tempOut, outputPath);
    onProgress?.(100, 'AI video export complete.');
    return {
      outputPath,
      outputSizeBytes: fs.statSync(outputPath).size,
      warnings,
    };
  } catch (err) {
    safeUnlink(tempOut);
    throw err;
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}
