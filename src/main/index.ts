import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { app, BrowserWindow, nativeTheme, net, protocol } from 'electron';
import { pathToFileURL } from 'node:url';
import { ModelManager } from './engines/modelManager';
import { createJobExecutor } from './queue/jobExecutor';
import { JobQueueManager } from './queue/jobQueue';
import { registerIpcHandlers } from './ipc/handlers';
import { detectCapabilities } from './capabilities/detector';
import { cleanupAbandonedTempFiles } from './security/paths';
import { AppLogger } from './storage/logger';
import { SettingsStore } from './storage/settingsStore';

// Register custom protocols before app ready so bundled assets and local media streaming work cleanly with contextIsolation
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'morphe-app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
  {
    scheme: 'morphe-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      bypassCSP: false,
    },
  },
]);

const MEDIA_MIME_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
};

function withMediaCors(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  const body = res.status === 204 || res.status === 304 ? null : res.body;
  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function serveRangeMediaFile(filePath: string, request: Request): Response {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MEDIA_MIME_TYPES[ext] ?? 'application/octet-stream';
  const baseHeaders: Record<string, string> = {
    'Accept-Ranges': 'bytes',
    'Content-Type': contentType,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  };

  const rangeHeader = request.headers.get('range');
  if (rangeHeader) {
    const m = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (m) {
      let start = m[1] ? Number.parseInt(m[1], 10) : 0;
      let end = m[2] ? Number.parseInt(m[2], 10) : total - 1;
      if (!m[1] && m[2]) {
        const suffixLen = Number.parseInt(m[2], 10);
        start = Math.max(0, total - suffixLen);
        end = total - 1;
      }
      end = Math.min(end, total - 1);
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
        return new Response(null, {
          status: 416,
          headers: { ...baseHeaders, 'Content-Range': `bytes */${total}` },
        });
      }
      const chunkLen = end - start + 1;
      const webStream = Readable.toWeb(fs.createReadStream(filePath, { start, end })) as ReadableStream;
      return new Response(request.method === 'HEAD' ? null : webStream, {
        status: 206,
        headers: {
          ...baseHeaders,
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Content-Length': String(chunkLen),
        },
      });
    }
  }

  const webStream = Readable.toWeb(fs.createReadStream(filePath)) as ReadableStream;
  return new Response(request.method === 'HEAD' ? null : webStream, {
    status: 200,
    headers: {
      ...baseHeaders,
      'Content-Length': String(total),
    },
  });
}

const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_DIR);
const userDataDir = isPortable
  ? path.join(process.env.PORTABLE_EXECUTABLE_DIR!, 'morphe-data')
  : app.getPath('userData');

let mainWindow: BrowserWindow | null = null;
const allowedMediaPaths = new Set<string>();

function createMainWindow(): BrowserWindow {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(process.cwd(), 'build', 'icon.ico');

  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'Morphe — Media Toolkit',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#0f1218',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  const devUrl = process.env.MORPHE_DEV_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadURL('morphe-app://app/index.html');
  }

  win.on('closed', () => {
    mainWindow = null;
  });

  return win;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    const store = new SettingsStore(userDataDir);
    const logger = new AppLogger(userDataDir);
    const modelManager = new ModelManager(userDataDir);
    const settings = store.getSettings();

    nativeTheme.themeSource = settings.theme;
    cleanupAbandonedTempFiles(settings.tempDir);

    const jobQueue = new JobQueueManager({
      store,
      logger,
      getCapabilities: () =>
        detectCapabilities({
          customFfmpegPath: store.getSettings().customFfmpegPath,
          tempDir: store.getSettings().tempDir,
          outputDir: store.getSettings().defaultImageOutputDir,
          models: modelManager.listCatalog(),
        }),
      executor: createJobExecutor({ store, modelManager }),
      onJobsChanged: (jobs) => {
        for (const j of jobs) {
          if (j.outputPath) allowedMediaPaths.add(path.resolve(j.outputPath));
        }
        mainWindow?.webContents.send('jobs:updated', jobs);
      },
    });

    // Allow previously recorded outputs in preview
    for (const j of jobQueue.getJobs()) {
      if (j.outputPath) allowedMediaPaths.add(path.resolve(j.outputPath));
    }

    // Serve bundled renderer files under morphe-app://app/* so custom protocols and CORS behave consistently without file:// origin quirks
    const rendererRoot = path.resolve(__dirname, '..', '..', 'dist-renderer');
    protocol.handle('morphe-app', (request) => {
      try {
        const u = new URL(request.url);
        const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
        const target = path.resolve(rendererRoot, rel);
        if (target !== rendererRoot && !target.startsWith(rendererRoot + path.sep)) {
          return new Response('Forbidden', { status: 403 });
        }
        const finalTarget = fs.existsSync(target) && fs.statSync(target).isFile()
          ? target
          : path.join(rendererRoot, 'index.html');
        return net.fetch(pathToFileURL(finalTarget).toString());
      } catch {
        return new Response('Bad request', { status: 400 });
      }
    });

    // Serve local preview cache & explicitly imported/output files via morphe-media:// with full HTTP 206 byte-range support
    protocol.handle('morphe-media', async (request) => {
      if (request.method === 'OPTIONS') {
        return withMediaCors(new Response(null, { status: 204 }));
      }
      try {
        const u = new URL(request.url);
        if (u.hostname === 'cache') {
          const fileName = path.basename(decodeURIComponent(u.pathname));
          const cacheDir = path.resolve(store.getPreviewCacheDir());
          const target = path.resolve(cacheDir, fileName);
          if (!target.startsWith(cacheDir + path.sep) || !fs.existsSync(target)) {
            return withMediaCors(new Response('Not found', { status: 404 }));
          }
          return serveRangeMediaFile(target, request);
        }

        if (u.hostname === 'local') {
          const rawPath = u.searchParams.get('path');
          if (!rawPath) return withMediaCors(new Response('Bad request', { status: 400 }));
          const resolved = path.resolve(rawPath);
          if (!allowedMediaPaths.has(resolved) || !fs.existsSync(resolved)) {
            return withMediaCors(new Response('Forbidden', { status: 403 }));
          }
          return serveRangeMediaFile(resolved, request);
        }

        return withMediaCors(new Response('Not found', { status: 404 }));
      } catch {
        return withMediaCors(new Response('Bad request', { status: 400 }));
      }
    });

    registerIpcHandlers({
      getWindow: () => mainWindow,
      store,
      logger,
      modelManager,
      jobQueue,
      allowedMediaPaths,
      isPortable,
    });

    mainWindow = createMainWindow();
    logger.info('app', 'Morphe initialized cleanly');
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
}
