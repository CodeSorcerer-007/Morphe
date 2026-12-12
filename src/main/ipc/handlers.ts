import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, shell } from 'electron';
import type {
  AppSettings,
  FeatureMatrixEntry,
  ImageOperationSpec,
  MediaProbe,
  PresetItem,
  WorkflowDefinition,
} from '../../shared/types';
import { detectCapabilities } from '../capabilities/detector';
import { runFfmpeg } from '../engines/ffmpegRunner';
import { analyzeImageStatsAndPalette, generateImageDiff, generateImagePreviewDataUrl } from '../engines/imageEngine';
import {
  executeBatchRename,
  findDuplicateAndSimilarMedia,
  previewBatchRename,
  scanMediaFolder,
} from '../engines/libraryOps';
import { probeMediaFile } from '../engines/mediaProbe';
import { ModelManager } from '../engines/modelManager';
import { detectBarcodesAndQr, runLocalOcr } from '../engines/ocrBarcode';
import { buildBatchWorkflowSummary, EnqueueJobInput, JobQueueManager } from '../queue/jobQueue';
import { cleanupAbandonedTempFiles, ensureDirectory } from '../security/paths';
import { AppLogger } from '../storage/logger';
import { SettingsStore } from '../storage/settingsStore';

const execFileAsync = promisify(execFile);

const FILE_ASSOC_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.mp4', '.mkv', '.mov', '.webm'];

async function setWindowsFileAssociations(enable: boolean): Promise<void> {
  if (process.platform !== 'win32') return;
  const exePath = process.execPath;
  const progId = 'Morphe.MediaFile';

  if (enable) {
    await execFileAsync('reg.exe', ['add', `HKCU\\Software\\Classes\\${progId}`, '/ve', '/d', 'Morphe Media File', '/f'], { windowsHide: true });
    await execFileAsync(
      'reg.exe',
      ['add', `HKCU\\Software\\Classes\\${progId}\\shell\\open_morphe`, '/ve', '/d', 'Open with Morphe', '/f'],
      { windowsHide: true }
    );
    await execFileAsync(
      'reg.exe',
      ['add', `HKCU\\Software\\Classes\\${progId}\\shell\\open_morphe\\command`, '/ve', '/d', `"${exePath}" "%1"`, '/f'],
      { windowsHide: true }
    );
    for (const ext of FILE_ASSOC_EXTS) {
      await execFileAsync(
        'reg.exe',
        ['add', `HKCU\\Software\\Classes\\${ext}\\OpenWithProgids`, '/v', progId, '/t', 'REG_NONE', '/d', '', '/f'],
        { windowsHide: true }
      );
    }
  } else {
    await execFileAsync('reg.exe', ['delete', `HKCU\\Software\\Classes\\${progId}`, '/f'], { windowsHide: true }).catch(() => {});
    for (const ext of FILE_ASSOC_EXTS) {
      await execFileAsync(
        'reg.exe',
        ['delete', `HKCU\\Software\\Classes\\${ext}\\OpenWithProgids`, '/v', progId, '/f'],
        { windowsHide: true }
      ).catch(() => {});
    }
  }
}

