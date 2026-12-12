import fs from 'node:fs';
import path from 'node:path';
import type {
  AppSettings,
  CapabilityReport,
  MediaProbe,
  VideoCodec,
  VideoEncoderOption,
  VideoMergeSpec,
  VideoOperationSpec,
} from '../../shared/types';
import { selectVideoEncoder } from '../capabilities/detector';
import {
  commitTempFileAtomic,
  createSiblingTempPath,
  createTempPath,
  ensureDirectory,
  safeUnlink,
} from '../security/paths';
import { runFfmpeg, runFfprobeRaw } from './ffmpegRunner';

export function escapeFfmpegFilterPath(filePath: string): string {
  // Escape Windows backslashes and drive colons for FFmpeg filter strings (e.g. subtitles='E\:/foo/bar.srt')
  return filePath
    .replaceAll('\\', '/')
    .replaceAll(':', '\\:')
    .replaceAll("'", "\\'");
}

export function buildAtempoChain(factor: number): string[] {
  const filters: string[] = [];
  let rem = Math.max(0.1, Math.min(16, factor));
  while (rem > 2.0) {
    filters.push('atempo=2.0');
    rem /= 2.0;
  }
  while (rem < 0.5) {
    filters.push('atempo=0.5');
    rem /= 0.5;
  }
  if (Math.abs(rem - 1.0) > 0.005) {
    filters.push(`atempo=${rem.toFixed(4)}`);
  }
  return filters;
}

function buildEncoderArgs(
  encoder: VideoEncoderOption,
  qualityMode: VideoOperationSpec['qualityMode'],
  crf: number,
  videoBitrateKbps?: number
): string[] {
  const args: string[] = ['-c:v', encoder.id];

  if (qualityMode === 'bitrate' || qualityMode === 'target_size') {
    const kbps = Math.max(100, Math.round(videoBitrateKbps ?? 2500));
    args.push('-b:v', `${kbps}k`);
    if (encoder.backend === 'nvenc') {
      args.push('-rc', 'vbr', '-maxrate', `${Math.round(kbps * 1.4)}k`, '-bufsize', `${kbps * 2}k`);
    } else if (encoder.id === 'libvpx-vp9') {
      args.push('-b:v', `${kbps}k`);
    }
    return args;
  }

  // Quality / CRF mode mapped properly per backend
  const clampedCrf = Math.max(0, Math.min(51, Math.round(crf)));
  if (encoder.backend === 'nvenc') {
    args.push('-preset', 'p5', '-rc', 'vbr', '-cq', String(clampedCrf), '-b:v', '0');
  } else if (encoder.backend === 'amf') {
    args.push('-rc', 'cqp', '-qp_i', String(clampedCrf), '-qp_p', String(clampedCrf));
  } else if (encoder.backend === 'qsv') {
    args.push('-global_quality', String(clampedCrf));
  } else if (encoder.id === 'libvpx-vp9') {
    args.push('-crf', String(Math.min(63, clampedCrf + 6)), '-b:v', '0', '-row-mt', '1');
  } else if (encoder.id === 'libsvtav1') {
    args.push('-crf', String(Math.min(63, clampedCrf + 4)), '-preset', '6');
  } else if (encoder.id === 'libaom-av1') {
    args.push('-crf', String(Math.min(63, clampedCrf + 4)), '-cpu-used', '6');
  } else if (encoder.id === 'mpeg4') {
    const qscale = Math.max(1, Math.min(31, Math.round((clampedCrf / 51) * 28) + 2));
    args.push('-qscale:v', String(qscale));
  } else {
    args.push('-preset', 'medium', '-crf', String(clampedCrf));
  }

  return args;
}

function buildAudioCodecArgs(spec: VideoOperationSpec['audio']): string[] {
  switch (spec.codec) {
    case 'copy':
      return ['-c:a', 'copy'];
    case 'aac':
      return ['-c:a', 'aac', '-b:a', `${spec.bitrateKbps}k`];
    case 'opus':
      return ['-c:a', 'libopus', '-b:a', `${spec.bitrateKbps}k`];
    case 'mp3':
      return ['-c:a', 'libmp3lame', '-b:a', `${spec.bitrateKbps}k`];
    case 'flac':
      return ['-c:a', 'flac'];
    case 'vorbis':
      return ['-c:a', 'libvorbis', '-b:a', `${spec.bitrateKbps}k`];
    case 'pcm':
      return ['-c:a', 'pcm_s16le'];
  }
}

