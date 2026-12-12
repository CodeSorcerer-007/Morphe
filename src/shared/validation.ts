import { IMAGE_FORMAT_MATRIX, VIDEO_CONTAINER_MATRIX } from './formats';
import type {
  CapabilityReport,
  GifOperationSpec,
  ImageOperationSpec,
  MediaProbe,
  VideoOperationSpec,
} from './types';

export interface ValidationIssue {
  level: 'error' | 'warning';
  message: string;
}

export function validateImageOperation(
  probe: MediaProbe | null,
  spec: ImageOperationSpec
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (probe && (probe.status === 'corrupt' || probe.status === 'encrypted' || probe.status === 'unsupported')) {
    issues.push({
      level: 'error',
      message: `Input file "${probe.fileName}" cannot be processed (${probe.statusReason ?? probe.status}).`,
    });
  }

  if (spec.quality < 1 || spec.quality > 100) {
    issues.push({ level: 'error', message: 'Image quality must be between 1 and 100.' });
  }

  if (spec.resize.enabled) {
    if (spec.resize.mode === 'exact') {
      if ((spec.resize.width ?? 0) <= 0 && (spec.resize.height ?? 0) <= 0) {
        issues.push({ level: 'error', message: 'Exact resize requires a positive width or height.' });
      }
      if ((spec.resize.width ?? 0) > 32768 || (spec.resize.height ?? 0) > 32768) {
        issues.push({ level: 'error', message: 'Target image dimension exceeds safe 32,768px limit.' });
      }
    } else if (spec.resize.mode === 'percent') {
      if ((spec.resize.percent ?? 0) <= 0 || (spec.resize.percent ?? 0) > 2000) {
        issues.push({ level: 'error', message: 'Resize percentage must be between 1% and 2000%.' });
      }
    } else if ((spec.resize.edgePx ?? 0) <= 0) {
      issues.push({ level: 'error', message: 'Target edge dimension must be greater than 0.' });
    }
    if (spec.resize.dpi && !spec.resize.width && !spec.resize.height && spec.resize.mode === 'percent' && spec.resize.percent === 100) {
      issues.push({
        level: 'warning',
        message: 'Changing DPI metadata alone updates print metadata without adding or resampling pixels.',
      });
    }
  }

  if (spec.crop.enabled) {
    if (spec.crop.width <= 0 || spec.crop.height <= 0) {
      issues.push({ level: 'error', message: 'Crop width and height must be positive.' });
    }
    if (spec.crop.unit === 'percent' && (spec.crop.x + spec.crop.width > 100.01 || spec.crop.y + spec.crop.height > 100.01)) {
      issues.push({ level: 'error', message: 'Crop region exceeds 100% image bounds.' });
    }
  }

  const targetFmt = spec.format === 'same' ? (probe?.format as keyof typeof IMAGE_FORMAT_MATRIX | undefined) : spec.format;
  if (targetFmt && IMAGE_FORMAT_MATRIX[targetFmt]) {
    const desc = IMAGE_FORMAT_MATRIX[targetFmt];
    if (probe?.hasAlpha && !desc.supportsAlpha) {
      issues.push({
        level: 'warning',
        message: `${desc.label} does not support transparency. Alpha channel will be flattened using ${spec.flattenColor ?? '#ffffff'}.`,
      });
    }
    if (probe?.metadata.hasExif && !desc.supportsExif && spec.metadataMode === 'keep') {
      issues.push({
        level: 'warning',
        message: `${desc.label} does not support EXIF metadata; EXIF tags will not be preserved.`,
      });
    }
    if (probe?.isAnimated && !desc.supportsAnimation) {
      issues.push({
        level: 'warning',
        message: `${desc.label} is static; only the first frame of this animated image will be exported.`,
      });
    }
  }

  if (spec.targetSizeKb !== undefined && spec.targetSizeKb > 0) {
    if (spec.targetSizeKb < 2) {
      issues.push({ level: 'error', message: 'Target file size must be at least 2 KB.' });
    } else {
      issues.push({
        level: 'warning',
        message: 'Target-size compression iterates quality levels to get close to the target; exact byte size cannot be guaranteed for lossless or high-entropy images.',
      });
    }
  }

  if (spec.redactRegions.length > 0) {
    issues.push({
      level: 'warning',
      message: `Redaction applies an irreversible pixel operation to ${spec.redactRegions.length} region(s) in the exported copy.`,
    });
  }

  return issues;
}

