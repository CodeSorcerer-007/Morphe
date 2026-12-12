import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FolderOpen,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatBytes, formatDuration } from '@shared/formats';
import { StatusPill } from '../components/StatusPill';
import { useAppStore } from '../store/appStore';

export function JobQueuePage() {
  const { jobs, queuePaused, showToast } = useAppStore();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const summary = useMemo(() => {
    let succeeded = 0;
    let warnings = 0;
    let failed = 0;
    let cancelled = 0;
    let skipped = 0;
    let totalIn = 0;
    let totalOut = 0;
    for (const j of jobs) {
      if (j.status === 'completed') {
        succeeded++;
        totalIn += j.inputSizeBytes;
        totalOut += j.outputSizeBytes ?? 0;
      } else if (j.status === 'completed_with_warnings') {
        warnings++;
        totalIn += j.inputSizeBytes;
        totalOut += j.outputSizeBytes ?? 0;
      } else if (j.status === 'failed') failed++;
      else if (j.status === 'cancelled') cancelled++;
      else if (j.status === 'skipped') skipped++;
    }
    return { succeeded, warnings, failed, cancelled, skipped, savedBytes: totalIn - totalOut };
  }, [jobs]);

  const togglePause = async () => {
    if (queuePaused) {
      await window.morphe.resumeQueue();
      useAppStore.setState({ queuePaused: false });
    } else {
      await window.morphe.pauseQueue();
      useAppStore.setState({ queuePaused: true });
    }
  };

  return (
    <div className="p-4 h-full flex flex-col gap-4 max-w-[1400px] mx-auto">
      {/* Top Queue Controls & Summary */}
      <div className="rounded-xl bg-surface-2 border border-border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4 tabular-nums">
          <span>
            Succeeded: <strong className="text-emerald-500">{summary.succeeded}</strong>
          </span>
          <span>
            Warnings: <strong className="text-amber-500">{summary.warnings}</strong>
          </span>
          <span>
            Failed: <strong className="text-rose-500">{summary.failed}</strong>
          </span>
          <span>
            Skipped: <strong className="text-fg">{summary.skipped}</strong>
          </span>
          <span>
            Cancelled: <strong className="text-fg">{summary.cancelled}</strong>
          </span>
          <span>
            Space Delta:{' '}
            <strong className={summary.savedBytes >= 0 ? 'text-emerald-500' : 'text-fg'}>
              {summary.savedBytes >= 0 ? `-${formatBytes(summary.savedBytes)}` : `+${formatBytes(Math.abs(summary.savedBytes))}`}
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void togglePause()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-surface-3 border border-border hover:bg-surface-1 cursor-pointer"
          >
            {queuePaused ? <Play className="w-3.5 h-3.5 text-emerald-500" /> : <Pause className="w-3.5 h-3.5 text-amber-500" />}
            {queuePaused ? 'Resume Queue' : 'Pause Queue'}
          </button>
          <button
            type="button"
            onClick={async () => {
              const p = await window.morphe.exportBatchReport('csv');
              if (p) showToast('success', `Exported CSV report to ${p}`);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-surface-3 border border-border hover:bg-surface-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void window.morphe.clearFinishedJobs()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-surface-3 border border-border hover:text-rose-500 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Finished
          </button>
        </div>
      </div>

      {/* Job Rows */}
      <div className="flex-1 overflow-y-auto rounded-xl bg-surface-2 border border-border divide-y divide-border">
        {jobs.length === 0 ? (
          <div className="p-10 text-center text-xs text-fg-muted">
            Job queue is empty. Run an image, video, GIF, or batch workflow task to monitor live progress here.
          </div>
        ) : (
          jobs.map((job) => {
            const expanded = expandedId === job.id;
            const isFinished =
              job.status === 'completed' || job.status === 'completed_with_warnings';
            const isRunning = job.status === 'running';
            return (
              <div key={job.id} className="p-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : job.id)}
                      className="p-0.5 text-fg-muted hover:text-fg cursor-pointer"
                      aria-label="Toggle details"
                    >
                      {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </button>
                    <div className="min-w-0">
                      <div className="font-medium text-fg truncate">{job.title}</div>
                      <div className="text-[11px] text-fg-muted truncate">
                        {job.currentStep} • {formatDuration(job.elapsedMs / 1000)}
                        {job.outputSizeBytes !== undefined && (
                          <> • {formatBytes(job.inputSizeBytes)} → {formatBytes(job.outputSizeBytes)}</>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <StatusPill status={job.status} />

                    {(isRunning || job.status === 'queued' || job.status === 'paused') && (
                      <button
                        type="button"
                        onClick={() => void window.morphe.cancelJob(job.id)}
                        className="p-1 rounded bg-surface-3 border border-border text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        title="Cancel job"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {(job.status === 'failed' || job.status === 'cancelled') && (
                      <button
                        type="button"
                        onClick={() => void window.morphe.retryJob(job.id)}
                        className="p-1 rounded bg-surface-3 border border-border hover:bg-surface-1 cursor-pointer"
                        title="Retry job"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {isFinished && (
                      <>
                        <button
                          type="button"
                          onClick={() => void window.morphe.openPathInOs(job.outputPath)}
                          className="p-1 rounded bg-surface-3 border border-border hover:bg-surface-1 cursor-pointer"
                          title="Open output file"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.morphe.showInExplorer(job.outputPath)}
                          className="p-1 rounded bg-surface-3 border border-border hover:bg-surface-1 cursor-pointer"
                          title="Open output folder"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}

                    {!isRunning && (
                      <button
                        type="button"
                        onClick={() => void window.morphe.removeJob(job.id)}
                        className="p-1 rounded text-fg-muted hover:text-rose-500 cursor-pointer"
                        title="Remove from list"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress bar */}
                {isRunning && (
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-1.5 rounded-full bg-surface-3 overflow-hidden">
                      {job.progressMode === 'determinate' ? (
                        <div
                          className="h-full bg-accent transition-all duration-150"
                          style={{ width: `${job.progressPct}%` }}
                        />
                      ) : (
                        <div className="h-full w-1/3 bg-accent animate-pulse rounded-full" />
                      )}
                    </div>
                    <span className="text-[11px] font-mono tabular-nums w-12 text-right">
                      {job.progressMode === 'determinate' ? `${job.progressPct}%` : '...'}
                    </span>
                  </div>
                )}

                {job.errorSummary && (
                  <div className="text-[11px] text-rose-500 bg-rose-500/10 border border-rose-500/25 rounded px-2.5 py-1.5">
                    {job.errorSummary}
                  </div>
                )}

                {expanded && (
                  <div className="rounded bg-surface-3 border border-border p-2.5 space-y-1.5 text-[11px]">
                    <div>
                      <span className="text-fg-muted">Job ID:</span> <span className="font-mono">{job.id}</span>
                    </div>
                    <div>
                      <span className="text-fg-muted">Input:</span> <span className="font-mono break-all">{job.inputPath}</span>
                    </div>
                    <div>
                      <span className="text-fg-muted">Output:</span> <span className="font-mono break-all">{job.outputPath}</span>
                    </div>
                    {job.warnings.length > 0 && (
                      <div className="text-amber-500">Warnings: {job.warnings.join(' | ')}</div>
                    )}
                    {job.errorDetails && (
                      <pre className="p-2 rounded bg-black/40 text-slate-300 overflow-x-auto max-h-40 text-[10px]">
                        {job.errorDetails}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
