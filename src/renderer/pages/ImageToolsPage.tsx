import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Crop,
  Eraser,
  FolderOutput,
  Grid,
  Play,
  QrCode,
  RefreshCw,
  ScanText,
  Sliders,
  Sparkles,
  Stamp,
  Wand2,
} from 'lucide-react';
import { formatBytes, formatToExtension } from '@shared/formats';
import { createDefaultImageOperation } from '@shared/presets';
import { validateImageOperation } from '@shared/validation';
import type {
  BarcodeResult,
  ImageCollageSpec,
  ImageOperationSpec,
  ImageOutputFormat,
  OcrResult,
} from '@shared/types';
import { FileDropZone } from '../components/FileDropZone';
import { ImageComparePreview } from '../components/ImageComparePreview';
import { useAppStore } from '../store/appStore';

type ImageSubTab = 'convert' | 'resize' | 'enhance' | 'ai' | 'edit' | 'collage' | 'specialist';

export function ImageToolsPage() {
  const {
    mediaItems,
    selectedMediaId,
    selectMedia,
    settings,
    models,
    capabilities,
    setRoute,
    showToast,
    recordToolUsed,
  } = useAppStore();

  const imageItems = useMemo(
    () => mediaItems.filter((m) => m.kind === 'image' || m.kind === 'gif'),
    [mediaItems]
  );
  const selectedProbe = useMemo(
    () => imageItems.find((m) => m.id === selectedMediaId) ?? imageItems[0] ?? null,
    [imageItems, selectedMediaId]
  );

  const [subTab, setSubTab] = useState<ImageSubTab>('convert');
  const [spec, setSpec] = useState<ImageOperationSpec>(() =>
    createDefaultImageOperation({ format: settings?.defaultImageFormat ?? 'webp', quality: settings?.defaultImageQuality ?? 84 })
  );
  const [outputDir, setOutputDir] = useState(settings?.defaultImageOutputDir ?? '');
  const [overwrite, setOverwrite] = useState(false);

  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [isReducedRes, setIsReducedRes] = useState(false);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [diffResult, setDiffResult] = useState<{ diffDataUrl: string; mae: number; changedPixelsPct: number } | null>(null);
  const [interactionMode, setInteractionMode] = useState<'pan' | 'crop' | 'redact' | 'eyedropper'>('pan');

  // Collage state
  const [collageSpec, setCollageSpec] = useState<ImageCollageSpec>({
    kind: 'image_collage',
    mode: 'grid',
    columns: 3,
    rows: 2,
    gapPx: 12,
    paddingPx: 16,
    tileWidth: 360,
    tileHeight: 280,
    backgroundColor: '#111827',
    includeLabels: true,
    format: 'png',
    quality: 90,
  });

  // Specialist state (OCR / QR / Palette / Stats)
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [barcodes, setBarcodes] = useState<BarcodeResult[] | null>(null);
  const [imageStats, setImageStats] = useState<{
    paletteHex: string[];
    channelStats: Array<{ channel: string; min: number; max: number; mean: number; stdev: number }>;
  } | null>(null);

  useEffect(() => {
    if (settings?.defaultImageOutputDir && !outputDir) {
      setOutputDir(settings.defaultImageOutputDir);
    }
  }, [settings?.defaultImageOutputDir, outputDir]);

  const issues = useMemo(() => validateImageOperation(selectedProbe, spec), [selectedProbe, spec]);
  const hasBlockingError = issues.some((i) => i.level === 'error');

  const refreshPreview = async () => {
    if (!selectedProbe || selectedProbe.status === 'corrupt' || selectedProbe.status === 'unsupported') {
      setPreviewDataUrl(null);
      return;
    }
    setIsPreviewLoading(true);
    try {
      const res = await window.morphe.generateImagePreview(selectedProbe.filePath, spec);
      setPreviewDataUrl(res.previewDataUrl);
      setIsReducedRes(res.isReducedResolution);
    } catch {
      setPreviewDataUrl(null);
    } finally {
      setIsPreviewLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedProbe) {
      setPreviewDataUrl(null);
      setImageStats(null);
      setOcrResult(null);
      setBarcodes(null);
      return;
    }
    const timer = setTimeout(() => {
      void refreshPreview();
    }, 260);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProbe?.id, spec]);

  const loadStatsAndCodes = async () => {
    if (!selectedProbe) return;
    try {
      const [stats, codes] = await Promise.all([
        window.morphe.getImageStats(selectedProbe.filePath),
        window.morphe.detectBarcodes(selectedProbe.filePath),
      ]);
      setImageStats(stats);
      setBarcodes(codes);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    if (subTab === 'specialist' && selectedProbe) {
      void loadStatsAndCodes();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, selectedProbe?.id]);

  const handleRunOcr = async () => {
    if (!selectedProbe) return;
    setOcrBusy(true);
    try {
      const res = await window.morphe.runOcr(selectedProbe.filePath, 'eng');
      setOcrResult(res);
      showToast('success', `OCR completed (${res.wordsCount} words, ${res.confidence}% confidence).`);
    } catch (err) {
      showToast('error', `OCR failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setOcrBusy(false);
    }
  };

  const resolveTargetExt = (probeFormat: string) => {
    const fmt = spec.format === 'same' ? ((probeFormat === 'heif' ? 'avif' : probeFormat) as ImageOutputFormat) : spec.format;
    if (spec.ai?.enabled && spec.ai.task === 'bg_remove' && fmt === 'jpeg') {
      return '.png';
    }
    return formatToExtension(fmt || 'png');
  };

  const enqueueImageTargets = async (targets: typeof imageItems) => {
    if (targets.length === 0) return;
    const batchId = targets.length > 1 ? `batch_${Date.now()}` : undefined;
    const outDir = outputDir || settings?.defaultImageOutputDir || '';
    const inputs = targets.map((item, idx) => ({
      batchId,
      title: `${item.fileName} → ${spec.format === 'same' ? item.format.toUpperCase() : spec.format.toUpperCase()}`,
      inputPath: item.filePath,
      outputDir: outDir,
      targetExt: resolveTargetExt(item.format),
      seqIndex: idx + 1,
      width: item.width,
      height: item.height,
      overwrite,
      inputSizeBytes: item.sizeBytes,
      operation: spec,
    }));
    await window.morphe.enqueueBatch(inputs);
    recordToolUsed(`image-${subTab}`);
    showToast('success', `Queued ${inputs.length} image job(s).`);
    setRoute('queue');
  };

  const enqueueCollage = async () => {
    if (imageItems.length === 0) return;
    const first = imageItems[0]!;
    await window.morphe.enqueueJob({
      title: `Image ${collageSpec.mode.replace('_', ' ')} (${imageItems.length} files)`,
      inputPath: first.filePath,
      inputPaths: imageItems.map((m) => m.filePath),
      outputDir: outputDir || settings?.defaultImageOutputDir || '',
      targetExt: formatToExtension(collageSpec.format),
      overwrite,
      inputSizeBytes: imageItems.reduce((a, b) => a + b.sizeBytes, 0),
      operation: collageSpec,
    });
    showToast('success', 'Queued collage / tile job.');
    setRoute('queue');
  };

  const tabs: Array<{ id: ImageSubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'convert', label: 'Convert & Compress', icon: Sliders },
    { id: 'resize', label: 'Resize & Crop', icon: Crop },
    { id: 'enhance', label: 'Color & Enhance', icon: Wand2 },
    { id: 'ai', label: 'AI Tools', icon: Sparkles },
    { id: 'edit', label: 'Watermark & Redact', icon: Stamp },
    { id: 'collage', label: 'Collage & Tiles', icon: Grid },
    { id: 'specialist', label: 'OCR, QR & Palette', icon: ScanText },
  ];

  return (
    <div className="p-4 h-full flex flex-col gap-3 max-w-[1600px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FileDropZone mode="image" compact />
        {imageItems.length > 0 && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-fg-muted">Active Image:</span>
            <select
              value={selectedProbe?.id ?? ''}
              onChange={(e) => selectMedia(e.target.value)}
              className="px-2.5 py-1.5 rounded-md bg-surface-2 border border-border text-xs max-w-[260px]"
              aria-label="Select active image"
            >
              {imageItems.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fileName} ({m.width ?? '?'}×{m.height ?? '?'})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1 border-b border-border pb-2" role="tablist">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setSubTab(t.id);
                if (t.id !== 'resize' && t.id !== 'edit') setInteractionMode('pan');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                active
                  ? 'bg-accent text-accent-fg'
                  : 'bg-surface-2 border border-border text-fg-muted hover:text-fg'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {!selectedProbe ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="max-w-md w-full">
            <FileDropZone mode="image" />
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Live Comparison & Interactive Canvas */}
          <div className="lg:col-span-7 min-h-[420px] flex flex-col">
            <ImageComparePreview
              probe={selectedProbe}
              afterDataUrl={previewDataUrl}
              diffDataUrl={diffResult?.diffDataUrl ?? null}
              diffStats={diffResult}
              isReducedResolution={isReducedRes}
              isGeneratingPreview={isPreviewLoading}
              interactionMode={interactionMode}
              onInteractionModeChange={setInteractionMode}
              redactRegions={spec.redactRegions}
              onCropSelected={(cropPx) => {
                setSpec((s) => ({
                  ...s,
                  crop: { enabled: true, unit: 'px', ...cropPx },
                }));
                setInteractionMode('pan');
                showToast('info', `Crop region set to ${cropPx.width}×${cropPx.height} px.`);
              }}
              onRedactAdded={(reg) => {
                setSpec((s) => ({ ...s, redactRegions: [...s.redactRegions, reg] }));
                showToast('info', 'Added irreversible redaction region.');
              }}
              onRequestDiff={() => {
                if (!selectedProbe) return;
                void window.morphe.generateImageDiff(selectedProbe.filePath, selectedProbe.filePath).then(setDiffResult);
              }}
            />
          </div>

          {/* Right: Controls Panel */}
          <div className="lg:col-span-5 flex flex-col rounded-xl bg-surface-2 border border-border overflow-hidden">
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {subTab === 'convert' && (
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="text-fg-muted font-medium">Output Format</span>
                      <select
                        value={spec.format}
                        onChange={(e) => setSpec((s) => ({ ...s, format: e.target.value as ImageOperationSpec['format'] }))}
                        className="w-full px-2.5 py-1.5 rounded-md bg-surface-3 border border-border"
                      >
                        <option value="same">Keep Source Format</option>
                        <option value="webp">WebP (.webp)</option>
                        <option value="jpeg">JPEG (.jpg)</option>
                        <option value="png">PNG (.png)</option>
                        <option value="avif">AVIF (.avif)</option>
                        <option value="tiff">TIFF (.tiff)</option>
                        <option value="gif">GIF (.gif)</option>
                        <option value="bmp">BMP (.bmp)</option>
                        <option value="ico">Windows Icon (.ico)</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-fg-muted font-medium">Metadata Policy</span>
                      <select
                        value={spec.metadataMode}
                        onChange={(e) =>
                          setSpec((s) => ({ ...s, metadataMode: e.target.value as ImageOperationSpec['metadataMode'] }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-md bg-surface-3 border border-border"
                      >
                        <option value="keep">Keep EXIF & ICC</option>
                        <option value="strip_gps">Strip GPS Only (Privacy)</option>
                        <option value="strip_all">Strip All Removable Metadata</option>
                      </select>
                    </label>
                  </div>

                  {/* Smart Compression */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2">
                    <label className="flex items-center justify-between cursor-pointer">
                      <span className="font-medium text-fg">Smart Compression Mode</span>
                      <input
                        type="checkbox"
                        checked={spec.smartCompress}
                        onChange={(e) => setSpec((s) => ({ ...s, smartCompress: e.target.checked }))}
                        className="accent-blue-500"
                      />
                    </label>
                    {spec.smartCompress && (
                      <select
                        value={spec.smartTarget ?? 'balanced'}
                        onChange={(e) =>
                          setSpec((s) => ({
                            ...s,
                            smartTarget: e.target.value as ImageOperationSpec['smartTarget'],
                          }))
                        }
                        className="w-full px-2 py-1.5 rounded bg-surface-2 border border-border"
                      >
                        <option value="balanced">Balanced (WebP q82)</option>
                        <option value="smallest">Smallest File (AVIF q58)</option>
                        <option value="web">Web Delivery (WebP q80)</option>
                        <option value="email">Email Attachment (1920px cap, q72)</option>
                        <option value="high_quality">High Quality (4:4:4, q92)</option>
                      </select>
                    )}
                  </div>

                  {/* Quality & Lossless */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-fg-muted font-medium">Quality: {spec.quality}%</span>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={spec.lossless}
                          onChange={(e) => setSpec((s) => ({ ...s, lossless: e.target.checked }))}
                        />
                        <span>Lossless</span>
                      </label>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={100}
                      disabled={spec.lossless}
                      value={spec.quality}
                      onChange={(e) => setSpec((s) => ({ ...s, quality: Number(e.target.value) }))}
                      className="w-full accent-blue-500"
                    />
                  </div>

                  {/* Advanced Format & Target Size */}
                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="text-fg-muted">Target Size (KB, optional)</span>
                      <input
                        type="number"
                        min={0}
                        placeholder="e.g. 250"
                        value={spec.targetSizeKb ?? ''}
                        onChange={(e) =>
                          setSpec((s) => ({
                            ...s,
                            targetSizeKb: e.target.value ? Number(e.target.value) : undefined,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-md bg-surface-3 border border-border"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-fg-muted">JPEG Chroma Subsampling</span>
                      <select
                        value={spec.chromaSubsampling ?? '4:2:0'}
                        onChange={(e) =>
                          setSpec((s) => ({
                            ...s,
                            chromaSubsampling: e.target.value as ImageOperationSpec['chromaSubsampling'],
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-md bg-surface-3 border border-border"
                      >
                        <option value="4:2:0">4:2:0 (Smallest)</option>
                        <option value="4:2:2">4:2:2 (Balanced)</option>
                        <option value="4:4:4">4:4:4 (Sharp Text/UI)</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-fg-muted">Color Space</span>
                      <select
                        value={spec.colorSpace ?? 'keep'}
                        onChange={(e) =>
                          setSpec((s) => ({
                            ...s,
                            colorSpace: e.target.value as ImageOperationSpec['colorSpace'],
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-md bg-surface-3 border border-border"
                      >
                        <option value="keep">Keep Original Profile</option>
                        <option value="srgb">Convert to sRGB</option>
                        <option value="grey">Convert to Grayscale</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-fg-muted">Flatten Alpha Background</span>
                      <input
                        type="color"
                        value={spec.flattenColor ?? '#ffffff'}
                        onChange={(e) => setSpec((s) => ({ ...s, flattenColor: e.target.value }))}
                        className="w-full h-8 rounded-md bg-surface-3 border border-border cursor-pointer"
                      />
                    </label>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={spec.preserveTimestamps}
                      onChange={(e) => setSpec((s) => ({ ...s, preserveTimestamps: e.target.checked }))}
                    />
                    <span>Preserve original file modified timestamp</span>
                  </label>
                </div>
              )}

              {subTab === 'resize' && (
                <div className="space-y-4 text-xs">
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-3">
                    <label className="flex items-center justify-between cursor-pointer">
                      <span className="font-semibold text-fg">Resize Dimensions</span>
                      <input
                        type="checkbox"
                        checked={spec.resize.enabled}
                        onChange={(e) =>
                          setSpec((s) => ({ ...s, resize: { ...s.resize, enabled: e.target.checked } }))
                        }
                      />
                    </label>
                    {spec.resize.enabled && (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={spec.resize.mode}
                            onChange={(e) =>
                              setSpec((s) => ({
                                ...s,
                                resize: { ...s.resize, mode: e.target.value as ImageOperationSpec['resize']['mode'] },
                              }))
                            }
                            className="px-2 py-1.5 rounded bg-surface-2 border border-border"
                          >
                            <option value="longest">Longest Edge (px)</option>
                            <option value="shortest">Shortest Edge (px)</option>
                            <option value="exact">Exact Width × Height</option>
                            <option value="percent">Percentage (%)</option>
                          </select>

                          <select
                            value={spec.resize.fit}
                            onChange={(e) =>
                              setSpec((s) => ({
                                ...s,
                                resize: { ...s.resize, fit: e.target.value as ImageOperationSpec['resize']['fit'] },
                              }))
                            }
                            className="px-2 py-1.5 rounded bg-surface-2 border border-border"
                          >
                            <option value="inside">Fit Inside</option>
                            <option value="cover">Cover (Crop)</option>
                            <option value="contain">Contain (Pad)</option>
                            <option value="fill">Stretch Fill</option>
                          </select>
                        </div>

                        {spec.resize.mode === 'exact' ? (
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="number"
                              placeholder="Width px"
                              value={spec.resize.width ?? ''}
                              onChange={(e) =>
                                setSpec((s) => ({
                                  ...s,
                                  resize: { ...s.resize, width: e.target.value ? Number(e.target.value) : undefined },
                                }))
                              }
                              className="px-2 py-1.5 rounded bg-surface-2 border border-border"
                            />
                            <input
                              type="number"
                              placeholder="Height px"
                              value={spec.resize.height ?? ''}
                              onChange={(e) =>
                                setSpec((s) => ({
                                  ...s,
                                  resize: { ...s.resize, height: e.target.value ? Number(e.target.value) : undefined },
                                }))
                              }
                              className="px-2 py-1.5 rounded bg-surface-2 border border-border"
                            />
                          </div>
                        ) : spec.resize.mode === 'percent' ? (
                          <input
                            type="number"
                            value={spec.resize.percent ?? 100}
                            onChange={(e) =>
                              setSpec((s) => ({ ...s, resize: { ...s.resize, percent: Number(e.target.value) } }))
                            }
                            className="w-full px-2 py-1.5 rounded bg-surface-2 border border-border"
                          />
                        ) : (
                          <input
                            type="number"
                            value={spec.resize.edgePx ?? 1920}
                            onChange={(e) =>
                              setSpec((s) => ({ ...s, resize: { ...s.resize, edgePx: Number(e.target.value) } }))
                            }
                            className="w-full px-2 py-1.5 rounded bg-surface-2 border border-border"
                          />
                        )}

                        <div className="flex flex-wrap gap-1.5">
                          {[
                            ['1080p', 1920, 1080],
                            ['4K', 3840, 2160],
                            ['Instagram 1:1', 1080, 1080],
                            ['Thumb 480p', 854, 480],
                          ].map(([label, w, h]) => (
                            <button
                              key={String(label)}
                              type="button"
                              onClick={() =>
                                setSpec((s) => ({
                                  ...s,
                                  resize: {
                                    ...s.resize,
                                    enabled: true,
                                    mode: 'exact',
                                    width: Number(w),
                                    height: Number(h),
                                  },
                                }))
                              }
                              className="px-2 py-0.5 rounded bg-surface-2 border border-border hover:border-accent cursor-pointer"
                            >
                              {label}
                            </button>
                          ))}
                        </div>

                        <label className="space-y-1 block">
                          <span className="text-fg-muted">Print DPI Metadata (does not add pixels)</span>
                          <input
                            type="number"
                            placeholder="e.g. 300"
                            value={spec.resize.dpi ?? ''}
                            onChange={(e) =>
                              setSpec((s) => ({
                                ...s,
                                resize: { ...s.resize, dpi: e.target.value ? Number(e.target.value) : undefined },
                              }))
                            }
                            className="w-full px-2 py-1.5 rounded bg-surface-2 border border-border"
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Crop & Orientation */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={spec.crop.enabled}
                          onChange={(e) =>
                            setSpec((s) => ({ ...s, crop: { ...s.crop, enabled: e.target.checked } }))
                          }
                        />
                        Crop Region
                      </label>
                      <button
                        type="button"
                        onClick={() => setInteractionMode(interactionMode === 'crop' ? 'pan' : 'crop')}
                        className={`px-2 py-1 rounded border cursor-pointer ${
                          interactionMode === 'crop' ? 'bg-accent text-white border-accent' : 'bg-surface-2 border-border'
                        }`}
                      >
                        Draw Crop Box on Image
                      </button>
                    </div>
                    {spec.crop.enabled && (
                      <div className="grid grid-cols-4 gap-2">
                        {(['x', 'y', 'width', 'height'] as const).map((field) => (
                          <label key={field} className="space-y-0.5">
                            <span className="text-[10px] uppercase text-fg-muted">{field} ({spec.crop.unit})</span>
                            <input
                              type="number"
                              value={spec.crop[field]}
                              onChange={(e) =>
                                setSpec((s) => ({
                                  ...s,
                                  crop: { ...s.crop, [field]: Number(e.target.value) },
                                }))
                              }
                              className="w-full px-2 py-1 rounded bg-surface-2 border border-border"
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setSpec((s) => ({ ...s, rotateDeg: (s.rotateDeg + 90) % 360 }))}
                      className="px-2.5 py-2 rounded bg-surface-3 border border-border hover:bg-surface-1 cursor-pointer"
                    >
                      Rotate 90° ({spec.rotateDeg}°)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSpec((s) => ({ ...s, flipH: !s.flipH }))}
                      className={`px-2.5 py-2 rounded border cursor-pointer ${
                        spec.flipH ? 'bg-accent/15 border-accent text-accent' : 'bg-surface-3 border-border'
                      }`}
                    >
                      Flip Horizontal
                    </button>
                    <button
                      type="button"
                      onClick={() => setSpec((s) => ({ ...s, flipV: !s.flipV }))}
                      className={`px-2.5 py-2 rounded border cursor-pointer ${
                        spec.flipV ? 'bg-accent/15 border-accent text-accent' : 'bg-surface-3 border-border'
                      }`}
                    >
                      Flip Vertical
                    </button>
                  </div>
                </div>
              )}

              {subTab === 'enhance' && (
                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Conventional Adjustments (Deterministic)</span>
                    <button
                      type="button"
                      onClick={() => setSpec((s) => ({ ...s, color: createDefaultImageOperation().color }))}
                      className="text-accent hover:underline cursor-pointer"
                    >
                      Reset all
                    </button>
                  </div>
                  {(
                    [
                      ['brightness', 'Brightness', -100, 100, 1],
                      ['contrast', 'Contrast', -100, 100, 1],
                      ['exposure', 'Exposure (EV)', -2, 2, 0.1],
                      ['highlights', 'Highlights', -100, 100, 1],
                      ['shadows', 'Shadows', -100, 100, 1],
                      ['saturation', 'Saturation', -100, 100, 1],
                      ['vibrance', 'Vibrance', -100, 100, 1],
                      ['temperature', 'Temperature', -100, 100, 1],
                      ['tint', 'Tint', -100, 100, 1],
                      ['gamma', 'Gamma', 1, 3, 0.05],
                      ['dehaze', 'Dehaze', 0, 100, 1],
                      ['sharpen', 'Sharpen', 0, 10, 0.5],
                      ['denoise', 'Median Denoise', 0, 9, 1],
                    ] as const
                  ).map(([key, label, min, max, step]) => (
                    <label key={key} className="block space-y-1">
                      <div className="flex justify-between">
                        <span className="text-fg-muted">{label}</span>
                        <span className="tabular-nums font-mono">{spec.color[key]}</span>
                      </div>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={step}
                        value={spec.color[key]}
                        onChange={(e) =>
                          setSpec((s) => ({
                            ...s,
                            color: { ...s.color, [key]: Number(e.target.value) },
                          }))
                        }
                        className="w-full accent-blue-500"
                      />
                    </label>
                  ))}
                  <div className="flex gap-4 pt-1">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={spec.color.grayscale}
                        onChange={(e) =>
                          setSpec((s) => ({ ...s, color: { ...s.color, grayscale: e.target.checked } }))
                        }
                      />
                      Grayscale
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={spec.color.normalize}
                        onChange={(e) =>
                          setSpec((s) => ({ ...s, color: { ...s.color, normalize: e.target.checked } }))
                        }
                      />
                      Auto Levels / Normalize
                    </label>
                  </div>
                </div>
              )}

              {subTab === 'ai' && (
                <div className="space-y-4 text-xs">
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold flex items-center gap-1.5">
                        <Cpu className="w-4 h-4 text-accent" />
                        Local AI Pipeline ({capabilities?.aiEngine.gpuAccelerated ? 'DirectML GPU + CPU' : 'CPU'})
                      </span>
                      <input
                        type="checkbox"
                        checked={Boolean(spec.ai?.enabled)}
                        onChange={(e) =>
                          setSpec((s) => ({
                            ...s,
                            ai: {
                              enabled: e.target.checked,
                              task: s.ai?.task ?? 'upscale',
                              scaleFactor: s.ai?.scaleFactor ?? 2,
                              useNonAiFallback: s.ai?.useNonAiFallback ?? false,
                            },
                          }))
                        }
                      />
                    </div>
                    <p className="text-[11px] text-fg-muted">
                      AI inference runs 100% locally via ONNX Runtime. AI upscaling generates inferred detail rather than recovering destroyed original pixels.
                    </p>
                  </div>

                  {spec.ai?.enabled && (
                    <div className="space-y-3">
                      <label className="block space-y-1">
                        <span className="text-fg-muted">AI Operation</span>
                        <select
                          value={spec.ai.task}
                          onChange={(e) =>
                            setSpec((s) => ({
                              ...s,
                              ai: { ...s.ai!, task: e.target.value as NonNullable<ImageOperationSpec['ai']>['task'] },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-md bg-surface-3 border border-border"
                        >
                          <option value="upscale">Super-Resolution Upscale (2x / 4x)</option>
                          <option value="bg_remove">Background Removal / Subject Cutout</option>
                          <option value="denoise">Photo Denoising & Restoration</option>
                        </select>
                      </label>

                      {spec.ai.task === 'upscale' && (
                        <label className="block space-y-1">
                          <span className="text-fg-muted">Scale Factor</span>
                          <select
                            value={spec.ai.scaleFactor ?? 2}
                            onChange={(e) =>
                              setSpec((s) => ({
                                ...s,
                                ai: { ...s.ai!, scaleFactor: Number(e.target.value) as 2 | 4 },
                              }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-md bg-surface-3 border border-border"
                          >
                            <option value={2}>2× Upscale</option>
                            <option value={4}>4× Upscale</option>
                          </select>
                        </label>
                      )}

                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(spec.ai.useNonAiFallback)}
                          onChange={(e) =>
                            setSpec((s) => ({
                              ...s,
                              ai: { ...s.ai!, useNonAiFallback: e.target.checked },
                            }))
                          }
                        />
                        <span>Use fast traditional non-AI fallback algorithm instead of ONNX neural model</span>
                      </label>

                      <div className="rounded-lg border border-border p-3 space-y-2">
                        <div className="flex items-center justify-between font-medium">
                          <span>Installed Local ONNX Models</span>
                          <button type="button" onClick={() => setRoute('settings')} className="text-accent hover:underline cursor-pointer">
                            Model Manager
                          </button>
                        </div>
                        {models.map((m) => (
                          <div key={m.id} className="flex items-center justify-between text-[11px]">
                            <span>{m.name}</span>
                            <span className={m.installed ? 'text-emerald-500 font-medium' : 'text-amber-500'}>
                              {m.installed ? 'Installed' : `Not installed (${formatBytes(m.sizeBytes)})`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {subTab === 'edit' && (
                <div className="space-y-4 text-xs">
                  {/* Watermark */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2.5">
                    <label className="flex items-center justify-between font-semibold cursor-pointer">
                      <span>Watermark Overlay</span>
                      <input
                        type="checkbox"
                        checked={spec.watermark.enabled}
                        onChange={(e) =>
                          setSpec((s) => ({ ...s, watermark: { ...s.watermark, enabled: e.target.checked } }))
                        }
                      />
                    </label>
                    {spec.watermark.enabled && (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={spec.watermark.text ?? ''}
                          onChange={(e) =>
                            setSpec((s) => ({ ...s, watermark: { ...s.watermark, text: e.target.value } }))
                          }
                          placeholder="Watermark text"
                          className="w-full px-2.5 py-1.5 rounded bg-surface-2 border border-border"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={spec.watermark.position}
                            onChange={(e) =>
                              setSpec((s) => ({
                                ...s,
                                watermark: {
                                  ...s.watermark,
                                  position: e.target.value as ImageOperationSpec['watermark']['position'],
                                },
                              }))
                            }
                            className="px-2 py-1.5 rounded bg-surface-2 border border-border"
                          >
                            <option value="bottom-right">Bottom Right</option>
                            <option value="bottom-left">Bottom Left</option>
                            <option value="top-right">Top Right</option>
                            <option value="top-left">Top Left</option>
                            <option value="center">Center</option>
                            <option value="tiled">Tiled Diagonal</option>
                          </select>
                          <label className="flex items-center gap-2">
                            <span className="text-fg-muted">Opacity</span>
                            <input
                              type="range"
                              min={0.1}
                              max={1}
                              step={0.05}
                              value={spec.watermark.opacity}
                              onChange={(e) =>
                                setSpec((s) => ({
                                  ...s,
                                  watermark: { ...s.watermark, opacity: Number(e.target.value) },
                                }))
                              }
                              className="flex-1"
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Irreversible Redaction */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold flex items-center gap-1.5 text-rose-400">
                        <Eraser className="w-3.5 h-3.5" />
                        Irreversible Redaction ({spec.redactRegions.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setInteractionMode(interactionMode === 'redact' ? 'pan' : 'redact')}
                        className={`px-2 py-1 rounded border cursor-pointer ${
                          interactionMode === 'redact' ? 'bg-rose-600 text-white border-rose-600' : 'bg-surface-2 border-border'
                        }`}
                      >
                        Draw Redact Region
                      </button>
                    </div>
                    <p className="text-[11px] text-fg-muted">
                      Exported copy permanently replaces sensitive pixels via pixelation, blur, or solid fill. Original file remains untouched.
                    </p>
                    {spec.redactRegions.map((reg, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 bg-surface-2 px-2 py-1 rounded border border-border">
                        <span className="tabular-nums">
                          #{idx + 1} ({reg.x},{reg.y}) {reg.width}×{reg.height}
                        </span>
                        <select
                          value={reg.mode}
                          onChange={(e) =>
                            setSpec((s) => ({
                              ...s,
                              redactRegions: s.redactRegions.map((r, i) =>
                                i === idx ? { ...r, mode: e.target.value as 'blur' | 'pixelate' | 'solid' } : r
                              ),
                            }))
                          }
                          className="px-1.5 py-0.5 rounded bg-surface-3 border border-border"
                        >
                          <option value="pixelate">Pixelate</option>
                          <option value="blur">Blur</option>
                          <option value="solid">Solid Fill</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setSpec((s) => ({
                              ...s,
                              redactRegions: s.redactRegions.filter((_, i) => i !== idx),
                            }))
                          }
                          className="text-rose-500 hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Border & Rounded Corners */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2">
                    <label className="flex items-center justify-between font-semibold cursor-pointer">
                      <span>Border / Padding / Rounded Corners</span>
                      <input
                        type="checkbox"
                        checked={Boolean(spec.border?.enabled)}
                        onChange={(e) =>
                          setSpec((s) => ({
                            ...s,
                            border: {
                              enabled: e.target.checked,
                              paddingPx: s.border?.paddingPx || 24,
                              color: s.border?.color || '#0f172a',
                              roundedRadiusPx: s.border?.roundedRadiusPx || 0,
                            },
                          }))
                        }
                      />
                    </label>
                    {spec.border?.enabled && (
                      <div className="grid grid-cols-3 gap-2">
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-fg-muted">Padding px</span>
                          <input
                            type="number"
                            value={spec.border.paddingPx}
                            onChange={(e) =>
                              setSpec((s) => ({
                                ...s,
                                border: { ...s.border!, paddingPx: Number(e.target.value) },
                              }))
                            }
                            className="w-full px-2 py-1 rounded bg-surface-2 border border-border"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-fg-muted">Radius px</span>
                          <input
                            type="number"
                            value={spec.border.roundedRadiusPx}
                            onChange={(e) =>
                              setSpec((s) => ({
                                ...s,
                                border: { ...s.border!, roundedRadiusPx: Number(e.target.value) },
                              }))
                            }
                            className="w-full px-2 py-1 rounded bg-surface-2 border border-border"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-fg-muted">Border Color</span>
                          <input
                            type="color"
                            value={spec.border.color}
                            onChange={(e) =>
                              setSpec((s) => ({
                                ...s,
                                border: { ...s.border!, color: e.target.value },
                              }))
                            }
                            className="w-full h-7 rounded bg-surface-2 border border-border"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {subTab === 'collage' && (
                <div className="space-y-3 text-xs">
                  <p className="text-fg-muted">
                    Combine all {imageItems.length} loaded workspace images into a grid collage or contact sheet, or split the active image into grid tiles.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="text-fg-muted">Mode</span>
                      <select
                        value={collageSpec.mode}
                        onChange={(e) =>
                          setCollageSpec((c) => ({ ...c, mode: e.target.value as ImageCollageSpec['mode'] }))
                        }
                        className="w-full px-2 py-1.5 rounded bg-surface-3 border border-border"
                      >
                        <option value="grid">Grid Collage</option>
                        <option value="contact_sheet">Contact Sheet (Labeled)</option>
                        <option value="split_tiles">Split Active Image into Tiles</option>
                        <option value="join_tiles">Join Loaded Images as Tiles</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-fg-muted">Columns</span>
                      <input
                        type="number"
                        min={1}
                        max={12}
                        value={collageSpec.columns}
                        onChange={(e) => setCollageSpec((c) => ({ ...c, columns: Number(e.target.value) }))}
                        className="w-full px-2 py-1.5 rounded bg-surface-3 border border-border"
                      />
                    </label>
                    {collageSpec.mode === 'split_tiles' && (
                      <label className="space-y-1">
                        <span className="text-fg-muted">Rows</span>
                        <input
                          type="number"
                          min={1}
                          max={12}
                          value={collageSpec.rows ?? 2}
                          onChange={(e) => setCollageSpec((c) => ({ ...c, rows: Number(e.target.value) }))}
                          className="w-full px-2 py-1.5 rounded bg-surface-3 border border-border"
                        />
                      </label>
                    )}
                    <label className="space-y-1">
                      <span className="text-fg-muted">Gap (px)</span>
                      <input
                        type="number"
                        min={0}
                        value={collageSpec.gapPx}
                        onChange={(e) => setCollageSpec((c) => ({ ...c, gapPx: Number(e.target.value) }))}
                        className="w-full px-2 py-1.5 rounded bg-surface-3 border border-border"
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => void enqueueCollage()}
                    className="w-full py-2 rounded-lg bg-accent text-accent-fg font-medium hover:bg-accent-hover cursor-pointer"
                  >
                    Export {collageSpec.mode.replace('_', ' ')}
                  </button>
                </div>
              )}

              {subTab === 'specialist' && (
                <div className="space-y-4 text-xs">
                  {/* Palette & Channel Stats */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2">
                    <div className="flex items-center justify-between font-semibold">
                      <span>Dominant Palette & Channel Stats</span>
                      <button type="button" onClick={() => void loadStatsAndCodes()} className="text-accent hover:underline cursor-pointer">
                        <RefreshCw className="w-3.5 h-3.5 inline mr-1" />
                        Refresh
                      </button>
                    </div>
                    {imageStats && (
                      <>
                        <div className="flex flex-wrap gap-1.5">
                          {imageStats.paletteHex.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => {
                                void window.morphe.copyText(hex);
                                showToast('info', `Copied ${hex}`);
                              }}
                              className="flex items-center gap-1 px-2 py-1 rounded bg-surface-2 border border-border font-mono text-[11px] cursor-pointer"
                            >
                              <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: hex }} />
                              {hex}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-4 gap-1 text-[10px] text-fg-muted pt-1">
                          {imageStats.channelStats.map((ch) => (
                            <div key={ch.channel} className="bg-surface-2 p-1.5 rounded border border-border">
                              <div className="font-semibold text-fg">{ch.channel}</div>
                              <div>Mean: {ch.mean}</div>
                              <div>Std: {ch.stdev}</div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>

                  {/* QR & Barcodes */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <QrCode className="w-3.5 h-3.5 text-accent" />
                      QR Code & Barcode Scanner
                    </div>
                    {barcodes && barcodes.length > 0 ? (
                      barcodes.map((b, i) => (
                        <div key={i} className="flex items-center justify-between gap-2 bg-surface-2 p-2 rounded border border-border">
                          <div className="min-w-0">
                            <span className="text-[10px] text-accent font-mono">{b.format}</span>
                            <div className="text-xs break-all text-fg">{b.text}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void window.morphe.copyText(b.text)}
                            className="px-2 py-1 rounded bg-surface-3 border border-border cursor-pointer"
                          >
                            Copy
                          </button>
                        </div>
                      ))
                    ) : (
                      <p className="text-fg-muted">No QR code or barcode detected in this image.</p>
                    )}
                  </div>

                  {/* Local OCR */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold flex items-center gap-1.5">
                        <ScanText className="w-3.5 h-3.5 text-accent" />
                        Local OCR Text Extraction (Tesseract)
                      </span>
                      <button
                        type="button"
                        disabled={ocrBusy}
                        onClick={() => void handleRunOcr()}
                        className="px-2.5 py-1 rounded bg-accent text-accent-fg font-medium hover:bg-accent-hover cursor-pointer disabled:opacity-50"
                      >
                        {ocrBusy ? 'Extracting...' : 'Extract Text'}
                      </button>
                    </div>
                    {ocrResult && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] text-fg-muted">
                          Confidence: {ocrResult.confidence}% • Words: {ocrResult.wordsCount}
                        </div>
                        <textarea
                          readOnly
                          rows={5}
                          value={ocrResult.text || '(No text detected)'}
                          className="w-full p-2 rounded bg-surface-2 border border-border font-mono text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => void window.morphe.copyText(ocrResult.text)}
                          className="px-2.5 py-1 rounded bg-surface-2 border border-border cursor-pointer"
                        >
                          Copy Extracted Text
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Live Validation Warnings/Errors */}
              {issues.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-border">
                  {issues.map((issue, i) => (
                    <div
                      key={i}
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
              )}
            </div>

            {/* Bottom Output & Execute Action Bar */}
            {subTab !== 'collage' && subTab !== 'specialist' && (
              <div className="p-3 border-t border-border bg-surface-1 space-y-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <FolderOutput className="w-3.5 h-3.5 text-fg-muted shrink-0" />
                  <input
                    value={outputDir}
                    onChange={(e) => setOutputDir(e.target.value)}
                    className="flex-1 px-2 py-1 rounded bg-surface-2 border border-border text-xs truncate"
                    aria-label="Output folder"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const dir = await window.morphe.pickFolder();
                      if (dir) setOutputDir(dir);
                    }}
                    className="px-2 py-1 rounded bg-surface-2 border border-border hover:bg-surface-3 cursor-pointer"
                  >
                    Browse
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-[11px] text-fg-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={overwrite}
                      onChange={(e) => setOverwrite(e.target.checked)}
                    />
                    Overwrite if exists (unsafe)
                  </label>

                  <div className="flex items-center gap-2">
                    {imageItems.length > 1 && (
                      <button
                        type="button"
                        disabled={hasBlockingError}
                        onClick={() => void enqueueImageTargets(imageItems)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-2 border border-border font-medium hover:bg-surface-3 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Process All ({imageItems.length})
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={hasBlockingError}
                      onClick={() => selectedProbe && void enqueueImageTargets([selectedProbe])}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent text-accent-fg font-medium hover:bg-accent-hover cursor-pointer disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Export Image
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
