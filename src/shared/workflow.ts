import type {
  WorkflowDefinition,
  WorkflowStep,
  WorkflowStepKind,
  WorkflowValidationResult,
} from './types';

export const WORKFLOW_STEP_CATALOG: Record<
  WorkflowStepKind,
  {
    label: string;
    inputType: 'image' | 'video' | 'gif';
    outputType: 'image' | 'video' | 'gif';
    lossyWarning?: string;
    defaultParams: Record<string, unknown>;
  }
> = {
  strip_metadata: {
    label: 'Strip EXIF / GPS Metadata',
    inputType: 'image',
    outputType: 'image',
    defaultParams: { mode: 'strip_gps' },
  },
  image_resize: {
    label: 'Resize Image',
    inputType: 'image',
    outputType: 'image',
    defaultParams: { mode: 'longest', edgePx: 1920, preventUpscale: true },
  },
  image_color: {
    label: 'Color & Sharpen Adjustment',
    inputType: 'image',
    outputType: 'image',
    defaultParams: { contrast: 5, saturation: 5, sharpen: 1.2 },
  },
  image_watermark: {
    label: 'Apply Text Watermark',
    inputType: 'image',
    outputType: 'image',
    defaultParams: { text: 'Morphe', opacity: 0.4, position: 'bottom-right' },
  },
  image_convert_compress: {
    label: 'Convert & Compress Image',
    inputType: 'image',
    outputType: 'image',
    lossyWarning: 'Lossy encoding (JPEG/WebP/AVIF) discards pixel detail when quality < 100.',
    defaultParams: { format: 'webp', quality: 82 },
  },
  video_trim: {
    label: 'Trim Video Segment',
    inputType: 'video',
    outputType: 'video',
    defaultParams: { startSec: 0, trimEndOffsetSec: 0 },
  },
  video_scale: {
    label: 'Scale Video Resolution',
    inputType: 'video',
    outputType: 'video',
    lossyWarning: 'Scaling requires video re-encoding.',
    defaultParams: { width: 1920, height: 1080 },
  },
  video_transcode: {
    label: 'Transcode Video Codec',
    inputType: 'video',
    outputType: 'video',
    lossyWarning: 'Transcoding re-encodes video streams and may reduce quality depending on CRF/bitrate.',
    defaultParams: { container: 'mp4', videoCodec: 'h264', crf: 22 },
  },
  video_audio_normalize: {
    label: 'Normalize Audio Loudness',
    inputType: 'video',
    outputType: 'video',
    defaultParams: { loudnorm: true },
  },
  video_to_gif: {
    label: 'Convert Video to Optimized GIF',
    inputType: 'video',
    outputType: 'gif',
    lossyWarning: 'GIF reduces color depth to 256 palette colors and drops audio tracks.',
    defaultParams: { width: 640, fps: 15, maxColors: 192 },
  },
};

export function validateWorkflow(workflow: WorkflowDefinition): WorkflowValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const stepTypes: Array<{ stepId: string; inputType: string; outputType: string }> = [];

  const activeSteps = workflow.steps.filter((s) => s.enabled);
  if (activeSteps.length === 0) {
    errors.push('Workflow has no enabled steps.');
    return { valid: false, errors, warnings, stepTypes };
  }

  let currentType: 'image' | 'video' | 'gif' = workflow.targetMedia;

  for (let i = 0; i < activeSteps.length; i++) {
    const step = activeSteps[i]!;
    const meta = WORKFLOW_STEP_CATALOG[step.kind];
    if (!meta) {
      errors.push(`Step ${i + 1} (${step.label}) uses unknown step kind "${step.kind}".`);
      continue;
    }

    stepTypes.push({
      stepId: step.id,
      inputType: meta.inputType,
      outputType: meta.outputType,
    });

    if (meta.inputType !== currentType) {
      errors.push(
        `Step ${i + 1} ("${step.label}") expects ${meta.inputType} input, but previous stage produces ${currentType}.`
      );
    }

    if (meta.lossyWarning) {
      warnings.push(`${step.label}: ${meta.lossyWarning}`);
    }

    if (step.kind === 'strip_metadata' && step.params.mode === 'strip_all') {
      warnings.push(`${step.label}: Stripping all metadata removes EXIF, GPS, and camera tags.`);
    }

    currentType = meta.outputType;
  }

  // Check multiple convert/transcode steps
  const encodeSteps = activeSteps.filter(
    (s) => s.kind === 'image_convert_compress' || s.kind === 'video_transcode'
  );
  if (encodeSteps.length > 1) {
    warnings.push('Multiple encode/transcode steps detected; they will be consolidated or cause extra generation loss.');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings: Array.from(new Set(warnings)),
    stepTypes,
  };
}

export function createWorkflowStep(kind: WorkflowStepKind, id: string): WorkflowStep {
  const meta = WORKFLOW_STEP_CATALOG[kind];
  return {
    id,
    kind,
    label: meta.label,
    enabled: true,
    inputType: meta.inputType,
    outputType: meta.outputType,
    params: { ...meta.defaultParams },
  };
}