function applySmartVideoDefaults(
  spec: VideoOperationSpec,
  probe: MediaProbe
): { effective: VideoOperationSpec; warnings: string[] } {
  if (!spec.smartCompress) return { effective: spec, warnings: [] };
  const next = structuredClone(spec);
  const warnings: string[] = [];
  const goal = spec.smartGoal ?? 'web';
  const srcH = probe.height ?? 1080;

  if (goal === 'messaging' || goal === 'email') {
    next.container = 'mp4';
    next.videoCodec = 'h264';
    next.qualityMode = 'crf';
    next.crf = goal === 'email' ? 28 : 26;
    if (srcH > 720) {
      next.scale = { enabled: true, width: 1280, height: 720, mode: 'fit' };
    }
    next.audio = { ...next.audio, action: 'encode', codec: 'aac', bitrateKbps: 112 };
    warnings.push(`Smart mode targeted ${goal}: 720p cap H.264 CRF ${next.crf}.`);
  } else if (goal === 'archive') {
    next.container = 'mkv';
    next.videoCodec = 'h265';
    next.qualityMode = 'crf';
    next.crf = 19;
    next.keepChapters = true;
    next.keepAllAudioTracks = true;
    warnings.push('Smart mode targeted archival: H.265 CRF 19 MKV preserving chapters & tracks.');
  } else {
    next.container = 'mp4';
    next.videoCodec = 'h264';
    next.qualityMode = 'crf';
    next.crf = goal === 'high_quality' ? 18 : 22;
    if (goal === 'social' && srcH > 1080) {
      next.scale = { enabled: true, width: 1920, height: 1080, mode: 'fit' };
    }
    warnings.push(`Smart mode targeted ${goal}: H.264 CRF ${next.crf} MP4.`);
  }

  return { effective: next, warnings };
}

