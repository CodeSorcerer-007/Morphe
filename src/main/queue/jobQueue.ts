import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AppSettings,
  CapabilityReport,
  JobOperationSpec,
  JobRecord,
  MediaProbe,
  WorkflowDefinition,
} from '../../shared/types';
import { formatDuration } from '../../shared/formats';
import { renderNamingTemplate, resolveCollisionPath } from '../../shared/naming';
import { ensureDirectory, getFreeDiskSpaceBytes, safeUnlink } from '../security/paths';
import { AppLogger } from '../storage/logger';
import { SettingsStore } from '../storage/settingsStore';

export type JobExecutor = (ctx: {
  job: JobRecord;
  signal: AbortSignal;
  settings: AppSettings;
  capabilities: CapabilityReport;
  onProgress: (update: {
    mode: 'determinate' | 'indeterminate';
    pct: number;
    step: string;
    etaSec?: number;
  }) => void;
}) => Promise<{
  outputPath: string;
  outputSizeBytes: number;
  warnings: string[];
}>;

export interface EnqueueJobInput {
  batchId?: string;
  title: string;
  inputPath: string;
  inputPaths?: string[];
  outputDir: string;
  outputFileNameOverride?: string;
  targetExt: string;
  namingTemplate?: string;
  seqIndex?: number;
  width?: number;
  height?: number;
  codec?: string;
  presetName?: string;
  preserveSubpath?: string;
  overwrite?: boolean;
  conflictPolicy?: 'rename' | 'skip' | 'overwrite';
  inputSizeBytes: number;
  operation: JobOperationSpec;
}

export class JobQueueManager {
  private jobs: JobRecord[] = [];
  private activeControllers = new Map<string, AbortController>();
  private queuePaused = false;
  private isPumping = false;
  private readonly store: SettingsStore;
  private readonly logger: AppLogger;
  private readonly getCapabilities: () => Promise<CapabilityReport>;
  private readonly executor: JobExecutor;
  private readonly onJobsChanged: (jobs: JobRecord[]) => void;

  constructor(options: {
    store: SettingsStore;
    logger: AppLogger;
    getCapabilities: () => Promise<CapabilityReport>;
    executor: JobExecutor;
    onJobsChanged: (jobs: JobRecord[]) => void;
  }) {
    this.store = options.store;
    this.logger = options.logger;
    this.getCapabilities = options.getCapabilities;
    this.executor = options.executor;
    this.onJobsChanged = options.onJobsChanged;

    // Recover persisted job history; mark interrupted running jobs as failed cleanly
    const saved = this.store.getJobs();
    this.jobs = saved.map((job) =>
      job.status === 'running' || job.status === 'queued'
        ? {
            ...job,
            status: 'failed',
            currentStep: 'Interrupted',
            errorSummary: 'Application exited before job completed.',
            finishedAt: job.finishedAt ?? new Date().toISOString(),
          }
        : job
    );
    if (this.jobs.length > 0) {
      this.store.saveJobs(this.jobs);
    }
  }

  getJobs(): JobRecord[] {
    return this.jobs;
  }

  isPaused(): boolean {
    return this.queuePaused;
  }

  private getEffectiveConcurrency(settings: AppSettings): number {
    if (settings.performanceProfile === 'quiet') return 1;
    if (settings.performanceProfile === 'balanced') {
      return Math.max(1, Math.min(settings.maxConcurrency, 3));
    }
    return Math.max(1, Math.min(settings.maxConcurrency, 8));
  }

  private emitAndPersist(): void {
    this.store.saveJobs(this.jobs);
    this.onJobsChanged([...this.jobs]);
  }

