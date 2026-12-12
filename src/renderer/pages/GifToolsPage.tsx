import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Film, FolderOutput, Play } from 'lucide-react';
import { formatBytes, formatDuration } from '@shared/formats';
import { createDefaultGifOperation } from '@shared/presets';
import { validateGifOperation } from '@shared/validation';
import type { GifOperationSpec } from '@shared/types';
import { FileDropZone } from '../components/FileDropZone';
import { useAppStore } from '../store/appStore';

export function GifToolsPage() {
  const { mediaItems, selectedMediaId, selectMedia, settings, setRoute, showToast } = useAppStore();

  const eligibleItems = useMemo(
    () => mediaItems.filter((m) => m.kind === 'video' || m.kind === 'gif' || m.kind === 'image'),
    [mediaItems]
  );
  const selectedProbe = useMemo(
    () => eligibleItems.find((m) => m.id === selectedMediaId) ?? eligibleItems[0] ?? null,
    [eligibleItems, selectedMediaId]
  );

  const [spec, setSpec] = useState<GifOperationSpec>(() => createDefaultGifOperation());
  const [outputDir, setOutputDir] = useState(settings?.defaultImageOutputDir ?? '');

  useEffect(() => {
    if (settings?.defaultImageOutputDir && !outputDir) {
      setOutputDir(settings.defaultImageOutputDir);
    }
  }, [settings?.defaultImageOutputDir, outputDir]);

  const issues = useMemo(() => validateGifOperation(spec), [spec]);
  const hasErrors = issues.some((i) => i.level === 'error');

  const resolveExt = () => {
    if (spec.action === 'gif_to_video') return `.${spec.targetVideoFormat ?? 'mp4'}`;
    if (spec.action === 'extract_frames') return `.${spec.frameFormat ?? 'png'}`;
    if (spec.action === 'contact_sheet') return '.png';
    return '.gif';
  };

  const handleExport = async () => {
    if (!selectedProbe) return;
    const imageList = mediaItems.filter((m) => m.kind === 'image').map((m) => m.filePath);
    await window.morphe.enqueueJob({
      title: `GIF Studio: ${spec.action.replaceAll('_', ' ')} (${selectedProbe.fileName})`,
      inputPath: selectedProbe.filePath,
      inputPaths: spec.action === 'images_to_gif' ? imageList : undefined,
      outputDir: outputDir || settings?.defaultImageOutputDir || '',
      targetExt: resolveExt(),
      inputSizeBytes: selectedProbe.sizeBytes,
      operation: spec,
    });
    showToast('success', 'GIF / animation job queued.');
    setRoute('queue');
  };

  return (
    <div className="p-4 h-full flex flex-col gap-4 max-w-[1400px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FileDropZone compact />
        {eligibleItems.length > 0 && (
          <select
            value={selectedProbe?.id ?? ''}
            onChange={(e) => selectMedia(e.target.value)}
            className="px-2.5 py-1.5 rounded-md bg-surface-2 border border-border text-xs max-w-[260px]"
            aria-label="Select media for GIF studio"
          >
            {eligibleItems.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fileName} ({m.kind.toUpperCase()})
              </option>
            ))}
          </select>
        )}
      </div>

      {!selectedProbe ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="max-w-md w-full">
            <FileDropZone />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0">
          {/* Preview Panel */}
          <div className="lg:col-span-7 rounded-xl bg-surface-2 border border-border flex flex-col overflow-hidden">
            <div className="flex-1 checkerboard-bg flex items-center justify-center p-4 min-h-[300px]">
              {selectedProbe.kind === 'video' ? (
                <video
                  src={`morphe-media://local?path=${encodeURIComponent(selectedProbe.filePath)}`}
                  controls
                  loop
                  className="max-h-[360px] rounded border border-white/10"
                />
              ) : (
                <img
                  src={`morphe-media://local?path=${encodeURIComponent(selectedProbe.filePath)}`}
                  alt={selectedProbe.fileName}
                  className="max-h-[360px] object-contain rounded"
                />
              )}
            </div>
            <div className="px-3 py-2 bg-surface-1 border-t border-border text-[11px] text-fg-muted flex flex-wrap gap-3 tabular-nums">
              <span className="text-fg font-medium">{selectedProbe.fileName}</span>
              <span>
                {selectedProbe.width ?? '?'}×{selectedProbe.height ?? '?'}
              </span>
              <span>{formatDuration(selectedProbe.durationSec)}</span>
              <span>{formatBytes(selectedProbe.sizeBytes)}</span>
              <span>
                Target: {spec.fps} fps • {spec.maxColors} colors • {spec.loopCount === 0 ? 'Infinite Loop' : `${spec.loopCount} loop(s)`}
              </span>
            </div>
          </div>

          {/* Controls */}
          <div className="lg:col-span-5 rounded-xl bg-surface-2 border border-border flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-semibold text-fg flex items-center gap-1.5">
                  <Film className="w-4 h-4 text-accent" />
                  GIF / Animation Tool
                </span>
                <select
                  value={spec.action}
                  onChange={(e) => setSpec((s) => ({ ...s, action: e.target.value as GifOperationSpec['action'] }))}
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                >
                  <option value="video_to_gif">Convert Video Segment → Optimized GIF</option>
                  <option value="gif_optimize">Optimize / Resize / Edit Existing GIF</option>
                  <option value="gif_to_video">Convert GIF → MP4 or WebM</option>
                  <option value="images_to_gif">Create GIF from Loaded Images</option>
                  <option value="extract_frames">Extract Frame Sequence (PNG / JPEG / WebP)</option>
                  <option value="contact_sheet">Generate Video/GIF Contact Sheet Grid</option>
                </select>
              </label>

              {spec.action === 'gif_to_video' && (
                <label className="block space-y-1">
                  <span className="text-fg-muted">Target Video Format</span>
                  <select
                    value={spec.targetVideoFormat ?? 'mp4'}
                    onChange={(e) =>
                      setSpec((s) => ({ ...s, targetVideoFormat: e.target.value as 'mp4' | 'webm' }))
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                  >
                    <option value="mp4">MP4 (H.264, universal)</option>
                    <option value="webm">WebM (VP9)</option>
                  </select>
                </label>
              )}

              {spec.action === 'extract_frames' && (
                <label className="block space-y-1">
                  <span className="text-fg-muted">Frame Output Format</span>
                  <select
                    value={spec.frameFormat ?? 'png'}
                    onChange={(e) =>
                      setSpec((s) => ({ ...s, frameFormat: e.target.value as 'png' | 'jpeg' | 'webp' }))
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                  >
                    <option value="png">PNG (Lossless)</option>
                    <option value="webp">WebP</option>
                    <option value="jpeg">JPEG</option>
                  </select>
                </label>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-fg-muted">Output Width (px)</span>
                  <input
                    type="number"
                    value={spec.width ?? 720}
                    onChange={(e) => setSpec((s) => ({ ...s, width: Number(e.target.value) }))}
                    className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-fg-muted">Frame Rate (FPS)</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={spec.fps}
                    onChange={(e) => setSpec((s) => ({ ...s, fps: Number(e.target.value) }))}
                    className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-fg-muted">Start Time (sec)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={spec.startSec ?? ''}
                    placeholder="0"
                    onChange={(e) =>
                      setSpec((s) => ({ ...s, startSec: e.target.value ? Number(e.target.value) : undefined }))
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-fg-muted">End Time (sec)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={spec.endSec ?? ''}
                    placeholder="End"
                    onChange={(e) =>
                      setSpec((s) => ({ ...s, endSec: e.target.value ? Number(e.target.value) : undefined }))
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-fg-muted">Palette Colors (4–256)</span>
                  <input
                    type="number"
                    min={4}
                    max={256}
                    value={spec.maxColors}
                    onChange={(e) => setSpec((s) => ({ ...s, maxColors: Number(e.target.value) }))}
                    className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-fg-muted">Dithering Algorithm</span>
                  <select
                    value={spec.dither}
                    onChange={(e) => setSpec((s) => ({ ...s, dither: e.target.value as GifOperationSpec['dither'] }))}
                    className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                  >
                    <option value="sierra2_4a">Sierra2_4a (Balanced)</option>
                    <option value="floyd_steinberg">Floyd-Steinberg (Smooth)</option>
                    <option value="bayer">Bayer (Smallest)</option>
                    <option value="none">None (Sharp Graphics)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-fg-muted">Speed ({spec.speedFactor}×)</span>
                  <input
                    type="number"
                    step={0.25}
                    min={0.25}
                    max={4}
                    value={spec.speedFactor}
                    onChange={(e) => setSpec((s) => ({ ...s, speedFactor: Number(e.target.value) }))}
                    className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-fg-muted">Loop Count (0 = ∞, -1 = once)</span>
                  <input
                    type="number"
                    min={-1}
                    value={spec.loopCount}
                    onChange={(e) => setSpec((s) => ({ ...s, loopCount: Number(e.target.value) }))}
                    className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                  />
                </label>
              </div>

              <label className="flex items-center gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={spec.reverse}
                  onChange={(e) => setSpec((s) => ({ ...s, reverse: e.target.checked }))}
                />
                <span>Reverse animation playback</span>
              </label>

              {issues.map((issue, idx) => (
                <div
                  key={idx}
                  className={`flex items-start gap-2 rounded-lg p-2 text-[11px] border ${
                    issue.level === 'error'
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-500'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-500'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{issue.message}</span>
                </div>
              ))}
            </div>

            <div className="p-3 border-t border-border bg-surface-1 space-y-2 text-xs">
              <div className="flex items-center gap-2">
                <FolderOutput className="w-3.5 h-3.5 text-fg-muted shrink-0" />
                <input
                  value={outputDir}
                  onChange={(e) => setOutputDir(e.target.value)}
                  className="flex-1 px-2 py-1 rounded bg-surface-2 border border-border truncate"
                  aria-label="GIF output directory"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const d = await window.morphe.pickFolder();
                    if (d) setOutputDir(d);
                  }}
                  className="px-2 py-1 rounded bg-surface-2 border border-border cursor-pointer"
                >
                  Browse
                </button>
              </div>
              <button
                type="button"
                disabled={hasErrors}
                onClick={() => void handleExport()}
                className="w-full py-2 rounded-lg bg-accent text-accent-fg font-medium hover:bg-accent-hover cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                Export GIF / Frames
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
