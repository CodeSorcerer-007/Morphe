import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, Copy, FolderOpen, Save, ShieldAlert } from 'lucide-react';
import { formatBytes, formatDuration } from '@shared/formats';
import { FileDropZone } from '../components/FileDropZone';
import { StatusPill } from '../components/StatusPill';
import { useAppStore } from '../store/appStore';

export function InspectorPage() {
  const { mediaItems, selectedMediaId, selectMedia, showToast } = useAppStore();
  const primary = useMemo(
    () => mediaItems.find((m) => m.id === selectedMediaId) ?? mediaItems[0] ?? null,
    [mediaItems, selectedMediaId]
  );
  const [compareId, setCompareId] = useState<string>('');
  const secondary = useMemo(
    () => mediaItems.find((m) => m.id === compareId) ?? null,
    [mediaItems, compareId]
  );

  const [histStats, setHistStats] = useState<{
    paletteHex: string[];
    histogram: { r: number[]; g: number[]; b: number[]; luma: number[] };
  } | null>(null);

  useEffect(() => {
    if (!primary || (primary.kind !== 'image' && primary.kind !== 'gif') || primary.status === 'corrupt') {
      setHistStats(null);
      return;
    }
    void window.morphe.getImageStats(primary.filePath).then(setHistStats).catch(() => setHistStats(null));
  }, [primary?.id, primary?.filePath, primary?.kind, primary?.status]);

  const buildReportText = () => {
    if (!primary) return '';
    return JSON.stringify(
      {
        file: primary.fileName,
        path: primary.filePath,
        kind: primary.kind,
        status: primary.status,
        format: primary.format,
        container: primary.container,
        dimensions: primary.width && primary.height ? `${primary.width}x${primary.height}` : undefined,
        aspectRatio: primary.aspectRatio,
        durationSec: primary.durationSec,
        frameRate: primary.frameRate,
        isVfr: primary.isVfr,
        bitrateBps: primary.bitrateBps,
        videoCodec: primary.videoCodec,
        audioCodec: primary.audioCodec,
        bitDepth: primary.bitDepth,
        colorSpace: primary.colorSpace,
        hdrInfo: primary.hdrInfo,
        rotationDeg: primary.rotationDeg,
        hasAlpha: primary.hasAlpha,
        streams: primary.streams,
        chapters: primary.chapters,
        metadata: primary.metadata,
        warnings: primary.warnings,
        errors: primary.errors,
      },
      null,
      2
    );
  };

  return (
    <div className="p-4 h-full flex flex-col gap-4 max-w-[1400px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FileDropZone compact />
        {mediaItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={primary?.id ?? ''}
              onChange={(e) => selectMedia(e.target.value)}
              className="px-2.5 py-1.5 rounded-md bg-surface-2 border border-border max-w-[240px]"
              aria-label="Inspect primary file"
            >
              {mediaItems.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fileName}
                </option>
              ))}
            </select>
            <span className="text-fg-muted">Compare with:</span>
            <select
              value={compareId}
              onChange={(e) => setCompareId(e.target.value)}
              className="px-2.5 py-1.5 rounded-md bg-surface-2 border border-border max-w-[220px]"
              aria-label="Compare with second file"
            >
              <option value="">None</option>
              {mediaItems
                .filter((m) => m.id !== primary?.id)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fileName}
                  </option>
                ))}
            </select>
          </div>
        )}
      </div>

      {!primary ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="max-w-md w-full">
            <FileDropZone />
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto space-y-4">
          {/* Header summary */}
          <div className="rounded-xl bg-surface-2 border border-border p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold truncate">{primary.fileName}</h2>
                <StatusPill status={primary.status} />
                {primary.metadata.hasGps && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[11px] font-medium">
                    <ShieldAlert className="w-3 h-3" />
                    Contains GPS Location
                  </span>
                )}
              </div>
              <div className="text-xs text-fg-muted font-mono truncate">{primary.filePath}</div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => void window.morphe.showInExplorer(primary.filePath)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-surface-3 border border-border cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Show in Explorer
              </button>
              <button
                type="button"
                onClick={async () => {
                  await window.morphe.copyText(buildReportText());
                  showToast('success', 'Technical JSON report copied.');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-surface-3 border border-border cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy Report
              </button>
              <button
                type="button"
                onClick={async () => {
                  const p = await window.morphe.saveFileDialog(`${primary.fileName}_report.json`, [
                    { name: 'JSON', extensions: ['json'] },
                  ]);
                  if (p) showToast('info', 'Use Copy Report to save or paste JSON details.');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-accent text-accent-fg cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Export Report
              </button>
            </div>
          </div>

          {/* Errors / Warnings */}
          {(primary.errors.length > 0 || primary.warnings.length > 0) && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-1 text-xs">
              {primary.errors.map((e, i) => (
                <div key={i} className="text-rose-500 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{e}</span>
                </div>
              ))}
              {primary.warnings.map((w, i) => (
                <div key={i} className="text-amber-500 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {/* Properties Grid (with optional side-by-side comparison) */}
          <div className="rounded-xl bg-surface-2 border border-border overflow-hidden text-xs">
            <div className="px-4 py-2.5 bg-surface-1 border-b border-border font-semibold">
              Technical Properties {secondary ? `— Comparing with ${secondary.fileName}` : ''}
            </div>
            <div className="divide-y divide-border tabular-nums">
              {(
                [
                  ['Format / Container', `${primary.format.toUpperCase()} ${primary.container ?? ''}`, secondary ? `${secondary.format.toUpperCase()} ${secondary.container ?? ''}` : null],
                  ['File Size', formatBytes(primary.sizeBytes), secondary ? formatBytes(secondary.sizeBytes) : null],
                  ['Dimensions', primary.width && primary.height ? `${primary.width} × ${primary.height} px` : '—', secondary?.width && secondary?.height ? `${secondary.width} × ${secondary.height} px` : null],
                  ['Aspect Ratio / DAR', primary.displayAspectRatio ?? primary.aspectRatio ?? '—', secondary ? secondary.displayAspectRatio ?? secondary.aspectRatio ?? '—' : null],
                  ['Duration', formatDuration(primary.durationSec), secondary ? formatDuration(secondary.durationSec) : null],
                  ['Video Codec / Bit Depth', `${primary.videoCodec ?? '—'} (${primary.bitDepth ?? 8}-bit)`, secondary ? `${secondary.videoCodec ?? '—'} (${secondary.bitDepth ?? 8}-bit)` : null],
                  ['Frame Rate / VFR', primary.frameRate ? `${primary.frameRate} fps ${primary.isVfr ? '(VFR)' : '(CFR)'}` : '—', secondary?.frameRate ? `${secondary.frameRate} fps` : null],
                  ['Audio Codec', primary.audioCodec ?? '—', secondary ? secondary.audioCodec ?? '—' : null],
                  ['Color Space / HDR', `${primary.colorSpace ?? '—'} ${primary.hdrInfo ?? ''}`, secondary ? `${secondary.colorSpace ?? '—'} ${secondary.hdrInfo ?? ''}` : null],
                  ['Alpha / Rotation', `Alpha: ${primary.hasAlpha ? 'Yes' : 'No'} • Rot: ${primary.rotationDeg ?? 0}°`, secondary ? `Alpha: ${secondary.hasAlpha ? 'Yes' : 'No'} • Rot: ${secondary.rotationDeg ?? 0}°` : null],
                  ['ICC Profile / DPI', `${primary.metadata.iccProfileName ?? 'None'} • ${primary.metadata.dpiX ?? '—'} DPI`, secondary ? `${secondary.metadata.iccProfileName ?? 'None'}` : null],
                ] as Array<[string, string, string | null]>
              ).map(([label, v1, v2]) => (
                <div key={label} className={`grid ${secondary ? 'grid-cols-3' : 'grid-cols-2'} px-4 py-2 gap-3`}>
                  <span className="text-fg-muted">{label}</span>
                  <span className="text-fg font-medium">{v1}</span>
                  {secondary && <span className="text-fg">{v2}</span>}
                </div>
              ))}
            </div>
          </div>

          {/* Histogram for Images */}
          {histStats && (
            <div className="rounded-xl bg-surface-2 border border-border p-4 space-y-2">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-accent" />
                Luminance Histogram (32 bins)
              </div>
              <div className="h-24 flex items-end gap-0.5 bg-surface-3 p-2 rounded border border-border">
                {(() => {
                  const maxVal = Math.max(1, ...histStats.histogram.luma);
                  return histStats.histogram.luma.map((cnt, idx) => (
                    <div
                      key={idx}
                      className="flex-1 bg-accent/80 rounded-t-xs"
                      style={{ height: `${Math.max(2, Math.round((cnt / maxVal) * 100))}%` }}
                      title={`Bin ${idx}: ${cnt} pixels`}
                    />
                  ));
                })()}
              </div>
            </div>
          )}

          {/* Streams & Metadata */}
          {primary.streams.length > 0 && (
            <div className="rounded-xl bg-surface-2 border border-border p-4 space-y-2 text-xs">
              <div className="font-semibold">Container Streams ({primary.streams.length})</div>
              <div className="space-y-1.5">
                {primary.streams.map((s) => (
                  <div key={s.index} className="bg-surface-3 p-2.5 rounded border border-border flex justify-between tabular-nums">
                    <span>
                      Stream #{s.index} ({s.type.toUpperCase()}): <strong>{s.codecLongName ?? s.codec}</strong>
                    </span>
                    <span className="text-fg-muted">
                      {s.width ? `${s.width}×${s.height} ${s.pixFmt ?? ''}` : s.channels ? `${s.channels}ch @ ${s.sampleRate}Hz` : s.language ?? ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {Object.keys(primary.metadata.tags).length > 0 && (
            <div className="rounded-xl bg-surface-2 border border-border p-4 space-y-2 text-xs">
              <div className="font-semibold">Embedded EXIF / Container Tags</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto">
                {Object.entries(primary.metadata.tags).map(([k, v]) => (
                  <div key={k} className="bg-surface-3 px-2.5 py-1.5 rounded border border-border flex justify-between gap-2">
                    <span className="text-fg-muted font-mono">{k}</span>
                    <span className="text-fg truncate max-w-[220px]">{String(v)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