  enqueue(input: EnqueueJobInput): JobRecord {
    const settings = this.store.getSettings();
    const explicitOverwrite = Boolean(input.overwrite);
    const conflictPolicy = input.conflictPolicy ?? settings.conflictPolicy;
    const outputDir = ensureDirectory(input.outputDir);

    const candidatePath = input.outputFileNameOverride
      ? path.join(outputDir, input.outputFileNameOverride)
      : renderNamingTemplate(input.namingTemplate ?? settings.namingTemplate, {
          inputPath: input.inputPath,
          outputDir,
          targetExt: input.targetExt,
          seqIndex: input.seqIndex,
          width: input.width,
          height: input.height,
          codec: input.codec,
          presetName: input.presetName,
          preserveSubpath: input.preserveSubpath,
        });

    const collision = resolveCollisionPath(
      candidatePath,
      input.inputPath,
      (p) =>
        fs.existsSync(p) ||
        this.jobs.some(
          (j) =>
            (j.status === 'queued' || j.status === 'running') &&
            path.resolve(j.outputPath).toLowerCase() === path.resolve(p).toLowerCase()
        ),
      conflictPolicy,
      explicitOverwrite
    );

    const now = new Date().toISOString();
    const job: JobRecord = {
      id: `job_${crypto.randomUUID().slice(0, 12)}`,
      batchId: input.batchId,
      title: input.title,
      inputPath: input.inputPath,
      inputPaths: input.inputPaths,
      outputPath: collision.resolvedPath,
      outputDir: path.dirname(collision.resolvedPath),
      overwrite: explicitOverwrite,
      conflictPolicy,
      status: collision.action === 'skip' ? 'skipped' : 'queued',
      progressMode: 'determinate',
      progressPct: collision.action === 'skip' ? 100 : 0,
      currentStep: collision.action === 'skip' ? collision.reason ?? 'Skipped' : 'Queued',
      elapsedMs: 0,
      inputSizeBytes: input.inputSizeBytes,
      warnings: collision.reason ? [collision.reason] : [],
      createdAt: now,
      finishedAt: collision.action === 'skip' ? now : undefined,
      operation: input.operation,
    };

    this.jobs.unshift(job);
    this.logger.info('queue', `Enqueued job: ${job.title}`, job.id);
    this.emitAndPersist();
    void this.pump();
    return job;
  }

  enqueueBatch(inputs: EnqueueJobInput[]): JobRecord[] {
    const created: JobRecord[] = [];
    for (const item of inputs) {
      created.push(this.enqueue(item));
    }
    return created;
  }

  pauseQueue(): void {
    this.queuePaused = true;
    for (const job of this.jobs) {
      if (job.status === 'queued') {
        job.status = 'paused';
        job.currentStep = 'Paused';
      }
    }
    this.logger.info('queue', 'Job queue paused');
    this.emitAndPersist();
  }

  resumeQueue(): void {
    this.queuePaused = false;
    for (const job of this.jobs) {
      if (job.status === 'paused') {
        job.status = 'queued';
        job.currentStep = 'Queued';
      }
    }
    this.logger.info('queue', 'Job queue resumed');
    this.emitAndPersist();
    void this.pump();
  }

  cancelJob(jobId: string): boolean {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job) return false;

    if (job.status === 'queued' || job.status === 'paused') {
      job.status = 'cancelled';
      job.currentStep = 'Cancelled';
      job.finishedAt = new Date().toISOString();
      this.logger.info('queue', 'Cancelled queued job', jobId);
      this.emitAndPersist();
      return true;
    }