export async function processVideoFile(options: {
  inputPath: string;
  outputPath: string;
  probe: MediaProbe;
  spec: VideoOperationSpec;
  settings: AppSettings;
  capabilities: CapabilityReport;
  signal?: AbortSignal;
  onProgress?: (pct: number, step: string, etaSec?: number) => void;
}): Promise<{ outputPath: string; outputSizeBytes: number; warnings: string[] }> {
  const { inputPath, outputPath, probe, settings, capabilities, signal, onProgress } = options;
  if (!capabilities.ffmpeg.available) {
    throw new Error('FFmpeg is not available on this system.');
  }

  const { effective, warnings } = applySmartVideoDefaults(options.spec, probe);
  const ffmpegPath = capabilities.ffmpeg.path;
  const ffprobePath = capabilities.ffmpeg.ffprobePath;

  // 1. Frame extraction mode
  if (effective.extractFrameAtSec !== undefined) {
    const tempFrame = createSiblingTempPath(outputPath);
    try {
      onProgress?.(20, `Extracting frame at ${effective.extractFrameAtSec.toFixed(2)}s...`);
      await runFfmpeg({
        ffmpegPath,
        signal,
        args: [
          '-y',
          '-ss',
          String(Math.max(0, effective.extractFrameAtSec)),
          '-i',
          inputPath,
          '-frames:v',
          '1',
          '-q:v',
          '2',
          tempFrame,
        ],
      });
      commitTempFileAtomic(tempFrame, outputPath);
      onProgress?.(100, 'Frame extracted.');
      return {
        outputPath,
        outputSizeBytes: fs.statSync(outputPath).size,
        warnings,
      };
    } catch (err) {
      safeUnlink(tempFrame);
      throw err;
    }
  }

  // 2. Subtitle extraction mode
  if (effective.subtitles.action === 'extract') {
    const subIdx = effective.subtitles.streamIndex ?? 0;
    const tempSub = createSiblingTempPath(outputPath);
    try {
      onProgress?.(25, 'Extracting subtitle stream...');
      await runFfmpeg({
        ffmpegPath,
        signal,
        args: ['-y', '-i', inputPath, '-map', `0:s:${subIdx}`, tempSub],
      });
      commitTempFileAtomic(tempSub, outputPath);
      return {
        outputPath,
        outputSizeBytes: fs.statSync(outputPath).size,
        warnings,
      };
    } catch (err) {
      safeUnlink(tempSub);
      throw err;
    }
  }

  // 3. Audio extraction mode
  if (effective.audio.action === 'extract') {
    const tempAudio = createSiblingTempPath(outputPath);
    const audioCodecMap: Record<string, Exclude<VideoOperationSpec['audio']['codec'], 'copy'>> = {
      mp3: 'mp3',
      aac: 'aac',
      flac: 'flac',
      wav: 'pcm',
      opus: 'opus',
    };
    const chosenCodec = audioCodecMap[effective.audio.extractFormat ?? 'mp3'] ?? effective.audio.codec;
    const audioSpec = { ...effective.audio, codec: chosenCodec };
    const af = buildAudioFilters(effective);
    const args: string[] = ['-y'];
    if (effective.trim?.enabled) {
      args.push('-ss', String(Math.max(0, effective.trim.startSec)));
      if (effective.trim.endSec !== undefined) args.push('-to', String(effective.trim.endSec));
    }
    args.push('-i', inputPath, '-vn');
    if (effective.audio.trackIndex !== undefined) {
      args.push('-map', `0:a:${effective.audio.trackIndex}`);
    } else {
      args.push('-map', '0:a:0');
    }
    if (af.length > 0) args.push('-af', af.join(','));
    args.push(...buildAudioCodecArgs(audioSpec), tempAudio);

    try {
      await runFfmpeg({
        ffmpegPath,
        durationSec: probe.durationSec,
        signal,
        args,
        onProgress: (p) => onProgress?.(p.pct, `Extracting audio (${p.speed ?? 'running'})...`),
      });
      commitTempFileAtomic(tempAudio, outputPath);
      return {
        outputPath,
        outputSizeBytes: fs.statSync(outputPath).size,
        warnings,
      };
    } catch (err) {
      safeUnlink(tempAudio);
      throw err;
    }
  }

  // 4. Split video into segments
  if (effective.split?.enabled) {
    const segDur = Math.max(1, effective.split.segmentDurationSec);
    const parsed = path.parse(outputPath);
    const segDir = ensureDirectory(path.join(parsed.dir, `${parsed.name}_segments`));
    const pattern = path.join(segDir, `${parsed.name}_part_%03d${parsed.ext}`);
    const args: string[] = [
      '-y',
      '-i',
      inputPath,
      '-map',
      '0',
      '-c',
      'copy',
      '-f',
      'segment',
      '-segment_time',
      String(segDur),
      '-reset_timestamps',
      '1',
      pattern,
    ];
    await runFfmpeg({
      ffmpegPath,
      durationSec: probe.durationSec,
      signal,
      args,
      onProgress: (p) => onProgress?.(p.pct, 'Splitting video into segments...'),
    });
    const parts = fs
      .readdirSync(segDir)
      .filter((f) => f.startsWith(`${parsed.name}_part_`))
      .sort();
    if (parts.length === 0) {
      throw new Error('Video split produced no output segment files.');
    }
    const firstFile = path.join(segDir, parts[0]!);
    const totalSize = parts.reduce((acc, f) => acc + fs.statSync(path.join(segDir, f)).size, 0);
    return {
      outputPath: firstFile,
      outputSizeBytes: totalSize,
      warnings: [`Created ${parts.length} segment files inside ${segDir}`],
    };
  }

  // 5. Standard transcode / edit / enhance / stabilize / audio / subtitles pipeline
  const expectedDuration = computeExpectedDuration(probe, effective);
  const vfFilters: string[] = [];
  let trfFile: string | undefined;

  // Optional 2-pass stabilization detect pass first
  if (effective.enhance.stabilize) {
    trfFile = createTempPath(settings.tempDir, '.trf');
    onProgress?.(5, 'Stabilization pass 1/2: analyzing camera motion...');
    const detectArgs = [
      '-y',
      '-i',
      inputPath,
      '-vf',
      `vidstabdetect=shakiness=5:accuracy=10:result='${escapeFfmpegFilterPath(trfFile)}'`,
      '-f',
      'null',
      '-',
    ];
    await runFfmpeg({
      ffmpegPath,
      durationSec: probe.durationSec,
      signal,
      args: detectArgs,
      onProgress: (p) => onProgress?.(Math.round(p.pct * 0.4), 'Analyzing stabilization vectors...'),
    });
    vfFilters.push(`vidstabtransform=input='${escapeFfmpegFilterPath(trfFile)}':smoothing=12:zoom=1`);
  }

  if (effective.enhance.deinterlace) vfFilters.push('yadif=mode=0:parity=-1:deint=1');
  if (effective.enhance.deblock) vfFilters.push('deblock=filter=strong:block=4');
  if (effective.enhance.denoise > 0) {
    const s = (effective.enhance.denoise * 0.8).toFixed(1);
    vfFilters.push(`hqdn3d=${s}:${s}:4:4`);
  }
  if (effective.enhance.deband) vfFilters.push('deband');

  if (effective.crop?.enabled) {
    vfFilters.push(
      `crop=${Math.max(2, effective.crop.width)}:${Math.max(2, effective.crop.height)}:${Math.max(0, effective.crop.x)}:${Math.max(0, effective.crop.y)}`
    );
  }

  if (effective.rotateDeg === 90) vfFilters.push('transpose=1');
  else if (effective.rotateDeg === 180) vfFilters.push('transpose=1,transpose=1');
  else if (effective.rotateDeg === 270) vfFilters.push('transpose=2');
  if (effective.flipH) vfFilters.push('hflip');
  if (effective.flipV) vfFilters.push('vflip');

  if (effective.scale?.enabled && (effective.scale.width || effective.scale.height)) {
    const w = effective.scale.width ?? -2;
    const h = effective.scale.height ?? -2;
    if (effective.scale.mode === 'letterbox' && effective.scale.width && effective.scale.height) {
      vfFilters.push(
        `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black`
      );
    } else if (effective.scale.mode === 'fill' && effective.scale.width && effective.scale.height) {
      vfFilters.push(
        `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`
      );
    } else {
      vfFilters.push(
        `scale=${w}:${h}:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2`
      );
    }
  }

  const eqParts: string[] = [];
  if (Math.abs(effective.enhance.brightness) > 0.01) eqParts.push(`brightness=${effective.enhance.brightness.toFixed(2)}`);
  if (Math.abs(effective.enhance.contrast - 1) > 0.01) eqParts.push(`contrast=${effective.enhance.contrast.toFixed(2)}`);
  if (Math.abs(effective.enhance.saturation - 1) > 0.01) eqParts.push(`saturation=${effective.enhance.saturation.toFixed(2)}`);
  if (Math.abs(effective.enhance.gamma - 1) > 0.01) eqParts.push(`gamma=${effective.enhance.gamma.toFixed(2)}`);
  if (eqParts.length > 0) vfFilters.push(`eq=${eqParts.join(':')}`);

  if (effective.enhance.sharpen > 0) {
    const amt = Math.min(2.5, effective.enhance.sharpen * 0.45).toFixed(2);
    vfFilters.push(`unsharp=5:5:${amt}:5:5:0.0`);
  }

  if (effective.fps?.enabled && effective.fps.value > 0) {
    vfFilters.push(`fps=${effective.fps.value}`);
  }

  if (effective.speedFactor && Math.abs(effective.speedFactor - 1) > 0.01) {
    vfFilters.push(`setpts=PTS/${effective.speedFactor.toFixed(4)}`);
  }
  if (effective.reverse) {
    vfFilters.push('reverse');
  }

  if (effective.subtitles.action === 'burn_in') {
    const srtPath = effective.subtitles.externalSrtPath;
    if (srtPath && fs.existsSync(srtPath)) {
      vfFilters.push(`subtitles='${escapeFfmpegFilterPath(srtPath)}'`);
    } else if (probe.streams.some((s) => s.type === 'subtitle')) {
      vfFilters.push(`subtitles='${escapeFfmpegFilterPath(inputPath)}':si=${effective.subtitles.streamIndex ?? 0}`);
    } else {
      warnings.push('No embedded or external subtitle file found to burn in.');
    }
  }

  if (effective.overlay?.enabled && effective.overlay.mode === 'text' && effective.overlay.text) {
    const textEsc = effective.overlay.text.replaceAll(':', '\\:').replaceAll("'", "\\'");
    const posExpr =
      effective.overlay.position === 'top-left'
        ? 'x=24:y=24'
        : effective.overlay.position === 'top-right'
          ? 'x=w-tw-24:y=24'
          : effective.overlay.position === 'bottom-left'
            ? 'x=24:y=h-th-24'
            : effective.overlay.position === 'center'
              ? 'x=(w-tw)/2:y=(h-th)/2'
              : 'x=w-tw-24:y=h-th-24';
    vfFilters.push(
      `drawtext=text='${textEsc}':fontsize=28:fontcolor=white@${effective.overlay.opacity}:box=1:boxcolor=black@0.45:boxborderw=6:${posExpr}`
    );
  }

  const afFilters = buildAudioFilters(effective);
  const canStreamCopyVideo =
    effective.videoCodec === 'copy' &&
    vfFilters.length === 0 &&
    !(effective.trim?.enabled && effective.trim.mode === 'reencode_accurate') &&
    !(effective.overlay?.enabled && effective.overlay.mode === 'image');

  if (effective.videoCodec === 'copy' && !canStreamCopyVideo) {
    warnings.push('Video filters or accurate trimming require re-encoding; switched automatically to H.264.');
    effective.videoCodec = 'h264';
  }

  let selectedEncoder: VideoEncoderOption | null = null;
  if (!canStreamCopyVideo) {
    selectedEncoder = selectVideoEncoder(
      capabilities,
      effective.videoCodec as Exclude<VideoCodec, 'copy'>,
      settings.hwAccelMode,
      effective.encoderId
    );
    if (!selectedEncoder) {
      throw new Error(`No available encoder found for codec "${effective.videoCodec}".`);
    }
    if (selectedEncoder.isHardware) {
      warnings.push(`Accelerated with ${selectedEncoder.label}.`);
    }
  }

  // Target size bitrate calculation
  let targetBitrateKbps = effective.videoBitrateKbps;
  if (effective.qualityMode === 'target_size' && effective.targetSizeMb && expectedDuration) {
    const audioKbps = effective.audio.action === 'mute' ? 0 : effective.audio.bitrateKbps;
    targetBitrateKbps = Math.max(
      120,
      Math.floor((effective.targetSizeMb * 8192) / expectedDuration) - audioKbps
    );
  }

  const tempOut = createSiblingTempPath(outputPath);
  const passLogPrefix = createTempPath(settings.tempDir, '.passlog');

  try {
    const buildBaseInputArgs = (): string[] => {
      const a: string[] = ['-y'];
      if (effective.trim?.enabled) {
        a.push('-ss', String(Math.max(0, effective.trim.startSec)));
      }
      a.push('-i', inputPath);

      // Optional external audio replacement
      if (effective.audio.action === 'replace' && effective.audio.replaceAudioPath) {
        a.push('-i', effective.audio.replaceAudioPath);
      }

      // Optional external subtitle muxing
      if (effective.subtitles.action === 'add_mux' && effective.subtitles.externalSrtPath) {
        if (effective.subtitles.offsetSec) {
          a.push('-itsoffset', String(effective.subtitles.offsetSec));
        }
        if (effective.trim?.enabled && effective.trim.endSec !== undefined) {
          const trimDur = Math.max(0.05, effective.trim.endSec - Math.max(0, effective.trim.startSec));
          a.push('-ss', String(Math.max(0, effective.trim.startSec)), '-t', String(trimDur));
        }
        a.push('-i', effective.subtitles.externalSrtPath);
      }

      // Optional image watermark overlay
      if (effective.overlay?.enabled && effective.overlay.mode === 'image' && effective.overlay.imagePath) {
        a.push('-i', effective.overlay.imagePath);
      }
      return a;
    };

    const runSingleOrPass2 = async (passNum?: 1 | 2) => {
      const args = buildBaseInputArgs();

      // Determine input indices
      let nextInputIdx = 1;
      const audioReplaceIdx =
        effective.audio.action === 'replace' && effective.audio.replaceAudioPath ? nextInputIdx++ : -1;
      const extSubIdx =
        effective.subtitles.action === 'add_mux' && effective.subtitles.externalSrtPath ? nextInputIdx++ : -1;
      const overlayImgIdx =
        effective.overlay?.enabled && effective.overlay.mode === 'image' && effective.overlay.imagePath
          ? nextInputIdx++
          : -1;

      if (overlayImgIdx >= 0) {
        const preChain = vfFilters.length > 0 ? `[0:v]${vfFilters.join(',')}[vbase]` : '[0:v]null[vbase]';
        const pos =
          effective.overlay?.position === 'top-left'
            ? '24:24'
            : effective.overlay?.position === 'top-right'
              ? 'W-w-24:24'
              : effective.overlay?.position === 'bottom-left'
                ? '24:H-h-24'
                : effective.overlay?.position === 'center'
                  ? '(W-w)/2:(H-h)/2'
                  : 'W-w-24:H-h-24';
        args.push('-filter_complex', `${preChain};[${overlayImgIdx}:v]format=rgba,colorchannelmixer=aa=${effective.overlay?.opacity ?? 0.75}[ov];[vbase][ov]overlay=${pos}[vout]`);
        args.push('-map', '[vout]');
      } else {
        args.push('-map', '0:v:0');
        if (vfFilters.length > 0) {
          args.push('-vf', vfFilters.join(','));
        }
      }

      if (passNum === 1) {
        args.push('-an');
      } else if (effective.audio.action === 'mute') {
        args.push('-an');
      } else if (audioReplaceIdx >= 0) {
        args.push('-map', `${audioReplaceIdx}:a:0`, '-shortest');
        args.push(...buildAudioCodecArgs(effective.audio));
      } else if (probe.streams.some((s) => s.type === 'audio')) {
        if (effective.keepAllAudioTracks) {
          args.push('-map', '0:a?');
        } else {
          args.push('-map', `0:a:${effective.audio.trackIndex ?? 0}?`);
        }
        if (effective.audio.action === 'copy' && afFilters.length === 0) {
          args.push('-c:a', 'copy');
        } else {
          if (afFilters.length > 0) args.push('-af', afFilters.join(','));
          args.push(...buildAudioCodecArgs(effective.audio));
          if (effective.audio.channels) args.push('-ac', String(effective.audio.channels));
          if (effective.audio.sampleRate) args.push('-ar', String(effective.audio.sampleRate));
        }
      }

      if (passNum !== 1) {
        if (extSubIdx >= 0) {
          args.push('-map', `${extSubIdx}:0`);
          args.push('-c:s', effective.container === 'mp4' || effective.container === 'mov' ? 'mov_text' : 'srt');
        } else if (effective.subtitles.action === 'keep' && (effective.container === 'mp4' || effective.container === 'mkv' || effective.container === 'mov')) {
          args.push('-map', '0:s?');
          args.push('-c:s', effective.container === 'mp4' || effective.container === 'mov' ? 'mov_text' : 'copy');
        } else {
          args.push('-sn');
        }
      }

      if (canStreamCopyVideo) {
        args.push('-c:v', 'copy');
        if (effective.trim?.enabled) args.push('-avoid_negative_ts', 'make_zero');
      } else if (selectedEncoder) {
        args.push(...buildEncoderArgs(selectedEncoder, effective.qualityMode, effective.crf, targetBitrateKbps));
        args.push('-pix_fmt', 'yuv420p');
        if (effective.fps?.enabled && effective.fps.cfr) {
          args.push('-fps_mode', 'cfr');
        }
      }

      if (effective.keepChapters && passNum !== 1) {
        args.push('-map_chapters', '0');
      }
      // Output duration constraints placed strictly after all inputs and stream maps
      if (effective.trim?.enabled && effective.trim.endSec !== undefined) {
        const trimDur = Math.max(0.05, effective.trim.endSec - Math.max(0, effective.trim.startSec));
        args.push('-t', String(trimDur));
      } else if (effective.previewSegmentSec && effective.previewSegmentSec > 0) {
        args.push('-t', String(effective.previewSegmentSec));
      }
      if (effective.container === 'mp4' && passNum !== 1) {
        args.push('-movflags', '+faststart');
      }

      if (passNum === 1) {
        args.push('-pass', '1', '-passlogfile', passLogPrefix, '-f', 'null', 'NUL');
      } else if (passNum === 2) {
        args.push('-pass', '2', '-passlogfile', passLogPrefix, tempOut);
      } else {
        args.push(tempOut);
      }

      await runFfmpeg({
        ffmpegPath,
        durationSec: expectedDuration,
        signal,
        args,
        onProgress: (p) => {
          const baseOffset = trfFile ? 40 : passNum === 2 ? 50 : 0;
          const scale = trfFile ? 0.58 : effective.twoPass ? 0.48 : 0.95;
          const pct = Math.min(98, Math.round(baseOffset + p.pct * scale));
          const label = passNum
            ? `Encoding pass ${passNum}/2 (${p.speed ?? 'running'})...`
            : `Encoding ${effective.container.toUpperCase()} (${p.speed ?? 'running'})...`;
          onProgress?.(pct, label);
        },
      });
    };

    const canTwoPass =
      effective.twoPass &&
      !canStreamCopyVideo &&
      (effective.qualityMode === 'bitrate' || effective.qualityMode === 'target_size') &&
      selectedEncoder &&
      !selectedEncoder.isHardware;

    if (canTwoPass) {
      await runSingleOrPass2(1);
      await runSingleOrPass2(2);
    } else {
      await runSingleOrPass2();
    }

    // Verify encoded file with FFprobe
    onProgress?.(98, 'Verifying output streams...');
    const verifiedProbe = await runFfprobeRaw(ffprobePath, tempOut);
    const outStreams = Array.isArray(verifiedProbe.streams) ? verifiedProbe.streams : [];
    if (outStreams.length === 0) {
      throw new Error('Encoded video verification failed: no media streams found in output.');
    }

    commitTempFileAtomic(tempOut, outputPath);
    onProgress?.(100, 'Video saved and verified.');
    return {
      outputPath,
      outputSizeBytes: fs.statSync(outputPath).size,
      warnings: Array.from(new Set(warnings)),
    };
  } catch (err) {
    safeUnlink(tempOut);
    throw err;
  } finally {
    safeUnlink(trfFile);
    safeUnlink(`${passLogPrefix}-0.log`);
    safeUnlink(`${passLogPrefix}-0.log.mbtree`);
  }
}

