import type {
  AudioCodec,
  ImageOutputFormat,
  VideoCodec,
  VideoContainer,
} from './types';

export interface ImageFormatDescriptor {
  id: ImageOutputFormat;
  label: string;
  extensions: string[];
  supportsAlpha: boolean;
  supportsAnimation: boolean;
  supportsLossless: boolean;
  supportsLossy: boolean;
  supportsExif: boolean;
  supportsIcc: boolean;
  notes: string;
}

export const IMAGE_FORMAT_MATRIX: Record<ImageOutputFormat, ImageFormatDescriptor> = {
  jpeg: {
    id: 'jpeg',
    label: 'JPEG',
    extensions: ['.jpg', '.jpeg'],
    supportsAlpha: false,
    supportsAnimation: false,
    supportsLossless: false,
    supportsLossy: true,
    supportsExif: true,
    supportsIcc: true,
    notes: 'Universal lossy photo format. Transparency is flattened to the selected background color.',
  },
  png: {
    id: 'png',
    label: 'PNG',
    extensions: ['.png'],
    supportsAlpha: true,
    supportsAnimation: false,
    supportsLossless: true,
    supportsLossy: true,
    supportsExif: true,
    supportsIcc: true,
    notes: 'Lossless raster with full alpha transparency; optional palette quantization reduces size.',
  },
  webp: {
    id: 'webp',
    label: 'WebP',
    extensions: ['.webp'],
    supportsAlpha: true,
    supportsAnimation: true,
    supportsLossless: true,
    supportsLossy: true,
    supportsExif: true,
    supportsIcc: true,
    notes: 'Modern web image format supporting both lossy/lossless compression, alpha, and animation.',
  },
  avif: {
    id: 'avif',
    label: 'AVIF',
    extensions: ['.avif'],
    supportsAlpha: true,
    supportsAnimation: false,
    supportsLossless: true,
    supportsLossy: true,
    supportsExif: true,
    supportsIcc: true,
    notes: 'High-efficiency AV1-based image format with alpha and HDR/wide-gamut support.',
  },
  tiff: {
    id: 'tiff',
    label: 'TIFF',
    extensions: ['.tif', '.tiff'],
    supportsAlpha: true,
    supportsAnimation: false,
    supportsLossless: true,
    supportsLossy: true,
    supportsExif: true,
    supportsIcc: true,
    notes: 'Archival & print format supporting high bit depth, alpha, and ICC profiles.',
  },
  gif: {
    id: 'gif',
    label: 'GIF',
    extensions: ['.gif'],
    supportsAlpha: true,
    supportsAnimation: true,
    supportsLossless: true,
    supportsLossy: false,
    supportsExif: false,
    supportsIcc: false,
    notes: 'Indexed 256-color palette with binary 1-bit transparency and animation.',
  },
  bmp: {
    id: 'bmp',
    label: 'BMP',
    extensions: ['.bmp'],
    supportsAlpha: true,
    supportsAnimation: false,
    supportsLossless: true,
    supportsLossy: false,
    supportsExif: false,
    supportsIcc: false,
    notes: 'Uncompressed Windows bitmap. EXIF and ICC metadata are not preserved.',
  },
  ico: {
    id: 'ico',
    label: 'ICO',
    extensions: ['.ico'],
    supportsAlpha: true,
    supportsAnimation: false,
    supportsLossless: true,
    supportsLossy: false,
    supportsExif: false,
    supportsIcc: false,
    notes: 'Windows icon container embedding PNG frames up to 256×256.',
  },
  svg: {
    id: 'svg',
    label: 'SVG',
    extensions: ['.svg'],
    supportsAlpha: true,
    supportsAnimation: false,
    supportsLossless: true,
    supportsLossy: false,
    supportsExif: false,
    supportsIcc: false,
    notes: 'Vector input rasterized safely without executing scripts; SVG-to-SVG runs sanitization.',
  },
};

export interface VideoContainerCompatibility {
  container: VideoContainer;
  label: string;
  supportedVideoCodecs: VideoCodec[];
  supportedAudioCodecs: AudioCodec[];
  supportsSubtitles: boolean;
  supportsChapters: boolean;
  notes: string;
}