    const controller = this.activeControllers.get(jobId);
    if (controller) {
      controller.abort();
      job.currentStep = 'Cancelling...';
      this.emitAndPersist();
      return true;
    }
    return false;
  }

  retryJob(jobId: string): JobRecord | null {
    const existing = this.jobs.find((j) => j.id === jobId);
    if (!existing) return null;
    if (existing.status === 'running' || existing.status === 'queued') return existing;

    // Never overwrite valid existing output on retry; compute fresh non-colliding path if needed
    const parsed = path.parse(existing.outputPath);
    const settings = this.store.getSettings();
    const collision = resolveCollisionPath(
      existing.outputPath,
      existing.inputPath,
      (p) => fs.existsSync(p),
      existing.overwrite ? 'overwrite' : 'rename',
      existing.overwrite
    );

    const retried: JobRecord = {
      ...existing,
      id: `job_${crypto.randomUUID().slice(0, 12)}`,
      outputPath: collision.resolvedPath,
      status: 'queued',
      progressMode: 'determinate',
      progressPct: 0,
      currentStep: 'Queued (Retry)',
      elapsedMs: 0,
      etaSec: undefined,
      outputSizeBytes: undefined,
      warnings: [],
      errorSummary: undefined,
      errorDetails: undefined,
      createdAt: new Date().toISOString(),
      startedAt: undefined,
      finishedAt: undefined,
    };

    if (!parsed.ext && settings.namingTemplate) {
      retried.outputPath = existing.outputPath;
    }

    this.jobs.unshift(retried);
    this.logger.info('queue', `Retried job ${existing.id} as ${retried.id}`, retried.id);
    this.emitAndPersist();
    void this.pump();
    return retried;
  }

  removeJob(jobId: string): boolean {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job) return false;
    if (job.status === 'running') {
      this.cancelJob(jobId);
    }
    this.jobs = this.jobs.filter((j) => j.id !== jobId);
    this.emitAndPersist();
    return true;
  }

  clearFinished(): number {
    const before = this.jobs.length;
    this.jobs = this.jobs.filter((j) => j.status === 'running' || j.status === 'queued' || j.status === 'paused');
    this.emitAndPersist();
    return before - this.jobs.length;
  }

  exportBatchReportCsv(batchId?: string): string {
    const rows = batchId ? this.jobs.filter((j) => j.batchId === batchId) : this.jobs;
    const header = [
      'JobId',
      'Title',
      'Status',
      'InputPath',
      'OutputPath',
      'InputBytes',
      'OutputBytes',
      'ElapsedMs',
      'Warnings',
      'Error',
    ].join(',');
    const escapeCsv = (val: string) => `"${val.replaceAll('"', '""')}"`;
    const body = rows.map((j) =>
      [
        j.id,
        j.title,
        j.status,
        j.inputPath,
        j.outputPath,
        String(j.inputSizeBytes),
        String(j.outputSizeBytes ?? ''),
        String(j.elapsedMs),
        j.warnings.join('; '),
        j.errorSummary ?? '',
      ]
        .map(escapeCsv)
        .join(',')
    );
    return [header, ...body].join('\n');
  }

  private async pump(): Promise<void> {
    if (this.isPumping || this.queuePaused) return;
    this.isPumping = true;

    try {
      while (!this.queuePaused) {
        const settings = this.store.getSettings();
        const limit = this.getEffectiveConcurrency(settings);
        const runningCount = this.activeControllers.size;
        if (runningCount >= limit) break;

        // Avoid launching multiple heavy video/AI jobs simultaneously if system RAM is constrained
        const hasHeavyRunning = this.jobs.some(
          (j) =>
            j.status === 'running' &&
            (j.operation.kind === 'video_process' ||
              j.operation.kind === 'video_merge' ||
              (j.operation.kind === 'image_process' && j.operation.ai?.enabled))
        );

        const nextJob = [...this.jobs].reverse().find((j) => {
          if (j.status !== 'queued') return false;
          const isHeavy =
            j.operation.kind === 'video_process' ||
            j.operation.kind === 'video_merge' ||
            (j.operation.kind === 'image_process' && j.operation.ai?.enabled);
          if (isHeavy && hasHeavyRunning && settings.performanceProfile !== 'maximum') {
            return false;
          }
          return true;
        });

        if (!nextJob) break;
        void this.runJob(nextJob);
      }
    } finally {
      this.isPumping = false;
    }
  }

  private async runJob(job: JobRecord): Promise<void> {
    const controller = new AbortController();
    this.activeControllers.set(job.id, controller);

    const startMs = Date.now();
    job.status = 'running';
    job.startedAt = new Date().toISOString();
    job.currentStep = 'Validating inputs & disk space...';
    job.progressMode = 'determinate';
    job.progressPct = 1;
    this.emitAndPersist();

    let lastEmitMs = 0;

    try {
      const settings = this.store.getSettings();
      const capabilities = await this.getCapabilities();

      // Check disk space before running heavy jobs
      const freeOut = getFreeDiskSpaceBytes(job.outputDir);
      const minRequiredBytes = Math.max(4 * 1024 * 1024, Math.round(job.inputSizeBytes * 0.25));
      if (freeOut >= 0 && freeOut < minRequiredBytes) {
        throw new Error(
          `Insufficient disk space in "${job.outputDir}" (${Math.round(freeOut / (1024 * 1024))} MB free).`
        );
      }

      const result = await this.executor({
        job,
        signal: controller.signal,
        settings,
        capabilities,
        onProgress: (update) => {
          job.progressMode = update.mode;
          job.progressPct = Math.max(0, Math.min(100, Math.round(update.pct)));
          job.currentStep = update.step;
          job.elapsedMs = Date.now() - startMs;
          job.etaSec = update.etaSec;

          const now = Date.now();
          if (now - lastEmitMs >= 160 || job.progressPct === 100) {
            lastEmitMs = now;
            this.onJobsChanged([...this.jobs]);
          }
        },
      });

      // Verify output file actually exists and is non-empty
      if (!fs.existsSync(result.outputPath)) {
        throw new Error('Output verification failed: destination file does not exist.');
      }
      const stat = fs.statSync(result.outputPath);
      if (stat.size <= 0) {
        safeUnlink(result.outputPath);
        throw new Error('Output verification failed: generated output file is empty (0 bytes).');
      }

      job.outputPath = result.outputPath;
      job.outputSizeBytes = result.outputSizeBytes || stat.size;
      job.warnings = Array.from(new Set([...job.warnings, ...result.warnings]));
      job.status = job.warnings.length > 0 ? 'completed_with_warnings' : 'completed';
      job.progressMode = 'determinate';
      job.progressPct = 100;
      job.elapsedMs = Date.now() - startMs;
      job.etaSec = 0;
      job.currentStep = `Done in ${formatDuration(job.elapsedMs / 1000)}`;
      job.finishedAt = new Date().toISOString();

      this.store.addRecentOutputDir(path.dirname(result.outputPath));
      this.logger.info('queue', `Completed job: ${job.title}`, job.id);
    } catch (err) {
      job.elapsedMs = Date.now() - startMs;
      job.finishedAt = new Date().toISOString();
      const message = err instanceof Error ? err.message : String(err);
      const details = (err as Error & { details?: string })?.details;

      if (controller.signal.aborted || message === 'CANCELLED') {
        job.status = 'cancelled';
        job.currentStep = 'Cancelled';
        job.errorSummary = 'Cancelled by user';
        this.logger.warn('queue', `Cancelled job: ${job.title}`, job.id);
      } else {
        job.status = 'failed';
        job.currentStep = 'Failed';
        job.errorSummary = message;
        job.errorDetails = details;
        this.logger.error('queue', `Failed job: ${job.title} — ${message}`, job.id, details);
      }
    } finally {
      this.activeControllers.delete(job.id);
      this.emitAndPersist();
      void this.pump();
    }
  }
}

