import fs from 'node:fs';
import path from 'node:path';
import { createDefaultGifOperation, createDefaultImageOperation, createDefaultVideoOperation } from '../../shared/presets';
import { validateWorkflow } from '../../shared/workflow';
import type { ImageOperationSpec, VideoOperationSpec, WorkflowDefinition } from '../../shared/types';
import type { JobExecutor } from '../queue/jobQueue';
import { createTempPath, safeUnlink } from '../security/paths';
import { SettingsStore } from '../storage/settingsStore';
import { runAiImageTask, runAiVideoUpscale } from '../engines/aiEngine';
import { processGifOperation } from '../engines/gifEngine';
import { processImageCollage, processImageFile } from '../engines/imageEngine';
import { probeMediaFile } from '../engines/mediaProbe';
import { ModelManager } from '../engines/modelManager';
import { processVideoFile, processVideoMerge } from '../engines/videoEngine';

export function createJobExecutor(options: {
  store: SettingsStore;
  modelManager: ModelManager;
}): JobExecutor {
  const { store, modelManager } = options;

  return async ({ job, signal, settings, capabilities, onProgress }) => {
    const probe = await probeMediaFile(job.inputPath, {
      ffprobePath: capabilities.ffmpeg.ffprobePath,
      ffmpegPath: capabilities.ffmpeg.path,
      previewCacheDir: store.getPreviewCacheDir(),
      generateThumbnail: false,
    });

    if (probe.status === 'corrupt' || probe.status === 'encrypted' || probe.status === 'incomplete') {
      throw new Error(probe.statusReason ?? `Cannot process ${probe.fileName} (${probe.status}).`);
    }

    const op = job.operation;

    if (op.kind === 'image_process') {
      if (op.ai?.enabled) {
        // Run AI task first into temp PNG, then run format/metadata/post-processing if needed
        const tempAiOut = createTempPath(settings.tempDir, '.png');
        try {
          const aiRes = await runAiImageTask({
            inputPath: job.inputPath,
            outputPath: tempAiOut,
            task: op.ai.task,
            scaleFactor: op.ai.scaleFactor,
            modelId: op.ai.modelId,
            useNonAiFallback: op.ai.useNonAiFallback,
            modelManager,
            capabilities,
            signal,
            onProgress: (pct, step) => onProgress({ mode: 'determinate', pct: Math.round(pct * 0.7), step }),
          });
          const postSpec: ImageOperationSpec = {
            ...op,
            ai: undefined,
            resize: { ...op.resize, enabled: false },
          };
          const finalRes = await processImageFile({
            inputPath: tempAiOut,
            outputPath: job.outputPath,
            spec: postSpec,
            signal,
            onProgress: (pct, step) =>
              onProgress({ mode: 'determinate', pct: 70 + Math.round(pct * 0.3), step }),
          });
          return {
            outputPath: finalRes.outputPath,
            outputSizeBytes: finalRes.outputSizeBytes,
            warnings: Array.from(new Set([...aiRes.warnings, ...finalRes.warnings])),
          };
        } finally {
          safeUnlink(tempAiOut);
        }
      }

      return processImageFile({
        inputPath: job.inputPath,
        outputPath: job.outputPath,
        spec: op,
        signal,
        onProgress: (pct, step) => onProgress({ mode: 'determinate', pct, step }),
      });
    }

    if (op.kind === 'image_collage') {
      return processImageCollage({
        inputPaths: job.inputPaths ?? [job.inputPath],
        outputPath: job.outputPath,
        spec: op,
        signal,
        onProgress: (pct, step) => onProgress({ mode: 'determinate', pct, step }),
      });
    }

    if (op.kind === 'video_process') {
      if (op.ai?.enabled) {
        return runAiVideoUpscale({
          inputPath: job.inputPath,
          outputPath: job.outputPath,
          probe,
          scaleFactor: op.ai.scaleFactor ?? 2,
          previewDurationSec: op.ai.previewDurationSec,
          modelId: op.ai.modelId,
          modelManager,
          settings,
          capabilities,
          signal,
          onProgress: (pct, step) => onProgress({ mode: 'determinate', pct, step }),
        });
      }

      return processVideoFile({
        inputPath: job.inputPath,
        outputPath: job.outputPath,
        probe,
        spec: op,
        settings,
        capabilities,
        signal,
        onProgress: (pct, step, etaSec) =>
          onProgress({
            mode: probe.durationSec ? 'determinate' : 'indeterminate',
            pct,
            step,
            etaSec,
          }),
      });
    }

    if (op.kind === 'video_merge') {
      return processVideoMerge({
        inputPaths: job.inputPaths ?? [job.inputPath],
        outputPath: job.outputPath,
        spec: op,
        settings,
        capabilities,
        signal,
        onProgress: (pct, step) => onProgress({ mode: 'determinate', pct, step }),
      });
    }

    if (op.kind === 'gif_process') {
      return processGifOperation({
        inputPath: job.inputPath,
        inputPaths: job.inputPaths,
        outputPath: job.outputPath,
        probe,
        spec: op,
        settings,
        capabilities,
        signal,
        onProgress: (pct, step) =>
          onProgress({
            mode: probe.durationSec || op.action === 'images_to_gif' ? 'determinate' : 'indeterminate',
            pct,
            step,
          }),
      });
    }

    if (op.kind === 'workflow_run') {
      const wf = store.getAllWorkflows().find((w) => w.id === op.workflowId);
      if (!wf) throw new Error(`Workflow "${op.workflowId}" not found.`);
      return executeWorkflowOnFile({
        workflow: wf,
        inputPath: job.inputPath,
        outputPath: job.outputPath,
        probe,
        settings,
        capabilities,
        signal,
        onProgress,
      });
    }

    throw new Error(`Unsupported operation kind.`);
  };
}