export function registerIpcHandlers(deps: {
  getWindow: () => BrowserWindow | null;
  store: SettingsStore;
  logger: AppLogger;
  modelManager: ModelManager;
  jobQueue: JobQueueManager;
  allowedMediaPaths: Set<string>;
  isPortable: boolean;
}): void {
  const { getWindow, store, logger, modelManager, jobQueue, allowedMediaPaths, isPortable } = deps;

  const getCaps = async (forceRefresh = false) => {
    const s = store.getSettings();
    return detectCapabilities({
      customFfmpegPath: s.customFfmpegPath,
      tempDir: s.tempDir,
      outputDir: s.defaultImageOutputDir,
      models: modelManager.listCatalog(),
      forceRefresh,
    });
  };

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    isPackaged: app.isPackaged,
    isPortable,
    userDataDir: store.getDataRoot(),
  }));

  ipcMain.handle('capabilities:get', async (_e, forceRefresh?: boolean) => getCaps(Boolean(forceRefresh)));

  ipcMain.handle('settings:get', () => store.getSettings());

  ipcMain.handle('settings:update', async (_e, patch: Partial<AppSettings>) => {
    const prev = store.getSettings();
    const updated = store.updateSettings(patch);
    if (patch.theme) {
      nativeTheme.themeSource = updated.theme;
    }
    if (patch.launchOnStartup !== undefined && patch.launchOnStartup !== prev.launchOnStartup && app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: updated.launchOnStartup });
    }
    if (patch.fileAssociationsEnabled !== undefined && patch.fileAssociationsEnabled !== prev.fileAssociationsEnabled) {
      await setWindowsFileAssociations(updated.fileAssociationsEnabled);
    }
    return updated;
  });

  ipcMain.handle('settings:restoreDefaults', () => {
    const restored = store.restoreDefaults();
    nativeTheme.themeSource = restored.theme;
    return restored;
  });

  ipcMain.handle(
    'settings:clearPrivacyData',
    (_e, targets: {
      recentHistory?: boolean;
      jobHistory?: boolean;
      logs?: boolean;
      previewCache?: boolean;
      tempFiles?: boolean;
      models?: boolean;
    }) => {
      let freedBytes = 0;
      let clearedLogs = 0;
      if (targets.recentHistory) store.clearRecentHistory();
      if (targets.jobHistory) jobQueue.clearFinished();
      if (targets.logs) clearedLogs = logger.clearAllLogs();
      if (targets.previewCache) freedBytes += store.clearPreviewCache();
      if (targets.tempFiles) cleanupAbandonedTempFiles(store.getSettings().tempDir);
      if (targets.models) freedBytes += modelManager.clearAllModels();
      return { freedBytes, clearedLogs };
    }
  );

  ipcMain.handle('diagnostics:export', async () => {
    const win = getWindow();
    const caps = await getCaps();
    const report = logger.exportRedactedReport({
      version: app.getVersion(),
      platform: caps.platform,
      osVersion: caps.osVersion,
      arch: caps.arch,
      logicalCores: caps.logicalCores,
      gpus: caps.gpus,
      ffmpegAvailable: caps.ffmpeg.available,
      ffmpegVersion: caps.ffmpeg.version,
      ortAvailable: caps.aiEngine.ortAvailable,
      preferredAiProvider: caps.aiEngine.preferredProvider,
    });
    const res = await dialog.showSaveDialog(win ?? undefined!, {
      title: 'Save Redacted Diagnostic Report',
      defaultPath: `morphe-diagnostics-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON Files', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, report, 'utf8');
    return res.filePath;
  });

  ipcMain.handle('dialog:pickFiles', async (_e, mode: 'all' | 'image' | 'video' | 'subtitle' | 'audio') => {
    const win = getWindow();
    const filterMap = {
      all: [
        { name: 'Media Files', extensions: ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'tif', 'tiff', 'bmp', 'ico', 'svg', 'mp4', 'mkv', 'mov', 'webm', 'avi', 'm4v', 'wmv'] },
        { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'tif', 'tiff', 'bmp', 'ico', 'svg'] },
        { name: 'Videos', extensions: ['mp4', 'mkv', 'mov', 'webm', 'avi', 'm4v', 'wmv', 'flv', 'ts'] },
        { name: 'All Files', extensions: ['*'] },
      ],
      image: [
        { name: 'Image Files', extensions: ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'tif', 'tiff', 'bmp', 'ico', 'svg'] },
        { name: 'All Files', extensions: ['*'] },
      ],
      video: [
        { name: 'Video Files', extensions: ['mp4', 'mkv', 'mov', 'webm', 'avi', 'm4v', 'wmv', 'flv', 'ts', 'mts'] },
        { name: 'All Files', extensions: ['*'] },
      ],
      subtitle: [{ name: 'Subtitles', extensions: ['srt', 'ass', 'ssa', 'vtt'] }],
      audio: [{ name: 'Audio Files', extensions: ['mp3', 'aac', 'wav', 'flac', 'ogg', 'm4a', 'opus'] }],
    };

    const res = await dialog.showOpenDialog(win ?? undefined!, {
      properties: mode === 'subtitle' || mode === 'audio' ? ['openFile'] : ['openFile', 'multiSelections'],
      filters: filterMap[mode],
    });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.handle('dialog:pickFolder', async () => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      properties: ['openDirectory', 'createDirectory'],
    });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });

  ipcMain.handle('dialog:saveFile', async (_e, defaultName: string, filters?: Array<{ name: string; extensions: string[] }>) => {
    const win = getWindow();
    const res = await dialog.showSaveDialog(win ?? undefined!, {
      defaultPath: defaultName,
      filters: filters ?? [{ name: 'All Files', extensions: ['*'] }],
    });
    return res.canceled ? null : res.filePath ?? null;
  });

  ipcMain.handle('library:scanFolder', (_e, opts) => scanMediaFolder(opts));

  ipcMain.handle('library:pasteClipboardImage', async () => {
    const items = await clipboard.read();
    let imgBuf: Buffer | null = null;
    for (const item of items) {
      const imgType = item.types.find((t) => t.startsWith('image/'));
      if (imgType) {
        const blob = await item.getType(imgType);
        if ('arrayBuffer' in blob) {
          imgBuf = Buffer.from(await blob.arrayBuffer());
        }
        break;
      }
    }
    if (!imgBuf || imgBuf.length === 0) return null;
    const cacheDir = store.getPreviewCacheDir();
    ensureDirectory(cacheDir);
    const outFile = path.join(cacheDir, `clipboard-${Date.now()}.png`);
    const pngBuf = await (await import('sharp')).default(imgBuf).png().toBuffer();
    fs.writeFileSync(outFile, pngBuf);
    allowedMediaPaths.add(path.resolve(outFile));
    const caps = await getCaps();
    return probeMediaFile(outFile, {
      ffprobePath: caps.ffmpeg.ffprobePath,
      ffmpegPath: caps.ffmpeg.path,
      previewCacheDir: cacheDir,
      generateThumbnail: true,
    });
  });

  ipcMain.handle('media:probeFiles', async (_e, paths: string[]) => {
    const caps = await getCaps();
    const cacheDir = store.getPreviewCacheDir();
    const out: MediaProbe[] = [];
    for (const p of paths) {
      const probe = await probeMediaFile(p, {
        ffprobePath: caps.ffmpeg.ffprobePath,
        ffmpegPath: caps.ffmpeg.path,
        previewCacheDir: cacheDir,
        generateThumbnail: true,
      });
      if (probe.filePath) {
        allowedMediaPaths.add(path.resolve(probe.filePath));
        store.addRecentFile(probe.filePath);
      }
      out.push(probe);
    }
    return out;
  });

  ipcMain.handle('media:imageStats', (_e, filePath: string) => analyzeImageStatsAndPalette(filePath));

  ipcMain.handle('media:imagePreview', async (_e, filePath: string, spec: ImageOperationSpec) => {
    const caps = await getCaps();
    const probe = await probeMediaFile(filePath, {
      ffprobePath: caps.ffmpeg.ffprobePath,
      ffmpegPath: caps.ffmpeg.path,
      previewCacheDir: store.getPreviewCacheDir(),
      generateThumbnail: false,
    });
    return generateImagePreviewDataUrl(probe, spec, store.getSettings().previewMaxDimension);
  });

  ipcMain.handle('media:imageDiff', (_e, pathA: string, pathB: string) =>
    generateImageDiff(pathA, pathB, store.getPreviewCacheDir())
  );

  ipcMain.handle('media:prepareVideoPreview', async (_e, filePath: string) => {
    const resolved = path.resolve(filePath);
    allowedMediaPaths.add(resolved);
    const ext = path.extname(resolved).toLowerCase();
    const caps = await getCaps();
    const probe = await probeMediaFile(resolved, {
      ffprobePath: caps.ffmpeg.ffprobePath,
      ffmpegPath: caps.ffmpeg.path,
      previewCacheDir: store.getPreviewCacheDir(),
    });

    const browserNativeExts = new Set(['.mp4', '.webm', '.m4v', '.mov']);
    const browserNativeCodecs = new Set(['h264', 'vp8', 'vp9', 'av1']);
    const codecOk = !probe.videoCodec || browserNativeCodecs.has(probe.videoCodec.toLowerCase());

    if (browserNativeExts.has(ext) && codecOk && (probe.bitDepth ?? 8) <= 8) {
      return {
        url: `morphe-media://local?path=${encodeURIComponent(resolved)}`,
        isProxy: false,
      };
    }

    // Generate lightweight H.264 preview proxy in cache so user can scrub non-HTML5 containers (MKV/AVI/HEVC/10-bit)
    if (!caps.ffmpeg.available) {
      return {
        url: `morphe-media://local?path=${encodeURIComponent(resolved)}`,
        isProxy: false,
        note: 'Container/codec may not play natively in Chromium preview without FFmpeg proxy.',
      };
    }

    const key = crypto
      .createHash('sha1')
      .update(`${resolved}:${probe.modifiedMs}:vprev`)
      .digest('hex');
    const proxyPath = path.join(store.getPreviewCacheDir(), `${key}.mp4`);
    if (!fs.existsSync(proxyPath)) {
      await runFfmpeg({
        ffmpegPath: caps.ffmpeg.path,
        durationSec: probe.durationSec,
        args: [
          '-y',
          '-i',
          resolved,
          '-t',
          '90',
          '-vf',
          'scale=960:-2:force_original_aspect_ratio=decrease',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          '26',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-movflags',
          '+faststart',
          proxyPath,
        ],
      });
    }
    allowedMediaPaths.add(proxyPath);
    return {
      url: `morphe-media://local?path=${encodeURIComponent(proxyPath)}`,
      isProxy: true,
      note: 'Reduced-resolution H.264 preview proxy (up to 90s) for Chromium scrubbing. Export processes full source.',
    };
  });

  ipcMain.handle('media:extractVideoFrame', async (_e, filePath: string, timeSec: number) => {
    const caps = await getCaps();
    if (!caps.ffmpeg.available) throw new Error('FFmpeg unavailable.');
    const cacheDir = store.getPreviewCacheDir();
    ensureDirectory(cacheDir);
    const outPng = path.join(cacheDir, `frame-${Date.now()}.png`);
    await runFfmpeg({
      ffmpegPath: caps.ffmpeg.path,
      args: ['-y', '-ss', String(Math.max(0, timeSec)), '-i', filePath, '-frames:v', '1', outPng],
    });
    const buf = fs.readFileSync(outPng);
    fs.unlinkSync(outPng);
    return `data:image/png;base64,${buf.toString('base64')}`;
  });

  ipcMain.handle('tools:runOcr', (_e, filePath: string, lang?: string) =>
    runLocalOcr({ imagePath: filePath, modelsDir: modelManager.getModelsDir(), lang })
  );

  ipcMain.handle('tools:detectBarcodes', (_e, filePath: string) => detectBarcodesAndQr(filePath));

  ipcMain.handle('library:findDuplicates', async (_e, paths: string[], checkExact: boolean, checkSimilarImages: boolean) => {
    const caps = await getCaps();
    const probes = await Promise.all(
      paths.map((p) =>
        probeMediaFile(p, {
          ffprobePath: caps.ffmpeg.ffprobePath,
          ffmpegPath: caps.ffmpeg.path,
          previewCacheDir: store.getPreviewCacheDir(),
        })
      )
    );
    return findDuplicateAndSimilarMedia(probes, { checkExact, checkSimilarImages });
  });

  ipcMain.handle('library:previewRename', async (_e, paths: string[], template: string) => {
    const caps = await getCaps();
    const probes = await Promise.all(
      paths.map((p) =>
        probeMediaFile(p, {
          ffprobePath: caps.ffmpeg.ffprobePath,
          ffmpegPath: caps.ffmpeg.path,
          previewCacheDir: store.getPreviewCacheDir(),
        })
      )
    );
    return previewBatchRename(probes, template);
  });

  ipcMain.handle('library:executeRename', (_e, plan) => executeBatchRename(plan));

  ipcMain.handle('library:trashConfirmed', async (_e, paths: string[]) => {
    let trashed = 0;
    const errors: string[] = [];
    for (const p of paths) {
      try {
        await shell.trashItem(path.resolve(p));
        trashed++;
      } catch (err) {
        errors.push(`${path.basename(p)}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return { trashed, errors };
  });

  ipcMain.handle('jobs:enqueue', (_e, input: EnqueueJobInput) => jobQueue.enqueue(input));
  ipcMain.handle('jobs:enqueueBatch', (_e, inputs: EnqueueJobInput[]) => jobQueue.enqueueBatch(inputs));
  ipcMain.handle('jobs:list', () => jobQueue.getJobs());
  ipcMain.handle('jobs:pauseQueue', () => {
    jobQueue.pauseQueue();
    return true;
  });
  ipcMain.handle('jobs:resumeQueue', () => {
    jobQueue.resumeQueue();
    return true;
  });
  ipcMain.handle('jobs:isQueuePaused', () => jobQueue.isPaused());
  ipcMain.handle('jobs:cancel', (_e, jobId: string) => jobQueue.cancelJob(jobId));
  ipcMain.handle('jobs:retry', (_e, jobId: string) => jobQueue.retryJob(jobId));
  ipcMain.handle('jobs:remove', (_e, jobId: string) => jobQueue.removeJob(jobId));
  ipcMain.handle('jobs:clearFinished', () => jobQueue.clearFinished());

  ipcMain.handle('jobs:exportReport', async (_e, format: 'csv' | 'txt', batchId?: string) => {
    const win = getWindow();
    const res = await dialog.showSaveDialog(win ?? undefined!, {
      defaultPath: `morphe-batch-report-${new Date().toISOString().slice(0, 10)}.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (res.canceled || !res.filePath) return null;

    if (format === 'csv') {
      fs.writeFileSync(res.filePath, jobQueue.exportBatchReportCsv(batchId), 'utf8');
    } else {
      const summary = buildBatchWorkflowSummary(jobQueue.getJobs(), batchId);
      const lines = [
        `Morphe Batch Report (${new Date().toISOString()})`,
        `Total: ${summary.total} | Succeeded: ${summary.succeeded} | Warnings: ${summary.warnings} | Failed: ${summary.failed} | Cancelled: ${summary.cancelled} | Skipped: ${summary.skipped}`,
        `Saved Space: ${summary.savedBytes} bytes`,
        '',
        ...jobQueue.getJobs().map((j) => `[${j.status}] ${j.title} -> ${j.outputPath} (${j.errorSummary ?? 'OK'})`),
      ];
      fs.writeFileSync(res.filePath, lines.join('\n'), 'utf8');
    }
    return res.filePath;
  });

  ipcMain.handle('presets:list', () => store.getAllPresets());
  ipcMain.handle('presets:save', (_e, preset: PresetItem) => store.savePreset(preset));
  ipcMain.handle('presets:delete', (_e, id: string) => store.deletePreset(id));

  ipcMain.handle('workflows:list', () => store.getAllWorkflows());
  ipcMain.handle('workflows:save', (_e, wf: WorkflowDefinition) => store.saveWorkflow(wf));
  ipcMain.handle('workflows:delete', (_e, id: string) => store.deleteWorkflow(id));

  ipcMain.handle('models:list', () => modelManager.listCatalog());
  ipcMain.handle('models:download', async (_e, modelId: string) => {
    const win = getWindow();
    return modelManager.downloadModel(modelId, (pct, downloadedBytes, totalBytes) => {
      win?.webContents.send('models:progress', { modelId, pct, downloadedBytes, totalBytes });
    });
  });
  ipcMain.handle('models:remove', (_e, modelId: string) => modelManager.removeModel(modelId));

  ipcMain.handle('os:openPath', (_e, filePath: string) => shell.openPath(path.resolve(filePath)));
  ipcMain.handle('os:showInExplorer', (_e, filePath: string) => {
    shell.showItemInFolder(path.resolve(filePath));
  });
  ipcMain.handle('os:copyText', async (_e, text: string) => {
    await clipboard.writeText(text);
  });

  ipcMain.handle('app:notices', () => {
    const readSafe = (candidates: string[], fallback: string) => {
      for (const p of candidates) {
        if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
      }
      return fallback;
    };
    const resBase = process.resourcesPath ?? process.cwd();
    const licenseText = readSafe(
      [path.join(resBase, 'LICENSE.txt'), path.join(process.cwd(), 'LICENSE')],
      'Licensed under GNU General Public License v3.0 or later (GPL-3.0-or-later).'
    );
    const thirdPartyNotices = readSafe(
      [path.join(resBase, 'THIRD_PARTY_NOTICES.md'), path.join(process.cwd(), 'docs', 'THIRD_PARTY_NOTICES.md')],
      'See THIRD_PARTY_NOTICES.md in application directory.'
    );
    return { licenseText, thirdPartyNotices };
  });

  ipcMain.handle('app:logs', () => logger.getRecentEntries(200));

  ipcMain.handle('app:featureMatrix', async (): Promise<FeatureMatrixEntry[]> => {
    const caps = await getCaps();
    const hasModel = (id: string) => Boolean(modelManager.getInstalledModelPath(id));
    return [
      { area: 'Image Formats', feature: 'JPEG / PNG / WebP / AVIF / TIFF / GIF / BMP / ICO / SVG', status: 'Implemented', notes: 'Powered by Sharp (libvips) + native BMP/ICO + SVG script sanitizer' },
      { area: 'Image Formats', feature: 'HEIC / HEIF & Camera RAW (DNG/CR2/NEF/ARW)', status: 'Unavailable', notes: 'Excluded from bundled LGPL/GPL binaries due to patent/LibRaw licensing' },
      { area: 'Image Compression', feature: 'Lossy/Lossless, Smart Mode, Target KB Size, Chroma Subsampling', status: 'Implemented', notes: 'MozJPEG, WebP, AVIF, PNG palette/zlib, iterative KB targeting' },
      { area: 'Image Editing', feature: 'Resize, Crop, Rotate, Flip, Border, Text/Image Watermark, Irreversible Redact, Collage, Tiles', status: 'Implemented', notes: 'All exports preserve originals and apply pixel-level irreversible redactions' },
      { area: 'Image Enhancement', feature: 'Brightness, Contrast, Exposure, Shadows/Highlights, Vibrance, Temp/Tint, Curves/Levels, Sharpen, Denoise', status: 'Implemented', notes: 'Real Sharp + RGBA tone curve processing' },
      { area: 'Image Specialist', feature: 'EXIF/GPS Viewer & Stripper, Palette, Histogram, Diff View, Local OCR, QR/Barcode', status: 'Implemented', notes: 'Tesseract.js (local cache), jsQR + ZXing, exifr, Sharp stats' },
      { area: 'Image AI', feature: 'AI Super-Resolution (ESPCN-x3 / Swin2SR-x2) & Subject Segmentation (U2-Net-p)', status: hasModel('espcn-x3-sr') || hasModel('u2netp-bg-remove') ? 'Implemented' : 'Partially implemented', notes: `ONNX Runtime ${caps.aiEngine.gpuAccelerated ? 'DirectML GPU + CPU' : 'CPU'}; optional ONNX models downloaded on user consent` },
      { area: 'Video Core', feature: 'MP4 / MKV / MOV / WebM / AVI Transcode, Smart Compress, Target Size, Two-Pass, Hardware Acceleration', status: caps.ffmpeg.available ? 'Implemented' : 'Unavailable', notes: `Detected encoders: ${caps.ffmpeg.videoEncoders.map((e) => e.id).join(', ')}` },
      { area: 'Video Editing', feature: 'Trim (Copy & Accurate), Split, Merge/Normalize, Slideshow, Crop/Rotate/Speed/Reverse, Audio/Subtitles, Stabilize', status: caps.ffmpeg.available ? 'Implemented' : 'Unavailable', notes: '2-pass vidstab stabilization, EBU R128 loudnorm, SRT mux/burn-in' },
      { area: 'Video AI', feature: 'Frame-by-Frame Local AI Video Upscaling (Preview Segment & Full)', status: caps.ffmpeg.available ? 'Partially implemented' : 'Unavailable', notes: 'Uses installed ONNX SR model per frame; disk-space checked before start' },
      { area: 'GIF & Animation', feature: 'Video->GIF, GIF->MP4/WebM, Images->GIF, Optimize Palette, Frame Extract, Contact Sheet', status: caps.ffmpeg.available ? 'Implemented' : 'Unavailable', notes: '2-pass adaptive palettegen/paletteuse with Bayer/Sierra/FS dither' },
      { area: 'Batch & Automation', feature: 'Batch Queue, Linear Step Workflow Builder, Presets, Exact/Similar Duplicate Finder, Batch Rename', status: 'Implemented', notes: 'Persistent queue, concurrency controls, dry-run validation, CSV/TXT reports' },
    ];
  });
}