export function buildBatchWorkflowSummary(jobs: JobRecord[], batchId?: string): {
  total: number;
  succeeded: number;
  warnings: number;
  failed: number;
  cancelled: number;
  skipped: number;
  totalInputBytes: number;
  totalOutputBytes: number;
  savedBytes: number;
} {
  const subset = batchId ? jobs.filter((j) => j.batchId === batchId) : jobs;
  let succeeded = 0;
  let warnings = 0;
  let failed = 0;
  let cancelled = 0;
  let skipped = 0;
  let totalInputBytes = 0;
  let totalOutputBytes = 0;

  for (const job of subset) {
    if (job.status === 'completed') {
      succeeded++;
      totalInputBytes += job.inputSizeBytes;
      totalOutputBytes += job.outputSizeBytes ?? 0;
    } else if (job.status === 'completed_with_warnings') {
      warnings++;
      totalInputBytes += job.inputSizeBytes;
      totalOutputBytes += job.outputSizeBytes ?? 0;
    } else if (job.status === 'failed') {
      failed++;
    } else if (job.status === 'cancelled') {
      cancelled++;
    } else if (job.status === 'skipped') {
      skipped++;
    }
  }

  return {
    total: subset.length,
    succeeded,
    warnings,
    failed,
    cancelled,
    skipped,
    totalInputBytes,
    totalOutputBytes,
    savedBytes: totalInputBytes - totalOutputBytes,
  };
}

export function deriveWorkflowTargetExtension(
  probe: MediaProbe,
  workflow: WorkflowDefinition
): string {
  const enabled = workflow.steps.filter((s) => s.enabled);
  const last = enabled[enabled.length - 1];
  if (!last) return probe.ext || '.png';
  if (last.kind === 'video_to_gif') return '.gif';
  if (last.kind === 'image_convert_compress') {
    const fmt = String(last.params.format ?? 'webp');
    return fmt === 'jpeg' ? '.jpg' : `.${fmt}`;
  }
  if (last.kind === 'video_transcode') {
    return `.${String(last.params.container ?? 'mp4')}`;
  }
  return probe.ext || (workflow.targetMedia === 'image' ? '.png' : '.mp4');
}