function buildAudioFilters(spec: VideoOperationSpec): string[] {
  const af: string[] = [];
  if (spec.audio.denoise) af.push('afftdn=nf=-25');
  if (spec.audio.volumeDb && Math.abs(spec.audio.volumeDb) > 0.1) {
    af.push(`volume=${spec.audio.volumeDb.toFixed(1)}dB`);
  }
  if (spec.audio.fadeInSec && spec.audio.fadeInSec > 0) {
    af.push(`afade=t=in:st=0:d=${spec.audio.fadeInSec}`);
  }
  if (spec.audio.loudnorm) {
    af.push('loudnorm=I=-16:TP=-1.5:LRA=11');
  }
  if (spec.speedFactor && Math.abs(spec.speedFactor - 1) > 0.01) {
    af.push(...buildAtempoChain(spec.speedFactor));
  }
  if (spec.reverse) af.push('areverse');
  return af;
}

function computeExpectedDuration(probe: MediaProbe, spec: VideoOperationSpec): number | undefined {
  let dur = probe.durationSec;
  if (spec.trim?.enabled) {
    const start = Math.max(0, spec.trim.startSec);
    const end = spec.trim.endSec ?? dur;
    if (end !== undefined && end > start) dur = end - start;
  }
  if (spec.previewSegmentSec && spec.previewSegmentSec > 0) {
    dur = dur ? Math.min(dur, spec.previewSegmentSec) : spec.previewSegmentSec;
  }
  if (dur && spec.speedFactor && spec.speedFactor > 0) {
    dur = dur / spec.speedFactor;
  }
  return dur;
}

