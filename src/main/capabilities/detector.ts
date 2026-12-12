import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import type {
  CapabilityReport,
  ImageOutputFormat,
  ModelCatalogItem,
  VideoCodec,
  VideoEncoderOption,
} from '../../shared/types';
import { getFreeDiskSpaceBytes } from '../security/paths';

const execFileAsync = promisify(execFile);

let cachedCapabilities: CapabilityReport | null = null;

function resolveOnPath(exeName: string): string | null {
  try {
    const paths = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
    for (const dir of paths) {
      const full = path.join(dir, exeName);
      if (fs.existsSync(full)) {
        try {
          return fs.realpathSync(full);
        } catch {
          return full;
        }
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export function resolveFfmpegBinaries(customFfmpegPath?: string): {
  ffmpegPath: string;
  ffprobePath: string;
  available: boolean;
} {
  const candidates: string[] = [];
  if (customFfmpegPath && customFfmpegPath.trim()) {
    candidates.push(customFfmpegPath.trim());
  }
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'bin', 'ffmpeg.exe'));
  }
  candidates.push(path.resolve(process.cwd(), 'resources', 'bin', 'ffmpeg.exe'));
  const onPath = resolveOnPath('ffmpeg.exe');
  if (onPath) candidates.push(onPath);

  for (const ffmpegCandidate of candidates) {
    if (fs.existsSync(ffmpegCandidate)) {
      const siblingProbe = path.join(path.dirname(ffmpegCandidate), 'ffprobe.exe');
      const pathProbe = resolveOnPath('ffprobe.exe') ?? '';
      const ffprobePath = fs.existsSync(siblingProbe) ? siblingProbe : pathProbe;
      return {
        ffmpegPath: ffmpegCandidate,
        ffprobePath,
        available: fs.existsSync(ffprobePath),
      };
    }
  }

  return { ffmpegPath: '', ffprobePath: '', available: false };
}

async function execQuiet(exe: string, args: string[], timeout = 8000): Promise<string> {
  try {
    const { stdout, stderr } = await execFileAsync(exe, args, {
      windowsHide: true,
      timeout,
      maxBuffer: 4 * 1024 * 1024,
    });
    return `${stdout}\n${stderr}`;
  } catch {
    return '';
  }
}

async function testEncoderWorks(ffmpegPath: string, encoderId: string): Promise<boolean> {
  try {
    await execFileAsync(
      ffmpegPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'nullsrc=s=256x256:d=0.1',
        '-frames:v',
        '1',
        '-pix_fmt',
        'yuv420p',
        '-c:v',
        encoderId,
        '-f',
        'null',
        '-',
      ],
      { windowsHide: true, timeout: 6000 }
    );
    return true;
  } catch {
    return false;
  }
}

async function detectWindowsGpus(): Promise<Array<{ name: string; vramBytes?: number; driverVersion?: string }>> {
  if (process.platform !== 'win32') return [];
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,DriverVersion | ConvertTo-Json -Compress',
      ],
      { windowsHide: true, timeout: 6000 }
    );
    const trimmed = stdout.trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list
      .filter((g) => g && g.Name)
      .map((g) => ({
        name: String(g.Name),
        vramBytes: typeof g.AdapterRAM === 'number' && g.AdapterRAM > 0 ? g.AdapterRAM : undefined,
        driverVersion: g.DriverVersion ? String(g.DriverVersion) : undefined,
      }));
  } catch {
    return [];
  }
}

