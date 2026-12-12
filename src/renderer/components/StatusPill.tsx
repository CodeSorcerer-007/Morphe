import React from 'react';
import type { JobStatus, MediaHealthStatus } from '@shared/types';

export function StatusPill({ status, label }: { status: JobStatus | MediaHealthStatus | 'info' | 'ok'; label?: string }) {
  const styles: Record<string, string> = {
    ready: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
    completed: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
    ok: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
    running: 'bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/25',
    queued: 'bg-slate-500/12 text-slate-600 dark:text-slate-300 border-slate-500/25',
    paused: 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25',
    warning: 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25',
    completed_with_warnings: 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25',
    skipped: 'bg-slate-500/12 text-slate-500 dark:text-slate-400 border-slate-500/25',
    cancelled: 'bg-slate-500/12 text-slate-500 dark:text-slate-400 border-slate-500/25',
    unsupported: 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25',
    corrupt: 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25',
    encrypted: 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25',
    incomplete: 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25',
    failed: 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25',
    info: 'bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/25',
  };

  const text = label ?? status.replaceAll('_', ' ');
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium capitalize tracking-tight ${
        styles[status] ?? styles.info
      }`}
    >
      {text}
    </span>
  );
}