async function executeWorkflowOnFile(options: {
  workflow: WorkflowDefinition;
  inputPath: string;
  outputPath: string;
  probe: import('../../shared/types').MediaProbe;
  settings: import('../../shared/types').AppSettings;
  capabilities: import('../../shared/types').CapabilityReport;
  signal: AbortSignal;
  onProgress: (u: { mode: 'determinate' | 'indeterminate'; pct: number; step: string }) => void;
}): Promise<{ outputPath: string; outputSizeBytes: number; warnings: string[] }> {
  const { workflow, inputPath, outputPath, probe, settings, capabilities, signal, onProgress } = options;
  const validation = validateWorkflow(workflow);
  if (!validation.valid) {
    throw new Error(`Workflow validation failed: ${validation.errors.join(' ')}`);
  }

  const enabled = workflow.steps.filter((s) => s.enabled);
  const warnings = [...validation.warnings];

  if (workflow.targetMedia === 'image') {
    const imgSpec = createDefaultImageOperation();
    for (const step of enabled) {
      if (step.kind === 'strip_metadata') {
        imgSpec.metadataMode = (step.params.mode as ImageOperationSpec['metadataMode']) ?? 'strip_gps';
      } else if (step.kind === 'image_resize') {
        imgSpec.resize = {
          enabled: true,
          mode: (step.params.mode as ImageOperationSpec['resize']['mode']) ?? 'longest',
          edgePx: Number(step.params.edgePx ?? 1920),
          width: step.params.width ? Number(step.params.width) : undefined,
          height: step.params.height ? Number(step.params.height) : undefined,
          keepAspect: true,
          fit: 'inside',
          preventUpscale: step.params.preventUpscale !== false,
        };
      } else if (step.kind === 'image_color') {
        imgSpec.color = {
          ...imgSpec.color,
          contrast: Number(step.params.contrast ?? 0),
          saturation: Number(step.params.saturation ?? 0),
          sharpen: Number(step.params.sharpen ?? 0),
        };
      } else if (step.kind === 'image_watermark') {
        imgSpec.watermark = {
          ...imgSpec.watermark,
          enabled: true,
          mode: 'text',
          text: String(step.params.text ?? 'Morphe'),
          opacity: Number(step.params.opacity ?? 0.4),
          position: (step.params.position as ImageOperationSpec['watermark']['position']) ?? 'bottom-right',
        };
      } else if (step.kind === 'image_convert_compress') {
        imgSpec.format = (step.params.format as ImageOperationSpec['format']) ?? 'webp';
        imgSpec.quality = Number(step.params.quality ?? 82);
      }
    }
    const res = await processImageFile({
      inputPath,
      outputPath,
      spec: imgSpec,
      signal,
      onProgress: (pct, step) => onProgress({ mode: 'determinate', pct, step }),
    });
    return {
      ...res,
      warnings: Array.from(new Set([...warnings, ...res.warnings])),
    };
  }

  // Video workflow (may terminate with GIF step)
  const lastStep = enabled[enabled.length - 1];
  const endsWithGif = lastStep?.kind === 'video_to_gif';
  const vidSpec: VideoOperationSpec = createDefaultVideoOperation();

  for (const step of enabled) {
    if (step.kind === 'video_trim') {
      vidSpec.trim = {
        enabled: true,
        startSec: Number(step.params.startSec ?? 0),
        endSec: step.params.endSec ? Number(step.params.endSec) : undefined,
        mode: 'reencode_accurate',
      };
    } else if (step.kind === 'video_scale') {
      vidSpec.scale = {
        enabled: true,
        width: Number(step.params.width ?? 1920),
        height: Number(step.params.height ?? 1080),
        mode: 'fit',
      };
    } else if (step.kind === 'video_transcode') {
      vidSpec.container = (step.params.container as VideoOperationSpec['container']) ?? 'mp4';
      vidSpec.videoCodec = (step.params.videoCodec as VideoOperationSpec['videoCodec']) ?? 'h264';
      vidSpec.crf = Number(step.params.crf ?? 22);
    } else if (step.kind === 'video_audio_normalize') {
      vidSpec.audio = { ...vidSpec.audio, action: 'encode', loudnorm: true };
    }
  }

  if (endsWithGif) {
    const gifSpec = createDefaultGifOperation({
      width: Number(lastStep.params.width ?? 640),
      fps: Number(lastStep.params.fps ?? 15),
      maxColors: Number(lastStep.params.maxColors ?? 192),
    });
    const res = await processGifOperation({
      inputPath,
      outputPath,
      probe,
      spec: gifSpec,
      settings,
      capabilities,
      signal,
      onProgress: (pct, step) => onProgress({ mode: 'determinate', pct, step }),
    });
    return {
      ...res,
      warnings: Array.from(new Set([...warnings, ...res.warnings])),
    };
  }

  const res = await processVideoFile({
    inputPath,
    outputPath,
    probe,
    spec: vidSpec,
    settings,
    capabilities,
    signal,
    onProgress: (pct, step) => onProgress({ mode: 'determinate', pct, step }),
  });
  return {
    ...res,
    warnings: Array.from(new Set([...warnings, ...res.warnings])),
  };
}

export function copyFileToSafeTempPreview(filePath: string, cacheDir: string): string {
  const ext = path.extname(filePath);
  const dest = createTempPath(cacheDir, ext);
  fs.copyFileSync(filePath, dest);
  return dest;
}