export async function processVideoMerge(options: {
  inputPaths: string[];
  outputPath: string;
  spec: VideoMergeSpec;
  settings: AppSettings;
  capabilities: CapabilityReport;
  signal?: AbortSignal;
  onProgress?: (pct: number, step: string) => void;
}): Promise<{ outputPath: string; outputSizeBytes: number; warnings: string[] }> {
  const { inputPaths, outputPath, spec, settings, capabilities, signal, onProgress } = options;
  if (inputPaths.length === 0) throw new Error('No input files selected to merge.');
  if (!capabilities.ffmpeg.available) throw new Error('FFmpeg is unavailable.');

  const ffmpegPath = capabilities.ffmpeg.path;
  const ffprobePath = capabilities.ffmpeg.ffprobePath;
  const encoder = selectVideoEncoder(capabilities, spec.videoCodec, settings.hwAccelMode, spec.encoderId);
  if (!encoder) throw new Error(`No encoder available for ${spec.videoCodec}.`);

  const tempOut = createSiblingTempPath(outputPath);
  const warnings: string[] = [];

  try {
    if (spec.mode === 'slideshow' || spec.mode === 'image_sequence') {
      const targetW = spec.targetWidth ?? 1920;
      const targetH = spec.targetHeight ?? 1080;
      const fps = spec.targetFps ?? (spec.mode === 'slideshow' ? 30 : 24);
      const slideDur = spec.slideDurationSec ?? 3;

      const args: string[] = ['-y'];
      if (spec.mode === 'slideshow') {
        for (const img of inputPaths) {
          args.push('-loop', '1', '-t', String(slideDur), '-i', img);
        }
        if (spec.audioPath && fs.existsSync(spec.audioPath)) {
          args.push('-i', spec.audioPath);
        }
        const prep = inputPaths.map(
          (_, idx) =>
            `[${idx}:v]scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${fps},format=yuv420p[v${idx}]`
        );
        const concatInputs = inputPaths.map((_, idx) => `[v${idx}]`).join('');
        args.push(
          '-filter_complex',
          `${prep.join(';')};${concatInputs}concat=n=${inputPaths.length}:v=1:a=0[vout]`,
          '-map',
          '[vout]'
        );
        if (spec.audioPath && fs.existsSync(spec.audioPath)) {
          args.push('-map', `${inputPaths.length}:a:0`, '-c:a', 'aac', '-b:a', '192k', '-shortest');
        }
      } else {
        // Image sequence via concat demuxer with frame duration
        const listFile = createTempPath(settings.tempDir, '.txt');
        const frameDur = (1 / fps).toFixed(6);
        const lines = inputPaths
          .map((p) => `file '${p.replaceAll("'", "'\\''")}'\nduration ${frameDur}`)
          .join('\n');
        fs.writeFileSync(listFile, `${lines}\nfile '${inputPaths[inputPaths.length - 1]!.replaceAll("'", "'\\''")}'\n`, 'utf8');
        args.push(
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          listFile,
          '-vf',
          `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:black,format=yuv420p`,
          '-r',
          String(fps)
        );
      }

      args.push(...buildEncoderArgs(encoder, 'crf', spec.crf), '-pix_fmt', 'yuv420p');
      if (spec.container === 'mp4') args.push('-movflags', '+faststart');
      args.push(tempOut);

      await runFfmpeg({
        ffmpegPath,
        durationSec: spec.mode === 'slideshow' ? inputPaths.length * slideDur : inputPaths.length / fps,
        signal,
        args,
        onProgress: (p) => onProgress?.(p.pct, 'Rendering slideshow/sequence...'),
      });
    } else {
      // Merge multiple video clips, checking audio presence on each clip
      const probes = await Promise.all(inputPaths.map((p) => runFfprobeRaw(ffprobePath, p)));
      let totalDur = 0;
      const hasAudioFlags = probes.map((pr) => {
        const fmt = (pr.format ?? {}) as Record<string, unknown>;
        totalDur += fmt.duration ? Number(fmt.duration) : 0;
        const streams = (Array.isArray(pr.streams) ? pr.streams : []) as Array<Record<string, unknown>>;
        return streams.some((s) => s.codec_type === 'audio');
      });

      const targetW = spec.targetWidth ?? 1920;
      const targetH = spec.targetHeight ?? 1080;
      const targetFps = spec.targetFps ?? 30;
      const anyAudio = hasAudioFlags.some(Boolean);

      const args: string[] = ['-y'];
      for (const clip of inputPaths) {
        args.push('-i', clip);
      }

      const chains: string[] = [];
      const concatPairs: string[] = [];
      for (let i = 0; i < inputPaths.length; i++) {
        chains.push(
          `[${i}:v]scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${targetFps},format=yuv420p[v${i}]`
        );
        if (anyAudio) {
          if (hasAudioFlags[i]) {
            chains.push(`[${i}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a${i}]`);
          } else {
            const clipFmt = (probes[i]?.format ?? {}) as Record<string, unknown>;
            const clipDur = clipFmt.duration ? Number(clipFmt.duration) : 1;
            chains.push(`anullsrc=channel_layout=stereo:sample_rate=48000:d=${clipDur}[a${i}]`);
            warnings.push(`Clip "${path.basename(inputPaths[i]!)}" had no audio; padded silence during merge.`);
          }
          concatPairs.push(`[v${i}][a${i}]`);
        } else {
          concatPairs.push(`[v${i}]`);
        }
      }

      chains.push(`${concatPairs.join('')}concat=n=${inputPaths.length}:v=1:a=${anyAudio ? 1 : 0}[vout]${anyAudio ? '[aout]' : ''}`);
      args.push('-filter_complex', chains.join(';'), '-map', '[vout]');
      if (anyAudio) args.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '160k');
      args.push(...buildEncoderArgs(encoder, 'crf', spec.crf), '-pix_fmt', 'yuv420p');
      if (spec.container === 'mp4') args.push('-movflags', '+faststart');
      args.push(tempOut);

      await runFfmpeg({
        ffmpegPath,
        durationSec: totalDur || undefined,
        signal,
        args,
        onProgress: (p) => onProgress?.(p.pct, `Merging ${inputPaths.length} clips...`),
      });
    }

    await runFfprobeRaw(ffprobePath, tempOut);
    commitTempFileAtomic(tempOut, outputPath);
    onProgress?.(100, 'Merged video verified.');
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
