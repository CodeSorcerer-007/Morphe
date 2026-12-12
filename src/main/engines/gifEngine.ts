import fs from 'node:fs';
import path from 'node:path';
import type {
  AppSettings,
  CapabilityReport,
  GifOperationSpec,
  MediaProbe,
} from '../../shared/types';
import {
  commitTempFileAtomic,
  createSiblingTempPath,
  createTempPath,
  ensureDirectory,
  safeUnlink,
} from '../security/paths';
import { runFfmpeg, runFfprobeRaw } from './ffmpegRunner';

export async function processGifOperation(options: {
  inputPath: string;
  inputPaths?: string[];
  outputPath: string;
  probe: MediaProbe;
  spec: GifOperationSpec;
  settings: AppSettings;
  capabilities: CapabilityReport;
  signal?: AbortSignal;
  onProgress?: (pct: number, step: string) => void;
}): Promise<{ outputPath: string; outputSizeBytes: number; warnings: string[] }> {
  const { inputPath, inputPaths, outputPath, probe, spec, settings, capabilities, signal, onProgress } = options;
  if (!capabilities.ffmpeg.available) {
    throw new Error('FFmpeg is required for GIF and frame sequence operations.');
  }

  const ffmpegPath = capabilities.ffmpeg.path;
  const ffprobePath = capabilities.ffmpeg.ffprobePath;
  const warnings: string[] = [];

  // 1. Extract frames from GIF or Video
  if (spec.action === 'extract_frames') {
    const parsed = path.parse(outputPath);
    const framesDir = ensureDirectory(path.join(parsed.dir, `${parsed.name}_frames`));
    const ext = spec.frameFormat ?? 'png';
    const args: string[] = ['-y'];
    if (spec.startSec !== undefined && spec.startSec > 0) args.push('-ss', String(spec.startSec));
    if (spec.endSec !== undefined && spec.endSec > (spec.startSec ?? 0)) args.push('-to', String(spec.endSec));
    args.push('-i', inputPath);
    if (spec.fps > 0) args.push('-vf', `fps=${spec.fps}`);
    args.push(path.join(framesDir, `frame_%05d.${ext}`));

    await runFfmpeg({
      ffmpegPath,
      durationSec: probe.durationSec,
      signal,
      args,
      onProgress: (p) => onProgress?.(p.pct, 'Extracting frames...'),
    });

    const frames = fs.readdirSync(framesDir).filter((f) => f.endsWith(`.${ext}`)).sort();
    if (frames.length === 0) throw new Error('No frames were extracted.');
    const firstFrame = path.join(framesDir, frames[0]!);
    const totalBytes = frames.reduce((acc, f) => acc + fs.statSync(path.join(framesDir, f)).size, 0);
    return {
      outputPath: firstFrame,
      outputSizeBytes: totalBytes,
      warnings: [`Extracted ${frames.length} frames into ${framesDir}`],
    };
  }

  // 2. Contact sheet from video/GIF
  if (spec.action === 'contact_sheet') {
    const cols = Math.max(1, spec.columns ?? 4);
    const rows = 4;
    const totalTiles = cols * rows;
    const dur = Math.max(1, probe.durationSec ?? 10);
    const fpsSample = totalTiles / dur;
    const tileW = spec.width ?? 320;
    const tempOut = createSiblingTempPath(outputPath);
    try {
      await runFfmpeg({
        ffmpegPath,
        signal,
        args: [
          '-y',
          '-i',
          inputPath,
          '-vf',
          `fps=${fpsSample.toFixed(4)},scale=${tileW}:-1,tile=${cols}x${rows}`,
          '-frames:v',
          '1',
          tempOut,
        ],
        onProgress: (p) => onProgress?.(p.pct, 'Generating contact sheet...'),
      });
      commitTempFileAtomic(tempOut, outputPath);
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

  // 3. GIF to MP4 or WebM
  if (spec.action === 'gif_to_video') {
    const tempOut = createSiblingTempPath(outputPath);
    const fmt = spec.targetVideoFormat ?? 'mp4';
    const args = ['-y', '-i', inputPath];
    const filters: string[] = ['scale=trunc(iw/2)*2:trunc(ih/2)*2'];
    if (spec.speedFactor !== 1) filters.push(`setpts=PTS/${spec.speedFactor.toFixed(3)}`);
    if (spec.reverse) filters.push('reverse');
    args.push('-vf', filters.join(','));
    if (fmt === 'webm') {
      args.push('-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0', '-pix_fmt', 'yuv420p');
    } else {
      args.push('-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart');
    }
    args.push(tempOut);
    try {
      await runFfmpeg({
        ffmpegPath,
        durationSec: probe.durationSec,
        signal,
        args,
        onProgress: (p) => onProgress?.(p.pct, `Converting GIF to ${fmt.toUpperCase()}...`),
      });
      await runFfprobeRaw(ffprobePath, tempOut);
      commitTempFileAtomic(tempOut, outputPath);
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

  // 4. Video -> GIF, Images -> GIF, or Optimize/Edit GIF (2-pass palettegen/paletteuse)
  const tempOut = createSiblingTempPath(outputPath);
  const palettePath = createTempPath(settings.tempDir, '.png');
  const listFile = spec.action === 'images_to_gif' ? createTempPath(settings.tempDir, '.txt') : undefined;

  try {
    const chain: string[] = [];
    if (spec.crop?.enabled) {
      chain.push(`crop=${spec.crop.width}:${spec.crop.height}:${spec.crop.x}:${spec.crop.y}`);
    }
    chain.push(`fps=${spec.fps}`);
    if (spec.width && spec.width > 0) {
      chain.push(`scale=${spec.width}:-1:flags=lanczos`);
    }
    if (spec.speedFactor && Math.abs(spec.speedFactor - 1) > 0.01) {
      chain.push(`setpts=PTS/${spec.speedFactor.toFixed(3)}`);
    }
    if (spec.reverse) chain.push('reverse');
    const baseFilter = chain.join(',');

    const buildSourceArgs = (): string[] => {
      const a: string[] = ['-y'];
      if (spec.action === 'images_to_gif' && listFile) {
        const imgs = inputPaths && inputPaths.length > 0 ? inputPaths : [inputPath];
        const frameDur = (1 / Math.max(1, spec.fps)).toFixed(4);
        const content = imgs
          .map((p) => `file '${p.replaceAll("'", "'\\''")}'\nduration ${frameDur}`)
          .join('\n');
        fs.writeFileSync(
          listFile,
          `${content}\nfile '${imgs[imgs.length - 1]!.replaceAll("'", "'\\''")}'\n`,
          'utf8'
        );
        a.push('-f', 'concat', '-safe', '0', '-i', listFile);
      } else {
        if (spec.startSec !== undefined && spec.startSec > 0) a.push('-ss', String(spec.startSec));
        if (spec.endSec !== undefined && spec.endSec > (spec.startSec ?? 0)) a.push('-to', String(spec.endSec));
        a.push('-i', inputPath);
      }
      return a;
    };

    const maxColors = Math.max(4, Math.min(256, Math.round(spec.maxColors)));
    onProgress?.(10, 'Pass 1/2: generating optimal color palette...');
    await runFfmpeg({
      ffmpegPath,
      durationSec: probe.durationSec,
      signal,
      args: [
        ...buildSourceArgs(),
        '-vf',
        `${baseFilter},palettegen=max_colors=${maxColors}:stats_mode=diff`,
        palettePath,
      ],
      onProgress: (p) => onProgress?.(Math.round(p.pct * 0.4), 'Building adaptive GIF palette...'),
    });

    const ditherOpt =
      spec.dither === 'none'
        ? 'none'
        : spec.dither === 'bayer'
          ? 'bayer:bayer_scale=3'
          : spec.dither;

    onProgress?.(45, 'Pass 2/2: encoding GIF frames...');
    await runFfmpeg({
      ffmpegPath,
      durationSec: probe.durationSec,
      signal,
      args: [
        ...buildSourceArgs(),
        '-i',
        palettePath,
        '-lavfi',
        `${baseFilter}[x];[x][1:v]paletteuse=dither=${ditherOpt}:diff_mode=rectangle`,
        '-loop',
        String(spec.loopCount),
        tempOut,
      ],
      onProgress: (p) => onProgress?.(45 + Math.round(p.pct * 0.53), 'Encoding optimized GIF...'),
    });

    await runFfprobeRaw(ffprobePath, tempOut);
    commitTempFileAtomic(tempOut, outputPath);
    onProgress?.(100, 'GIF saved and verified.');
    return {
      outputPath,
      outputSizeBytes: fs.statSync(outputPath).size,
      warnings,
    };
  } catch (err) {
    safeUnlink(tempOut);
    throw err;
  } finally {
    safeUnlink(palettePath);
    safeUnlink(listFile);
  }
}