export function validateVideoOperation(
  probe: MediaProbe | null,
  spec: VideoOperationSpec,
  capabilities: CapabilityReport | null
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (capabilities && !capabilities.ffmpeg.available) {
    issues.push({
      level: 'error',
      message: 'FFmpeg is unavailable. Configure FFmpeg path in Settings before running video jobs.',
    });
    return issues;
  }

  if (probe && (probe.status === 'corrupt' || probe.status === 'encrypted' || probe.status === 'unsupported')) {
    issues.push({
      level: 'error',
      message: `Input video "${probe.fileName}" is not playable/readable (${probe.statusReason ?? probe.status}).`,
    });
  }

  const matrix = VIDEO_CONTAINER_MATRIX[spec.container];
  if (spec.audio.action !== 'extract' && !matrix.supportedVideoCodecs.includes(spec.videoCodec)) {
    issues.push({
      level: 'error',
      message: `Container ${matrix.label} does not support video codec "${spec.videoCodec}". Allowed: ${matrix.supportedVideoCodecs.join(', ')}.`,
    });
  }

  if (
    spec.audio.action === 'encode' &&
    !matrix.supportedAudioCodecs.includes(spec.audio.codec)
  ) {
    issues.push({
      level: 'error',
      message: `Container ${matrix.label} does not support audio codec "${spec.audio.codec}". Allowed: ${matrix.supportedAudioCodecs.join(', ')}.`,
    });
  }

  if (spec.trim?.enabled) {
    if (spec.trim.startSec < 0) {
      issues.push({ level: 'error', message: 'Trim start time cannot be negative.' });
    }
    if (spec.trim.endSec !== undefined && spec.trim.endSec <= spec.trim.startSec) {
      issues.push({ level: 'error', message: 'Trim end time must be greater than start time.' });
    }
    if (spec.trim.mode === 'stream_copy') {
      issues.push({
        level: 'warning',
        message: 'Stream-copy trim cuts at nearest keyframes for zero quality loss; frame-exact cuts require re-encoding.',
      });
    }
  }

  if (spec.qualityMode === 'crf' && spec.crf >= 34) {
    issues.push({
      level: 'warning',
      message: `High CRF (${spec.crf}) may cause substantial blocking or compression quality loss.`,
    });
  }

  if (spec.qualityMode === 'target_size') {
    if (!spec.targetSizeMb || spec.targetSizeMb <= 0.1) {
      issues.push({ level: 'error', message: 'Target size must be greater than 0.1 MB.' });
    }
    if (!probe?.durationSec) {
      issues.push({ level: 'error', message: 'Target-size bitrate calculation requires known source video duration.' });
    }
  }

  if (spec.reverse && probe?.durationSec && probe.durationSec > 120) {
    issues.push({
      level: 'warning',
      message: 'Reversing videos longer than 2 minutes requires buffering decoded frames in RAM and may fail on memory-limited systems.',
    });
  }

  if (spec.subtitles.action === 'add_mux' && !matrix.supportsSubtitles) {
    issues.push({
      level: 'error',
      message: `${matrix.label} does not support muxing soft subtitle tracks. Switch to MP4/MKV or use Burn-in subtitles.`,
    });
  }

  if (spec.videoCodec !== 'copy' && spec.audio.action !== 'extract') {
    issues.push({
      level: 'warning',
      message: 'Re-encoding video streams alters pixel data and can slightly reduce quality unless lossless settings are used.',
    });
  }

  return issues;
}

export function validateGifOperation(spec: GifOperationSpec): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (spec.fps < 1 || spec.fps > 60) {
    issues.push({ level: 'error', message: 'GIF frame rate must be between 1 and 60 fps.' });
  }
  if (spec.maxColors < 4 || spec.maxColors > 256) {
    issues.push({ level: 'error', message: 'GIF palette colors must be between 4 and 256.' });
  }
  if (spec.startSec !== undefined && spec.endSec !== undefined && spec.endSec <= spec.startSec) {
    issues.push({ level: 'error', message: 'GIF end time must be after start time.' });
  }
  if (spec.fps > 24 && (spec.width ?? 0) > 800) {
    issues.push({
      level: 'warning',
      message: 'High-FPS wide GIFs produce large files; consider MP4/WebM or reducing width/FPS.',
    });
  }
  return issues;
}
