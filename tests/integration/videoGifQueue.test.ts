import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDefaultGifOperation, createDefaultVideoOperation } from '../../src/shared/presets';
import { detectCapabilities } from '../../src/main/capabilities/detector';
import { processGifOperation } from '../../src/main/engines/gifEngine';
import { probeMediaFile } from '../../src/main/engines/mediaProbe';
import { ModelManager } from '../../src/main/engines/modelManager';
import { processVideoFile, processVideoMerge } from '../../src/main/engines/videoEngine';
import { createJobExecutor } from '../../src/main/queue/jobExecutor';
import { JobQueueManager } from '../../src/main/queue/jobQueue';
import { AppLogger } from '../../src/main/storage/logger';
import { SettingsStore } from '../../src/main/storage/settingsStore';

describe('Video, GIF, and Job Queue integration tests (FFmpeg/FFprobe)', () => {
  let workDir: string;
  let cacheDir: string;
  let ffmpegPath: string;
  let ffprobePath: string;
  let sampleMp4: string;
  let silentMp4: string;
  let sampleSrt: string;

  beforeAll(async () => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morphe-vid-int-'));
    cacheDir = path.join(workDir, 'cache');
    fs.mkdirSync(cacheDir, { recursive: true });

    const caps = await detectCapabilities({ tempDir: workDir, outputDir: workDir, models: [] });
    if (!caps.ffmpeg.available) {
      throw new Error('FFmpeg must be available to run video integration tests.');
    }
    ffmpegPath = caps.ffmpeg.path;
    ffprobePath = caps.ffmpeg.ffprobePath;

    // Generate synthetic 3-second H.264 + AAC test video
    sampleMp4 = path.join(workDir, 'test clip (3s).mp4');
    execFileSync(
      ffmpegPath,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=320x240:rate=24:duration=3',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000:duration=3',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        sampleMp4,
      ],
      { windowsHide: true }
    );

    // Generate 2-second silent clip (tests audio-less merge normalization)
    silentMp4 = path.join(workDir, 'silent_clip.mp4');
    execFileSync(
      ffmpegPath,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=blue:s=320x240:r=24:d=2',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        silentMp4,
      ],
      { windowsHide: true }
    );

    sampleSrt = path.join(workDir, 'captions.srt');
    fs.writeFileSync(sampleSrt, '1\n00:00:00,000 --> 00:00:02,500\nMorphe Test Subtitle\n', 'utf8');
  });

  afterAll(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('probes video streams accurately and converts to WebM, trims, extracts audio, and muxes SRT', async () => {
    const caps = await detectCapabilities({ tempDir: workDir, outputDir: workDir, models: [] });
    const store = new SettingsStore(path.join(workDir, 'appdata'));
    const probe = await probeMediaFile(sampleMp4, { ffprobePath, ffmpegPath, previewCacheDir: cacheDir });

    expect(probe.status).toBe('ready');
    expect(probe.width).toBe(320);
    expect(probe.height).toBe(240);
    expect(probe.videoCodec).toBe('h264');
    expect(probe.audioCodec).toBe('aac');

    // Trim 1.5s accurate cut (MP4)
    const outTrim = path.join(workDir, 'trimmed.mp4');
    const trimRes = await processVideoFile({
      inputPath: sampleMp4,
      outputPath: outTrim,
      probe,
      spec: createDefaultVideoOperation({
        container: 'mp4',
        videoCodec: 'h264',
        encoderId: 'libx264',
        trim: { enabled: true, startSec: 0.5, endSec: 2.0, mode: 'reencode_accurate' },
      }),
      settings: store.getSettings(),
      capabilities: caps,
    });
    expect(fs.existsSync(trimRes.outputPath)).toBe(true);
    const outProbe = await probeMediaFile(outTrim, { ffprobePath, ffmpegPath, previewCacheDir: cacheDir });
    expect(outProbe.durationSec).toBeGreaterThan(1.3);
    expect(outProbe.durationSec).toBeLessThan(1.7);

    // Mux external SRT subtitle into MKV
    const outMkv = path.join(workDir, 'with_subs.mkv');
    await processVideoFile({
      inputPath: sampleMp4,
      outputPath: outMkv,
      probe,
      spec: createDefaultVideoOperation({
        container: 'mkv',
        videoCodec: 'h264',
        encoderId: 'libx264',
        subtitles: { action: 'add_mux', externalSrtPath: sampleSrt },
      }),
      settings: store.getSettings(),
      capabilities: caps,
    });
    const mkvProbe = await probeMediaFile(outMkv, { ffprobePath, ffmpegPath, previewCacheDir: cacheDir });
    expect(mkvProbe.streams.some((s) => s.type === 'subtitle')).toBe(true);

    // Extract audio to MP3
    const outMp3 = path.join(workDir, 'extracted.mp3');
    await processVideoFile({
      inputPath: sampleMp4,
      outputPath: outMp3,
      probe,
      spec: createDefaultVideoOperation({
        audio: { action: 'extract', codec: 'mp3', bitrateKbps: 128, extractFormat: 'mp3' },
      }),
      settings: store.getSettings(),
      capabilities: caps,
    });
    expect(fs.existsSync(outMp3)).toBe(true);
    expect(fs.statSync(outMp3).size).toBeGreaterThan(1000);
  });

  it('merges video clips including silent clip normalization', async () => {
    const caps = await detectCapabilities({ tempDir: workDir, outputDir: workDir, models: [] });
    const store = new SettingsStore(path.join(workDir, 'appdata2'));
    const outMerged = path.join(workDir, 'merged.mp4');

    const res = await processVideoMerge({
      inputPaths: [sampleMp4, silentMp4],
      outputPath: outMerged,
      spec: {
        kind: 'video_merge',
        mode: 'concat_clips',
        container: 'mp4',
        videoCodec: 'h264',
        encoderId: 'libx264',
        normalize: true,
        targetWidth: 320,
        targetHeight: 240,
        targetFps: 24,
        crf: 26,
      },
      settings: store.getSettings(),
      capabilities: caps,
    });
    expect(res.warnings.some((w) => w.includes('no audio'))).toBe(true);
    const probed = await probeMediaFile(outMerged, { ffprobePath, ffmpegPath, previewCacheDir: cacheDir });
    expect(probed.durationSec).toBeGreaterThan(4.5);
  });

  it('converts video to 2-pass adaptive palette GIF and converts GIF back to MP4', async () => {
    const caps = await detectCapabilities({ tempDir: workDir, outputDir: workDir, models: [] });
    const store = new SettingsStore(path.join(workDir, 'appdata3'));
    const probe = await probeMediaFile(sampleMp4, { ffprobePath, ffmpegPath, previewCacheDir: cacheDir });

    const outGif = path.join(workDir, 'anim.gif');
    await processGifOperation({
      inputPath: sampleMp4,
      outputPath: outGif,
      probe,
      spec: createDefaultGifOperation({ action: 'video_to_gif', width: 240, fps: 12, maxColors: 128 }),
      settings: store.getSettings(),
      capabilities: caps,
    });
    expect(fs.existsSync(outGif)).toBe(true);

    const gifProbe = await probeMediaFile(outGif, { ffprobePath, ffmpegPath, previewCacheDir: cacheDir });
    expect(gifProbe.kind).toBe('gif');
    expect(gifProbe.isAnimated).toBe(true);

    const outMp4 = path.join(workDir, 'from_gif.mp4');
    await processGifOperation({
      inputPath: outGif,
      outputPath: outMp4,
      probe: gifProbe,
      spec: createDefaultGifOperation({ action: 'gif_to_video', targetVideoFormat: 'mp4' }),
      settings: store.getSettings(),
      capabilities: caps,
    });
    expect(fs.existsSync(outMp4)).toBe(true);
  });

  it('executes, cancels, and exports CSV reports via JobQueueManager', async () => {
    const appDir = path.join(workDir, 'queue-appdata');
    const outDir = path.join(workDir, 'queue-out');
    fs.mkdirSync(outDir, { recursive: true });
    const store = new SettingsStore(appDir);
    store.updateSettings({ tempDir: workDir, defaultVideoOutputDir: outDir });
    const logger = new AppLogger(appDir);
    const mm = new ModelManager(appDir);

    const queue = new JobQueueManager({
      store,
      logger,
      getCapabilities: () => detectCapabilities({ tempDir: workDir, outputDir: outDir, models: mm.listCatalog() }),
      executor: createJobExecutor({ store, modelManager: mm }),
      onJobsChanged: () => {},
    });

    // Enqueue and wait for completion
    const job = queue.enqueue({
      title: 'Queue test trim',
      inputPath: sampleMp4,
      outputDir: outDir,
      targetExt: '.mp4',
      inputSizeBytes: fs.statSync(sampleMp4).size,
      operation: createDefaultVideoOperation({
        encoderId: 'libx264',
        trim: { enabled: true, startSec: 0, endSec: 1, mode: 'stream_copy' },
      }),
    });

    await new Promise<void>((resolve, reject) => {
      const started = Date.now();
      const iv = setInterval(() => {
        const cur = queue.getJobs().find((j) => j.id === job.id);
        if (cur && (cur.status === 'completed' || cur.status === 'completed_with_warnings' || cur.status === 'failed')) {
          clearInterval(iv);
          if (cur.status === 'failed') reject(new Error(cur.errorSummary));
          else resolve();
        } else if (Date.now() - started > 20000) {
          clearInterval(iv);
          reject(new Error('Job timed out'));
        }
      }, 100);
    });

    const csv = queue.exportBatchReportCsv();
    expect(csv).toContain('Queue test trim');

    // Enqueue and immediately pause/cancel
    queue.pauseQueue();
    const cancelledJob = queue.enqueue({
      title: 'Cancelled paused job',
      inputPath: sampleMp4,
      outputDir: outDir,
      targetExt: '.mp4',
      inputSizeBytes: 100,
      operation: createDefaultVideoOperation(),
    });
    expect(queue.cancelJob(cancelledJob.id)).toBe(true);
    const afterCancel = queue.getJobs().find((j) => j.id === cancelledJob.id);
    expect(afterCancel?.status).toBe('cancelled');
    expect(fs.existsSync(cancelledJob.outputPath)).toBe(false);
    queue.resumeQueue();
  });
});