export async function detectCapabilities(options: {
  customFfmpegPath?: string;
  tempDir: string;
  outputDir: string;
  models: ModelCatalogItem[];
  forceRefresh?: boolean;
}): Promise<CapabilityReport> {
  if (cachedCapabilities && !options.forceRefresh) {
    return {
      ...cachedCapabilities,
      freeRamBytes: os.freemem(),
      aiEngine: {
        ...cachedCapabilities.aiEngine,
        models: options.models,
      },
      disk: {
        tempDir: options.tempDir,
        tempFreeBytes: getFreeDiskSpaceBytes(options.tempDir),
        outputDir: options.outputDir,
        outputFreeBytes: getFreeDiskSpaceBytes(options.outputDir),
      },
    };
  }

  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model?.trim() ?? 'Unknown x64 CPU';
  const gpus = await detectWindowsGpus();

  const bins = resolveFfmpegBinaries(options.customFfmpegPath);
  let ffmpegVersion = 'Unavailable';
  let isGpl = false;
  let hwaccels: string[] = [];
  const videoEncoders: VideoEncoderOption[] = [];
  const audioEncoders: string[] = [];
  let filters: string[] = [];
  let decoders: string[] = [];
  let heicSupport: 'unavailable' | 'ffmpeg' | 'system' = 'unavailable';

  if (bins.available) {
    const versionOut = await execQuiet(bins.ffmpegPath, ['-version']);
    const firstLine = versionOut.split(/\r?\n/)[0] ?? '';
    ffmpegVersion = firstLine.replace(/^ffmpeg version\s+/i, '').trim() || 'Detected';
    isGpl = /--enable-gpl/i.test(versionOut);

    const hwOut = await execQuiet(bins.ffmpegPath, ['-hide_banner', '-hwaccels']);
    hwaccels = hwOut
      .split(/\r?\n/)
      .slice(1)
      .map((l) => l.trim())
      .filter(Boolean);

    const encOut = await execQuiet(bins.ffmpegPath, ['-hide_banner', '-encoders']);
    const decOut = await execQuiet(bins.ffmpegPath, ['-hide_banner', '-decoders']);
    const fltOut = await execQuiet(bins.ffmpegPath, ['-hide_banner', '-filters']);

    const candidateVideoEncoders: Array<VideoEncoderOption> = [
      { id: 'h264_nvenc', label: 'H.264 (NVIDIA NVENC)', codec: 'h264', isHardware: true, backend: 'nvenc' },
      { id: 'hevc_nvenc', label: 'H.265 / HEVC (NVIDIA NVENC)', codec: 'h265', isHardware: true, backend: 'nvenc' },
      { id: 'av1_nvenc', label: 'AV1 (NVIDIA NVENC)', codec: 'av1', isHardware: true, backend: 'nvenc' },
      { id: 'h264_qsv', label: 'H.264 (Intel Quick Sync)', codec: 'h264', isHardware: true, backend: 'qsv' },
      { id: 'hevc_qsv', label: 'H.265 / HEVC (Intel Quick Sync)', codec: 'h265', isHardware: true, backend: 'qsv' },
      { id: 'av1_qsv', label: 'AV1 (Intel Quick Sync)', codec: 'av1', isHardware: true, backend: 'qsv' },
      { id: 'h264_amf', label: 'H.264 (AMD AMF)', codec: 'h264', isHardware: true, backend: 'amf' },
      { id: 'hevc_amf', label: 'H.265 / HEVC (AMD AMF)', codec: 'h265', isHardware: true, backend: 'amf' },
      { id: 'av1_amf', label: 'AV1 (AMD AMF)', codec: 'av1', isHardware: true, backend: 'amf' },
      { id: 'libx264', label: 'H.264 (Software libx264)', codec: 'h264', isHardware: false, backend: 'software' },
      { id: 'libx265', label: 'H.265 / HEVC (Software libx265)', codec: 'h265', isHardware: false, backend: 'software' },
      { id: 'libsvtav1', label: 'AV1 (Software SVT-AV1)', codec: 'av1', isHardware: false, backend: 'software' },
      { id: 'libaom-av1', label: 'AV1 (Software libaom)', codec: 'av1', isHardware: false, backend: 'software' },
      { id: 'libvpx-vp9', label: 'VP9 (Software libvpx)', codec: 'vp9', isHardware: false, backend: 'software' },
      { id: 'mpeg4', label: 'MPEG-4 Part 2 (Software)', codec: 'mpeg4', isHardware: false, backend: 'software' },
    ];

    const availableEncNames = new Set<string>();
    for (const line of encOut.split(/\r?\n/)) {
      const m = /^\s*[VAS][A-Z.]{5}\s+([^\s]+)/.exec(line);
      if (m?.[1]) availableEncNames.add(m[1]);
    }

    // Verify hardware encoders actually initialize on the user's GPU/driver
    const hwChecks = await Promise.all(
      candidateVideoEncoders
        .filter((e) => availableEncNames.has(e.id))
        .map(async (enc) => ({
          enc,
          works: enc.isHardware ? await testEncoderWorks(bins.ffmpegPath, enc.id) : true,
        }))
    );

    for (const item of hwChecks) {
      if (item.works) videoEncoders.push(item.enc);
    }

    for (const audioEnc of ['aac', 'libopus', 'libmp3lame', 'flac', 'libvorbis', 'pcm_s16le']) {
      if (availableEncNames.has(audioEnc)) {
        audioEncoders.push(audioEnc);
      }
    }

    const decSet = new Set<string>();
    for (const line of decOut.split(/\r?\n/)) {
      const m = /^\s*[VAS][A-Z.]{5}\s+([^\s]+)/.exec(line);
      if (m?.[1]) decSet.add(m[1]);
    }
    decoders = Array.from(decSet);

    const fltList: string[] = [];
    for (const line of fltOut.split(/\r?\n/)) {
      const m = /^\s*[T.S.C.]+\s+([^\s]+)/.exec(line);
      if (m?.[1]) fltList.push(m[1]);
    }
    filters = fltList;

    if (decSet.has('hevc') && /heif/i.test(await execQuiet(bins.ffmpegPath, ['-hide_banner', '-demuxers']))) {
      heicSupport = 'ffmpeg';
    }
  }

  // Image engine capabilities
  const sharpFormats = sharp.format;
  const supportedInputs: string[] = [];
  for (const [key, fmt] of Object.entries(sharpFormats)) {
    if (fmt.input.file || fmt.input.buffer) supportedInputs.push(key);
  }
  const supportedOutputs: ImageOutputFormat[] = [
    'jpeg',
    'png',
    'webp',
    'avif',
    'tiff',
    'gif',
    'bmp',
    'ico',
    'svg',
  ];

  // AI / ONNX Runtime capability detection
  let ortAvailable = false;
  let ortVersion = 'Unavailable';
  let availableProviders: string[] = [];
  let preferredProvider: 'dml' | 'cpu' | 'none' = 'none';
  let gpuAccelerated = false;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ort = require('onnxruntime-node') as { versions?: Record<string, string>; InferenceSession?: unknown };
    ortAvailable = Boolean(ort?.InferenceSession);
    const ortPkgPath = require.resolve('onnxruntime-node/package.json');
    const ortPkg = JSON.parse(fs.readFileSync(ortPkgPath, 'utf8')) as { version?: string };
    ortVersion = ortPkg.version ?? '1.x';

    const dmlDll = path.join(path.dirname(ortPkgPath), 'bin', 'napi-v6', 'win32', 'x64', 'DirectML.dll');
    const hasGpu = gpus.some((g) => !/basic display/i.test(g.name));
    if (process.platform === 'win32' && fs.existsSync(dmlDll) && hasGpu) {
      availableProviders = ['dml', 'cpu'];
      preferredProvider = 'dml';
      gpuAccelerated = true;
    } else if (ortAvailable) {
      availableProviders = ['cpu'];
      preferredProvider = 'cpu';
    }
  } catch {
    ortAvailable = false;
  }

  const report: CapabilityReport = {
    platform: process.platform,
    osVersion: `${os.type()} ${os.release()}`,
    arch: process.arch,
    cpuModel,
    logicalCores: cpus.length,
    totalRamBytes: os.totalmem(),
    freeRamBytes: os.freemem(),
    gpus,
    ffmpeg: {
      available: bins.available,
      path: bins.ffmpegPath,
      ffprobePath: bins.ffprobePath,
      version: ffmpegVersion,
      isGpl,
      licenseLabel: isGpl ? 'GPL-3.0-or-later (static FFmpeg build)' : 'LGPL / Custom',
      hwaccels,
      videoEncoders,
      audioEncoders,
      filters,
      decoders,
    },
    imageEngine: {
      sharpVersion: sharp.versions.sharp ?? 'unknown',
      libvipsVersion: sharp.versions.vips ?? 'unknown',
      supportedInputs,
      supportedOutputs,
      heicSupport,
      rawSupport: 'unavailable',
      jxlSupport: supportedInputs.includes('jxl') ? 'supported' : 'unavailable',
    },
    aiEngine: {
      ortAvailable,
      ortVersion,
      availableProviders,
      preferredProvider,
      gpuAccelerated,
      ocrAvailable: true,
      qrAvailable: true,
      models: options.models,
    },
    disk: {
      tempDir: options.tempDir,
      tempFreeBytes: getFreeDiskSpaceBytes(options.tempDir),
      outputDir: options.outputDir,
      outputFreeBytes: getFreeDiskSpaceBytes(options.outputDir),
    },
  };

  cachedCapabilities = report;
  return report;
}

export function selectVideoEncoder(
  capabilities: CapabilityReport,
  codec: Exclude<VideoCodec, 'copy'>,
  hwPreference: 'auto' | 'nvenc' | 'qsv' | 'amf' | 'software',
  explicitEncoderId?: string
): VideoEncoderOption | null {
  const matching = capabilities.ffmpeg.videoEncoders.filter((e) => e.codec === codec);
  if (matching.length === 0) return null;

  if (explicitEncoderId) {
    const exact = matching.find((e) => e.id === explicitEncoderId);
    if (exact) return exact;
  }

  if (hwPreference === 'software') {
    return matching.find((e) => !e.isHardware) ?? matching[0] ?? null;
  }

  if (hwPreference !== 'auto') {
    const preferredHw = matching.find((e) => e.backend === hwPreference);
    if (preferredHw) return preferredHw;
  }

  // Auto: prefer NVENC -> AMF -> QSV -> Software
  const priority: Array<VideoEncoderOption['backend']> = ['nvenc', 'amf', 'qsv', 'software'];
  for (const backend of priority) {
    const found = matching.find((e) => e.backend === backend);
    if (found) return found;
  }
  return matching[0] ?? null;
}