export const VIDEO_CONTAINER_MATRIX: Record<VideoContainer, VideoContainerCompatibility> = {
  mp4: {
    container: 'mp4',
    label: 'MP4 (.mp4)',
    supportedVideoCodecs: ['h264', 'h265', 'av1', 'mpeg4', 'copy'],
    supportedAudioCodecs: ['aac', 'mp3', 'opus', 'flac', 'copy'],
    supportsSubtitles: true,
    supportsChapters: true,
    notes: 'Broadest hardware & web playback compatibility. Subtitles use mov_text when muxed.',
  },
  mkv: {
    container: 'mkv',
    label: 'Matroska (.mkv)',
    supportedVideoCodecs: ['h264', 'h265', 'av1', 'vp9', 'mpeg4', 'copy'],
    supportedAudioCodecs: ['aac', 'opus', 'mp3', 'flac', 'vorbis', 'pcm', 'copy'],
    supportsSubtitles: true,
    supportsChapters: true,
    notes: 'Flexible archival container preserving SRT/ASS subtitles, multiple audio tracks, and chapters.',
  },
  mov: {
    container: 'mov',
    label: 'QuickTime (.mov)',
    supportedVideoCodecs: ['h264', 'h265', 'mpeg4', 'copy'],
    supportedAudioCodecs: ['aac', 'mp3', 'pcm', 'copy'],
    supportsSubtitles: true,
    supportsChapters: true,
    notes: 'Apple/editing container compatible with H.264/HEVC and PCM/AAC audio.',
  },
  webm: {
    container: 'webm',
    label: 'WebM (.webm)',
    supportedVideoCodecs: ['vp9', 'av1', 'copy'],
    supportedAudioCodecs: ['opus', 'vorbis', 'copy'],
    supportsSubtitles: false,
    supportsChapters: true,
    notes: 'Web-native open container requiring VP9/AV1 video and Opus/Vorbis audio.',
  },
  avi: {
    container: 'avi',
    label: 'AVI (.avi)',
    supportedVideoCodecs: ['h264', 'mpeg4', 'copy'],
    supportedAudioCodecs: ['mp3', 'pcm', 'copy'],
    supportsSubtitles: false,
    supportsChapters: false,
    notes: 'Legacy Windows container; chapters and modern soft subtitles are not reliably preserved.',
  },
};

export const SUPPORTED_IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.avif',
  '.tif',
  '.tiff',
  '.gif',
  '.bmp',
  '.ico',
  '.svg',
  '.heic',
  '.heif',
  '.dng',
  '.cr2',
  '.nef',
  '.arw',
  '.jxl',
]);

export const SUPPORTED_VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.mkv',
  '.mov',
  '.webm',
  '.avi',
  '.m4v',
  '.wmv',
  '.flv',
  '.ts',
  '.mts',
  '.m2ts',
  '.mpg',
  '.mpeg',
  '.3gp',
]);

export function inferMediaKindByExtension(ext: string): 'image' | 'video' | 'gif' | 'unknown' {
  const lower = ext.toLowerCase();
  if (lower === '.gif') return 'gif';
  if (SUPPORTED_IMAGE_EXTENSIONS.has(lower)) return 'image';
  if (SUPPORTED_VIDEO_EXTENSIONS.has(lower)) return 'video';
  return 'unknown';
}

export function formatToExtension(format: ImageOutputFormat): string {
  return IMAGE_FORMAT_MATRIX[format]?.extensions[0] ?? `.${format}`;
}

export function extensionToImageFormat(ext: string): ImageOutputFormat | null {
  const clean = ext.toLowerCase().startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
  for (const desc of Object.values(IMAGE_FORMAT_MATRIX)) {
    if (desc.extensions.includes(clean)) return desc.id;
  }
  return null;
}

export function estimateVideoSizeBytes(
  durationSec: number | undefined,
  videoBitrateKbps: number | undefined,
  audioBitrateKbps: number | undefined
): number | null {
  if (!durationSec || durationSec <= 0 || !videoBitrateKbps || videoBitrateKbps <= 0) {
    return null;
  }
  const totalKbps = videoBitrateKbps + (audioBitrateKbps ?? 0);
  // Rough 2% container overhead estimate
  return Math.round(((totalKbps * 1000) / 8) * durationSec * 1.02);
}

export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(val >= 100 ? 0 : val >= 10 ? 1 : 2)} ${units[idx]}`;
}

export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '—';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.round((seconds - Math.floor(seconds)) * 10);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${ms}`;
}
