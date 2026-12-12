import React, { useEffect, useRef, useState } from 'react';
import { Columns2, Copy, Eye, Maximize2, Pipette, SplitSquareHorizontal, ZoomIn, ZoomOut } from 'lucide-react';
import type { MediaProbe, RedactRegion } from '@shared/types';
import { formatBytes } from '@shared/formats';

export type CompareMode = 'split' | 'side_by_side' | 'after' | 'diff';

interface ImageComparePreviewProps {
  probe: MediaProbe;
  afterDataUrl: string | null;
  diffDataUrl: string | null;
  diffStats?: { mae: number; changedPixelsPct: number } | null;
  isReducedResolution: boolean;
  isGeneratingPreview: boolean;
  interactionMode: 'pan' | 'crop' | 'redact' | 'eyedropper';
  onInteractionModeChange?: (mode: 'pan' | 'crop' | 'redact' | 'eyedropper') => void;
  onCropSelected?: (cropPx: { x: number; y: number; width: number; height: number }) => void;
  onRedactAdded?: (region: RedactRegion) => void;
  redactRegions?: RedactRegion[];
  onRequestDiff?: () => void;
}

export function ImageComparePreview({
  probe,
  afterDataUrl,
  diffDataUrl,
  diffStats,
  isReducedResolution,
  isGeneratingPreview,
  interactionMode,
  onInteractionModeChange,
  onCropSelected,
  onRedactAdded,
  redactRegions = [],
  onRequestDiff,
}: ImageComparePreviewProps) {
  const [compareMode, setCompareMode] = useState<CompareMode>('split');
  const [splitPct, setSplitPct] = useState(50);
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [pixelInfo, setPixelInfo] = useState<{ x: number; y: number; r: number; g: number; b: number; a: number; hex: string } | null>(null);
  const [dragBox, setDragBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const panStart = useRef({ x: 0, y: 0, px: 0, py: 0 });
  const viewportRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const hiddenCanvasRef = useRef<HTMLCanvasElement>(null);

  const beforeUrl = `morphe-media://local?path=${encodeURIComponent(probe.filePath)}`;

  useEffect(() => {
    setPan({ x: 0, y: 0 });
    setPixelInfo(null);
  }, [probe.id]);

  // Populate offscreen canvas for genuine pixel RGBA inspection
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = hiddenCanvasRef.current;
      if (!canvas) return;
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx?.drawImage(img, 0, 0);
    };
    img.src = beforeUrl;
  }, [beforeUrl]);

  const toImageCoords = (clientX: number, clientY: number): { ix: number; iy: number } | null => {
    const el = imgRef.current;
    if (!el || !probe.width || !probe.height) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const rx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ry = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return {
      ix: Math.round(rx * probe.width),
      iy: Math.round(ry * probe.height),
    };
  };

  const samplePixel = (clientX: number, clientY: number) => {
    const coords = toImageCoords(clientX, clientY);
    const canvas = hiddenCanvasRef.current;
    if (!coords || !canvas || canvas.width === 0) return;
    const cx = Math.max(0, Math.min(canvas.width - 1, Math.round((coords.ix / (probe.width || 1)) * canvas.width)));
    const cy = Math.max(0, Math.min(canvas.height - 1, Math.round((coords.iy / (probe.height || 1)) * canvas.height)));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const d = ctx.getImageData(cx, cy, 1, 1).data;
    const r = d[0] ?? 0;
    const g = d[1] ?? 0;
    const b = d[2] ?? 0;
    const a = d[3] ?? 255;
    const hex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
    setPixelInfo({ x: coords.ix, y: coords.iy, r, g, b, a, hex });
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (interactionMode === 'eyedropper') {
      samplePixel(e.clientX, e.clientY);
      return;
    }
    if (interactionMode === 'crop' || interactionMode === 'redact') {
      const coords = toImageCoords(e.clientX, e.clientY);
      if (coords) {
        setDragBox({ x1: coords.ix, y1: coords.iy, x2: coords.ix, y2: coords.iy });
      }
      return;
    }
    if (zoom !== 'fit') {
      setIsPanning(true);
      panStart.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (interactionMode === 'eyedropper') {
      samplePixel(e.clientX, e.clientY);
      return;
    }
    if (dragBox) {
      const coords = toImageCoords(e.clientX, e.clientY);
      if (coords) {
        setDragBox((prev) => (prev ? { ...prev, x2: coords.ix, y2: coords.iy } : null));
      }
      return;
    }
    if (isPanning) {
      setPan({
        x: panStart.current.px + (e.clientX - panStart.current.x),
        y: panStart.current.py + (e.clientY - panStart.current.y),
      });
    }
  };

  const handleMouseUp = () => {
    setIsPanning(false);
    if (dragBox) {
      const x = Math.min(dragBox.x1, dragBox.x2);
      const y = Math.min(dragBox.y1, dragBox.y2);
      const width = Math.abs(dragBox.x2 - dragBox.x1);
      const height = Math.abs(dragBox.y2 - dragBox.y1);
      setDragBox(null);
      if (width >= 6 && height >= 6) {
        if (interactionMode === 'crop') {
          onCropSelected?.({ x, y, width, height });
        } else if (interactionMode === 'redact') {
          onRedactAdded?.({ x, y, width, height, mode: 'pixelate', strength: 16 });
        }
      }
    }
  };

  const zoomScaleStyle =
    zoom === 'fit'
      ? { maxWidth: '100%', maxHeight: '100%', transform: 'none' }
      : {
          width: probe.width ? `${probe.width * zoom}px` : undefined,
          height: probe.height ? `${probe.height * zoom}px` : undefined,
          maxWidth: 'none',
          maxHeight: 'none',
          transform: `translate(${pan.x}px, ${pan.y}px)`,
        };

  return (
    <div className="flex flex-col h-full bg-surface-2 rounded-xl border border-border overflow-hidden">
      <canvas ref={hiddenCanvasRef} className="hidden" />

      {/* Preview Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-border bg-surface-1 text-xs">
        <div className="flex items-center gap-1" role="tablist" aria-label="Comparison Modes">
          <button
            type="button"
            onClick={() => setCompareMode('split')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded cursor-pointer ${
              compareMode === 'split' ? 'bg-accent text-accent-fg' : 'hover:bg-surface-3 text-fg-muted'
            }`}
          >
            <SplitSquareHorizontal className="w-3.5 h-3.5" />
            Split
          </button>
          <button
            type="button"
            onClick={() => setCompareMode('side_by_side')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded cursor-pointer ${
              compareMode === 'side_by_side' ? 'bg-accent text-accent-fg' : 'hover:bg-surface-3 text-fg-muted'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            Side-by-Side
          </button>
          <button
            type="button"
            onClick={() => setCompareMode('after')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded cursor-pointer ${
              compareMode === 'after' ? 'bg-accent text-accent-fg' : 'hover:bg-surface-3 text-fg-muted'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Output
          </button>
          <button
            type="button"
            onClick={() => {
              setCompareMode('diff');
              onRequestDiff?.();
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded cursor-pointer ${
              compareMode === 'diff' ? 'bg-accent text-accent-fg' : 'hover:bg-surface-3 text-fg-muted'
            }`}
          >
            Diff
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onInteractionModeChange?.(interactionMode === 'eyedropper' ? 'pan' : 'eyedropper')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border cursor-pointer ${
              interactionMode === 'eyedropper'
                ? 'border-accent bg-accent/15 text-accent'
                : 'border-border bg-surface-2 text-fg-muted hover:text-fg'
            }`}
            title="Inspect pixel RGBA & HEX"
          >
            <Pipette className="w-3.5 h-3.5" />
            Pixel
          </button>

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.25, (z === 'fit' ? 1 : z) - 0.25))}
            className="p-1 rounded hover:bg-surface-3 text-fg-muted cursor-pointer"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom('fit');
              setPan({ x: 0, y: 0 });
            }}
            className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
              zoom === 'fit' ? 'bg-surface-3 text-fg font-medium' : 'text-fg-muted hover:bg-surface-3'
            }`}
          >
            Fit
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className={`px-2 py-0.5 rounded text-[11px] tabular-nums cursor-pointer ${
              zoom === 1 ? 'bg-surface-3 text-fg font-medium' : 'text-fg-muted hover:bg-surface-3'
            }`}
          >
            100%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(4, (z === 'fit' ? 1 : z) + 0.25))}
            className="p-1 rounded hover:bg-surface-3 text-fg-muted cursor-pointer"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Preview Viewport */}
      <div
        ref={viewportRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className={`relative flex-1 min-h-[320px] checkerboard-bg overflow-hidden flex items-center justify-center p-4 ${
          interactionMode === 'crop' || interactionMode === 'redact'
            ? 'cursor-crosshair'
            : interactionMode === 'eyedropper'
              ? 'cursor-cell'
              : zoom !== 'fit'
                ? 'cursor-grab'
                : 'cursor-default'
        }`}
      >
        {compareMode === 'side_by_side' ? (
          <div className="grid grid-cols-2 gap-3 w-full h-full items-center justify-items-center">
            <div className="relative flex flex-col items-center justify-center max-h-full overflow-hidden">
              <span className="mb-1 text-[11px] text-slate-300 bg-black/50 px-2 py-0.5 rounded">Original</span>
              <img ref={imgRef} src={beforeUrl} alt="Original" className="max-h-[360px] object-contain rounded border border-white/10" draggable={false} />
            </div>
            <div className="relative flex flex-col items-center justify-center max-h-full overflow-hidden">
              <span className="mb-1 text-[11px] text-slate-300 bg-black/50 px-2 py-0.5 rounded">Preview Output</span>
              {afterDataUrl ? (
                <img src={afterDataUrl} alt="Preview" className="max-h-[360px] object-contain rounded border border-white/10" draggable={false} />
              ) : (
                <div className="text-xs text-slate-400 p-6 border border-dashed border-slate-600 rounded">Adjust settings or click Refresh Preview</div>
              )}
            </div>
          </div>
        ) : compareMode === 'diff' ? (
          <div className="flex flex-col items-center justify-center gap-2">
            {diffDataUrl ? (
              <img src={diffDataUrl} alt="Pixel Difference" className="max-h-[380px] object-contain rounded border border-white/10" />
            ) : (
              <p className="text-xs text-slate-300">Generating pixel difference preview...</p>
            )}
            {diffStats && (
              <div className="text-[11px] text-slate-200 bg-black/60 px-2.5 py-1 rounded tabular-nums">
                Mean Absolute Error: {diffStats.mae} | Changed Pixels: {diffStats.changedPixelsPct}%
              </div>
            )}
          </div>
        ) : (
          <div className="relative inline-flex items-center justify-center">
            <img
              ref={imgRef}
              src={compareMode === 'after' && afterDataUrl ? afterDataUrl : beforeUrl}
              alt={probe.fileName}
              style={zoomScaleStyle}
              className="object-contain select-none"
              draggable={false}
            />

            {compareMode === 'split' && afterDataUrl && (
              <div
                className="absolute inset-0 overflow-hidden pointer-events-none"
                style={{ clipPath: `inset(0 0 0 ${splitPct}%)` }}
              >
                <img
                  src={afterDataUrl}
                  alt="Processed preview"
                  style={zoomScaleStyle}
                  className="w-full h-full object-contain select-none"
                  draggable={false}
                />
              </div>
            )}

            {compareMode === 'split' && afterDataUrl && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-accent shadow pointer-events-none"
                style={{ left: `${splitPct}%` }}
              >
                <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-accent text-white text-[10px] font-semibold">
                  ⇄
                </div>
              </div>
            )}

            {/* Existing redact boxes + live drag box overlay */}
            {probe.width && probe.height && (redactRegions.length > 0 || dragBox) && (
              <svg
                viewBox={`0 0 ${probe.width} ${probe.height}`}
                className="absolute inset-0 w-full h-full pointer-events-none"
                preserveAspectRatio="xMidYMid meet"
              >
                {redactRegions.map((r, idx) => (
                  <rect
                    key={idx}
                    x={r.x}
                    y={r.y}
                    width={r.width}
                    height={r.height}
                    fill="rgba(239,68,68,0.22)"
                    stroke="#ef4444"
                    strokeWidth={Math.max(2, probe.width! / 300)}
                    strokeDasharray="6 4"
                  />
                ))}
                {dragBox && (
                  <rect
                    x={Math.min(dragBox.x1, dragBox.x2)}
                    y={Math.min(dragBox.y1, dragBox.y2)}
                    width={Math.abs(dragBox.x2 - dragBox.x1)}
                    height={Math.abs(dragBox.y2 - dragBox.y1)}
                    fill="rgba(59,130,246,0.2)"
                    stroke="#3b82f6"
                    strokeWidth={Math.max(2, probe.width! / 300)}
                  />
                )}
              </svg>
            )}
          </div>
        )}

        {/* Badges */}
        <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
          {isGeneratingPreview && (
            <span className="px-2 py-0.5 rounded bg-black/70 text-white text-[11px]">Updating preview...</span>
          )}
          {isReducedResolution && (
            <span className="px-2 py-0.5 rounded bg-amber-500/90 text-black text-[11px] font-medium">
              Reduced-res preview (export uses full source)
            </span>
          )}
          {interactionMode === 'crop' && (
            <span className="px-2 py-0.5 rounded bg-accent text-white text-[11px] font-medium">
              Drag on image to select crop rectangle
            </span>
          )}
          {interactionMode === 'redact' && (
            <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-medium">
              Drag on image to add irreversible redaction box
            </span>
          )}
        </div>

        {compareMode === 'split' && afterDataUrl && (
          <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 w-64 bg-black/65 px-3 py-1 rounded-full flex items-center gap-2">
            <span className="text-[10px] text-slate-300">Before</span>
            <input
              type="range"
              min={0}
              max={100}
              value={splitPct}
              onChange={(e) => setSplitPct(Number(e.target.value))}
              className="w-full accent-blue-500 cursor-pointer"
              aria-label="Before and after split slider"
            />
            <span className="text-[10px] text-slate-300">After</span>
          </div>
        )}
      </div>

      {/* Bottom technical strip & pixel info */}
      <div className="px-3 py-2 border-t border-border bg-surface-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-muted tabular-nums">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-fg font-medium">{probe.fileName}</span>
          <span>
            {probe.width ?? '?'} × {probe.height ?? '?'} px
          </span>
          <span>{probe.format.toUpperCase()}</span>
          <span>{formatBytes(probe.sizeBytes)}</span>
          <span>{probe.hasAlpha ? 'Alpha: Yes' : 'Alpha: No'}</span>
          {probe.metadata.hasGps && <span className="text-amber-500 font-medium">GPS Present</span>}
        </div>
        {pixelInfo && (
          <div className="flex items-center gap-2 text-fg">
            <span
              className="w-3.5 h-3.5 rounded border border-border inline-block"
              style={{ backgroundColor: pixelInfo.hex }}
            />
            <span>
              ({pixelInfo.x}, {pixelInfo.y}) rgba({pixelInfo.r},{pixelInfo.g},{pixelInfo.b},{pixelInfo.a}) {pixelInfo.hex}
            </span>
            <button
              type="button"
              onClick={() => void window.morphe.copyText(pixelInfo.hex)}
              className="p-0.5 hover:text-accent cursor-pointer"
              title="Copy HEX"
            >
              <Copy className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
