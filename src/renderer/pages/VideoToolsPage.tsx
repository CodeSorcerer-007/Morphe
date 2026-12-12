import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  AudioLines,
  CheckCircle2,
  Combine,
  Film,
  FolderOutput,
  Play,
  Scissors,
  Sliders,
  Sparkles,
  Subtitles,
} from 'lucide-react';
import { estimateVideoSizeBytes, formatBytes, VIDEO_CONTAINER_MATRIX } from '@shared/formats';
import { createDefaultVideoOperation } from '@shared/presets';
import { validateVideoOperation } from '@shared/validation';
import type { VideoCodec, VideoContainer, VideoMergeSpec, VideoOperationSpec } from '@shared/types';
import { FileDropZone } from '../components/FileDropZone';
import { VideoPreviewPlayer } from '../components/VideoPreviewPlayer';
import { useAppStore } from '../store/appStore';

type VideoSubTab = 'transcode' | 'edit' | 'audio_subs' | 'enhance' | 'merge';

export function VideoToolsPage() {
  const {
    mediaItems,
    selectedMediaId,
    selectMedia,
    settings,
    capabilities,
    setRoute,
    showToast,
    importPaths,
    recordToolUsed,
  } = useAppStore();

  const videoItems = useMemo(() => mediaItems.filter((m) => m.kind === 'video'), [mediaItems]);
  const imageItems = useMemo(() => mediaItems.filter((m) => m.kind === 'image'), [mediaItems]);
  const selectedProbe = useMemo(
    () => videoItems.find((m) => m.id === selectedMediaId) ?? videoItems[0] ?? null,
    [videoItems, selectedMediaId]
  );

  const [subTab, setSubTab] = useState<VideoSubTab>('transcode');
  const [spec, setSpec] = useState<VideoOperationSpec>(() =>
    createDefaultVideoOperation({
      container: settings?.defaultVideoContainer ?? 'mp4',
      videoCodec: settings?.defaultVideoCodec ?? 'h264',
      crf: settings?.defaultVideoCrf ?? 22,
    })
  );
  const [mergeSpec, setMergeSpec] = useState<VideoMergeSpec>({
    kind: 'video_merge',
    mode: 'concat_clips',
    container: 'mp4',
    videoCodec: 'h264',
    normalize: true,
    targetWidth: 1920,
    targetHeight: 1080,
    targetFps: 30,
    slideDurationSec: 3,
    crf: 22,
  });
  const [outputDir, setOutputDir] = useState(settings?.defaultVideoOutputDir ?? '');
  const [overwrite, setOverwrite] = useState(false);

  useEffect(() => {
    if (settings?.defaultVideoOutputDir && !outputDir) {
      setOutputDir(settings.defaultVideoOutputDir);
    }
  }, [settings?.defaultVideoOutputDir, outputDir]);

  const issues = useMemo(
    () => validateVideoOperation(selectedProbe, spec, capabilities),
    [selectedProbe, spec, capabilities]
  );
  const hasBlockingError = issues.some((i) => i.level === 'error');

  const estimatedBytes = useMemo(() => {
    if (!selectedProbe?.durationSec) return null;
    if (spec.qualityMode === 'target_size' && spec.targetSizeMb) {
      return Math.round(spec.targetSizeMb * 1024 * 1024);
    }
    if (spec.qualityMode === 'bitrate' && spec.videoBitrateKbps) {
      const audioKbps = spec.audio.action === 'mute' ? 0 : spec.audio.bitrateKbps;
      return estimateVideoSizeBytes(selectedProbe.durationSec, spec.videoBitrateKbps, audioKbps);
    }
    return null;
  }, [selectedProbe?.durationSec, spec.qualityMode, spec.targetSizeMb, spec.videoBitrateKbps, spec.audio]);

  const availableEncodersForCodec = useMemo(() => {
    if (!capabilities) return [];
    if (spec.videoCodec === 'copy') return [];
    return capabilities.ffmpeg.videoEncoders.filter((e) => e.codec === spec.videoCodec);
  }, [capabilities, spec.videoCodec]);

  const resolveOutputExtension = () => {
    if (spec.audio.action === 'extract') {
      return `.${spec.audio.extractFormat ?? 'mp3'}`;
    }
    if (spec.subtitles.action === 'extract') return '.srt';
    return `.${spec.container}`;
  };

  const enqueueVideoTargets = async (targets: typeof videoItems) => {
    if (targets.length === 0) return;
    const batchId = targets.length > 1 ? `batch_${Date.now()}` : undefined;
    const outDir = outputDir || settings?.defaultVideoOutputDir || '';
    const ext = resolveOutputExtension();

    await window.morphe.enqueueBatch(
      targets.map((item, idx) => ({
        batchId,
        title: `${item.fileName} → ${spec.audio.action === 'extract' ? `Audio (${ext})` : `${spec.container.toUpperCase()} (${spec.videoCodec})`}`,
        inputPath: item.filePath,
        outputDir: outDir,
        targetExt: ext,
        seqIndex: idx + 1,
        width: item.width,
        height: item.height,
        codec: spec.videoCodec,
        overwrite,
        inputSizeBytes: item.sizeBytes,
        operation: spec,
      }))
    );
    recordToolUsed(`video-${subTab}`);
    showToast('success', `Queued ${targets.length} video job(s).`);
    setRoute('queue');
  };

  const handleMergeOrSlideshow = async () => {
    const inputs = mergeSpec.mode === 'concat_clips' ? videoItems : imageItems;
    if (inputs.length < 2) {
      showToast('warning', `Load at least 2 ${mergeSpec.mode === 'concat_clips' ? 'videos' : 'images'} into workspace first.`);
      return;
    }
    await window.morphe.enqueueJob({
      title: `${mergeSpec.mode === 'concat_clips' ? 'Merge' : 'Slideshow'} (${inputs.length} files)`,
      inputPath: inputs[0]!.filePath,
      inputPaths: inputs.map((m) => m.filePath),
      outputDir: outputDir || settings?.defaultVideoOutputDir || '',
      targetExt: `.${mergeSpec.container}`,
      overwrite,
      inputSizeBytes: inputs.reduce((a, b) => a + b.sizeBytes, 0),
      operation: mergeSpec,
    });
    showToast('success', 'Queued merge / slideshow job.');
    setRoute('queue');
  };

  const handleExtractFrame = async (timeSec: number) => {
    if (!selectedProbe) return;
    const savePath = await window.morphe.saveFileDialog(
      `${selectedProbe.fileName.replace(/\.[^.]+$/, '')}_frame_${Math.round(timeSec * 10)}.png`,
      [{ name: 'PNG Image', extensions: ['png'] }]
    );
    if (!savePath) return;

    const op = createDefaultVideoOperation({ extractFrameAtSec: timeSec, extractFrameFormat: 'png' });
    await window.morphe.enqueueJob({
      title: `Extract frame @ ${timeSec.toFixed(1)}s`,
      inputPath: selectedProbe.filePath,
      outputDir: savePath.replace(/[\\/][^\\/]+$/, ''),
      outputFileNameOverride: savePath.split(/[\\/]/).pop(),
      targetExt: '.png',
      overwrite: true,
      inputSizeBytes: selectedProbe.sizeBytes,
      operation: op,
    });
    showToast('success', 'Frame extraction queued.');
    void importPaths([savePath], false);
  };

  const containerInfo = VIDEO_CONTAINER_MATRIX[spec.container];

  const tabs: Array<{ id: VideoSubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'transcode', label: 'Compress & Transcode', icon: Sliders },
    { id: 'edit', label: 'Trim, Split & Transform', icon: Scissors },
    { id: 'audio_subs', label: 'Audio & Subtitles', icon: AudioLines },
    { id: 'enhance', label: 'Enhance & AI', icon: Sparkles },
    { id: 'merge', label: 'Merge & Slideshow', icon: Combine },
  ];

  return (
    <div className="p-4 h-full flex flex-col gap-3 max-w-[1600px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FileDropZone mode="video" compact />
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setSpec((s) => ({ ...s, mode: s.mode === 'simple' ? 'advanced' : 'simple' }))}
            className="px-2.5 py-1.5 rounded-md bg-surface-2 border border-border hover:bg-surface-3 cursor-pointer"
          >
            Mode: <strong className="text-accent capitalize">{spec.mode}</strong>
          </button>
          {videoItems.length > 0 && (
            <select
              value={selectedProbe?.id ?? ''}
              onChange={(e) => selectMedia(e.target.value)}
              className="px-2.5 py-1.5 rounded-md bg-surface-2 border border-border max-w-[260px]"
              aria-label="Select active video"
            >
              {videoItems.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fileName} ({m.width ?? '?'}×{m.height ?? '?'})
                </option>
              ))}
            </select>
          )}
        </div>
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
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                active ? 'bg-accent text-accent-fg' : 'bg-surface-2 border border-border text-fg-muted hover:text-fg'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {!selectedProbe && subTab !== 'merge' ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="max-w-md w-full">
            <FileDropZone mode="video" />
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Video Scrubber + Stream Map */}
          <div className="lg:col-span-7 flex flex-col gap-3 min-h-0 overflow-y-auto">
            {selectedProbe ? (
              <>
                <VideoPreviewPlayer
                  probe={selectedProbe}
                  onSetTrimStart={(sec) =>
                    setSpec((s) => ({
                      ...s,
                      trim: { enabled: true, startSec: sec, endSec: s.trim?.endSec, mode: s.trim?.mode ?? 'reencode_accurate' },
                    }))
                  }
                  onSetTrimEnd={(sec) =>
                    setSpec((s) => ({
                      ...s,
                      trim: { enabled: true, startSec: s.trim?.startSec ?? 0, endSec: sec, mode: s.trim?.mode ?? 'reencode_accurate' },
                    }))
                  }
                  onExtractFrame={(sec) => void handleExtractFrame(sec)}
                />

                {/* Advanced Stream Map */}
                {spec.mode === 'advanced' && (
                  <div className="rounded-xl bg-surface-2 border border-border p-3 text-xs space-y-2">
                    <div className="font-semibold flex items-center justify-between">
                      <span>Source Stream Map ({selectedProbe.streams.length} streams)</span>
                      <span className="text-fg-muted">{selectedProbe.chapters.length} chapter(s)</span>
                    </div>
                    <div className="space-y-1">
                      {selectedProbe.streams.map((st) => (
                        <div key={st.index} className="flex items-center justify-between bg-surface-3 px-2.5 py-1.5 rounded border border-border tabular-nums">
                          <span>
                            #{st.index} <strong>{st.type.toUpperCase()}</strong> • {st.codec}
                            {st.language ? ` [${st.language}]` : ''}
                          </span>
                          <span className="text-fg-muted">
                            {st.width && st.height ? `${st.width}×${st.height} ${st.frameRate ?? ''}fps` : st.sampleRate ? `${st.channels}ch ${st.sampleRate}Hz` : st.title ?? ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-xl bg-surface-2 border border-border p-6 text-center text-xs text-fg-muted">
                Merge clips or build a slideshow from your loaded workspace videos ({videoItems.length}) or images ({imageItems.length}).
              </div>
            )}
          </div>

          {/* Right: Video Operation Controls */}
          <div className="lg:col-span-5 flex flex-col rounded-xl bg-surface-2 border border-border overflow-hidden">
            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {subTab === 'transcode' && (
                <div className="space-y-3">
                  {/* Smart Compress */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2">
                    <label className="flex items-center justify-between font-semibold cursor-pointer">
                      <span>Smart Compression Recommendation</span>
                      <input
                        type="checkbox"
                        checked={spec.smartCompress}
                        onChange={(e) => setSpec((s) => ({ ...s, smartCompress: e.target.checked }))}
                      />
                    </label>
                    {spec.smartCompress && (
                      <select
                        value={spec.smartGoal ?? 'web'}
                        onChange={(e) =>
                          setSpec((s) => ({ ...s, smartGoal: e.target.value as VideoOperationSpec['smartGoal'] }))
                        }
                        className="w-full px-2 py-1.5 rounded bg-surface-2 border border-border"
                      >
                        <option value="web">Web Upload (H.264 CRF 22 MP4)</option>
                        <option value="messaging">Messaging (720p CRF 26 MP4)</option>
                        <option value="email">Email Compact (720p CRF 28 MP4)</option>
                        <option value="social">Social Media (1080p cap CRF 22)</option>
                        <option value="high_quality">High Quality (CRF 18 MP4)</option>
                        <option value="archive">Master Archive (H.265 CRF 19 MKV)</option>
                      </select>
                    )}
                  </div>

                  {/* Container vs Video Codec */}
                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="text-fg-muted font-medium">Container Format</span>
                      <select
                        value={spec.container}
                        onChange={(e) => {
                          const c = e.target.value as VideoContainer;
                          const allowed = VIDEO_CONTAINER_MATRIX[c].supportedVideoCodecs;
                          setSpec((s) => ({
                            ...s,
                            container: c,
                            videoCodec: allowed.includes(s.videoCodec) ? s.videoCodec : allowed[0]!,
                          }));
                        }}
                        className="w-full px-2 py-1.5 rounded bg-surface-3 border border-border"
                      >
                        <option value="mp4">MP4 (.mp4)</option>
                        <option value="mkv">Matroska (.mkv)</option>
                        <option value="mov">QuickTime (.mov)</option>
                        <option value="webm">WebM (.webm)</option>
                        <option value="avi">AVI (.avi)</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-fg-muted font-medium">Video Codec</span>
                      <select
                        value={spec.videoCodec}
                        onChange={(e) =>
                          setSpec((s) => ({ ...s, videoCodec: e.target.value as VideoCodec, encoderId: undefined }))
                        }
                        className="w-full px-2 py-1.5 rounded bg-surface-3 border border-border"
                      >
                        {containerInfo.supportedVideoCodecs.map((vc) => (
                          <option key={vc} value={vc}>
                            {vc === 'copy' ? 'Stream Copy (No Re-encode)' : vc.toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {spec.videoCodec !== 'copy' && (
                    <label className="block space-y-1">
                      <span className="text-fg-muted font-medium">Encoder Backend (Hardware / Software)</span>
                      <select
                        value={spec.encoderId ?? ''}
                        onChange={(e) =>
                          setSpec((s) => ({ ...s, encoderId: e.target.value || undefined }))
                        }
                        className="w-full px-2 py-1.5 rounded bg-surface-3 border border-border"
                      >
                        <option value="">Automatic (Uses Settings HW Preference)</option>
                        {availableEncodersForCodec.map((enc) => (
                          <option key={enc.id} value={enc.id}>
                            {enc.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {/* Quality Mode */}
                  {spec.videoCodec !== 'copy' && (
                    <div className="space-y-2.5 rounded-lg bg-surface-3 border border-border p-3">
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            ['crf', 'Quality (CRF)'],
                            ['bitrate', 'Bitrate (kbps)'],
                            ['target_size', 'Target MB'],
                          ] as const
                        ).map(([mode, lbl]) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setSpec((s) => ({ ...s, qualityMode: mode }))}
                            className={`py-1 rounded border cursor-pointer ${
                              spec.qualityMode === mode
                                ? 'bg-accent text-white border-accent'
                                : 'bg-surface-2 border-border text-fg-muted'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>

                      {spec.qualityMode === 'crf' && (
                        <label className="block space-y-1">
                          <div className="flex justify-between">
                            <span>CRF: {spec.crf} (lower = higher quality)</span>
                          </div>
                          <input
                            type="range"
                            min={12}
                            max={40}
                            value={spec.crf}
                            onChange={(e) => setSpec((s) => ({ ...s, crf: Number(e.target.value) }))}
                            className="w-full accent-blue-500"
                          />
                        </label>
                      )}

                      {spec.qualityMode === 'bitrate' && (
                        <input
                          type="number"
                          placeholder="Video Bitrate (kbps), e.g. 3500"
                          value={spec.videoBitrateKbps ?? 3500}
                          onChange={(e) =>
                            setSpec((s) => ({ ...s, videoBitrateKbps: Number(e.target.value) }))
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-surface-2 border border-border"
                        />
                      )}

                      {spec.qualityMode === 'target_size' && (
                        <input
                          type="number"
                          placeholder="Target output size (MB)"
                          value={spec.targetSizeMb ?? 25}
                          onChange={(e) =>
                            setSpec((s) => ({ ...s, targetSizeMb: Number(e.target.value) }))
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-surface-2 border border-border"
                        />
                      )}

                      {spec.mode === 'advanced' && spec.qualityMode !== 'crf' && (
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={spec.twoPass}
                            onChange={(e) => setSpec((s) => ({ ...s, twoPass: e.target.checked }))}
                          />
                          <span>Two-pass software encoding (accurate bitrate distribution)</span>
                        </label>
                      )}

                      {estimatedBytes !== null && (
                        <div className="text-[11px] text-fg-muted tabular-nums">
                          Estimated output size: <strong className="text-fg">~{formatBytes(estimatedBytes)}</strong>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Resolution & FPS */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg bg-surface-3 border border-border p-2.5 space-y-2">
                      <label className="flex items-center justify-between font-medium cursor-pointer">
                        <span>Scale Video</span>
                        <input
                          type="checkbox"
                          checked={Boolean(spec.scale?.enabled)}
                          onChange={(e) =>
                            setSpec((s) => ({
                              ...s,
                              scale: { ...s.scale!, enabled: e.target.checked },
                            }))
                          }
                        />
                      </label>
                      {spec.scale?.enabled && (
                        <select
                          value={`${spec.scale.width ?? 1920}x${spec.scale.height ?? 1080}`}
                          onChange={(e) => {
                            const [w, h] = e.target.value.split('x').map(Number);
                            setSpec((s) => ({
                              ...s,
                              scale: { ...s.scale!, width: w, height: h },
                            }));
                          }}
                          className="w-full px-2 py-1 rounded bg-surface-2 border border-border"
                        >
                          <option value="3840x2160">4K (3840×2160)</option>
                          <option value="1920x1080">1080p (1920×1080)</option>
                          <option value="1280x720">720p (1280×720)</option>
                          <option value="854x480">480p (854×480)</option>
                        </select>
                      )}
                    </div>

                    <div className="rounded-lg bg-surface-3 border border-border p-2.5 space-y-2">
                      <label className="flex items-center justify-between font-medium cursor-pointer">
                        <span>FPS / CFR</span>
                        <input
                          type="checkbox"
                          checked={Boolean(spec.fps?.enabled)}
                          onChange={(e) =>
                            setSpec((s) => ({
                              ...s,
                              fps: { enabled: e.target.checked, value: s.fps?.value ?? 30, cfr: true },
                            }))
                          }
                        />
                      </label>
                      {spec.fps?.enabled && (
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            value={spec.fps.value}
                            onChange={(e) =>
                              setSpec((s) => ({ ...s, fps: { ...s.fps!, value: Number(e.target.value) } }))
                            }
                            className="w-16 px-2 py-1 rounded bg-surface-2 border border-border"
                          />
                          <label className="flex items-center gap-1 text-[11px]">
                            <input
                              type="checkbox"
                              checked={spec.fps.cfr}
                              onChange={(e) =>
                                setSpec((s) => ({ ...s, fps: { ...s.fps!, cfr: e.target.checked } }))
                              }
                            />
                            Force CFR
                          </label>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {subTab === 'edit' && (
                <div className="space-y-3">
                  {/* Trim */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2.5">
                    <label className="flex items-center justify-between font-semibold cursor-pointer">
                      <span>Trim / Cut Video</span>
                      <input
                        type="checkbox"
                        checked={Boolean(spec.trim?.enabled)}
                        onChange={(e) =>
                          setSpec((s) => ({
                            ...s,
                            trim: { ...s.trim!, enabled: e.target.checked },
                          }))
                        }
                      />
                    </label>
                    {spec.trim?.enabled && (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <label className="space-y-1">
                            <span className="text-fg-muted">Start (sec)</span>
                            <input
                              type="number"
                              step={0.1}
                              value={spec.trim.startSec}
                              onChange={(e) =>
                                setSpec((s) => ({
                                  ...s,
                                  trim: { ...s.trim!, startSec: Number(e.target.value) },
                                }))
                              }
                              className="w-full px-2 py-1 rounded bg-surface-2 border border-border"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-fg-muted">End (sec, optional)</span>
                            <input
                              type="number"
                              step={0.1}
                              value={spec.trim.endSec ?? ''}
                              onChange={(e) =>
                                setSpec((s) => ({
                                  ...s,
                                  trim: {
                                    ...s.trim!,
                                    endSec: e.target.value ? Number(e.target.value) : undefined,
                                  },
                                }))
                              }
                              className="w-full px-2 py-1 rounded bg-surface-2 border border-border"
                            />
                          </label>
                        </div>
                        <select
                          value={spec.trim.mode}
                          onChange={(e) =>
                            setSpec((s) => ({
                              ...s,
                              trim: { ...s.trim!, mode: e.target.value as 'stream_copy' | 'reencode_accurate' },
                            }))
                          }
                          className="w-full px-2 py-1.5 rounded bg-surface-2 border border-border"
                        >
                          <option value="reencode_accurate">Frame-Accurate Cut (Re-encode)</option>
                          <option value="stream_copy">Fast Keyframe Cut (Stream Copy, Lossless)</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Split into segments */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2">
                    <label className="flex items-center justify-between font-semibold cursor-pointer">
                      <span>Split Into Equal Segments</span>
                      <input
                        type="checkbox"
                        checked={Boolean(spec.split?.enabled)}
                        onChange={(e) =>
                          setSpec((s) => ({
                            ...s,
                            split: { enabled: e.target.checked, segmentDurationSec: s.split?.segmentDurationSec ?? 30 },
                          }))
                        }
                      />
                    </label>
                    {spec.split?.enabled && (
                      <label className="block space-y-1">
                        <span className="text-fg-muted">Segment Duration (seconds)</span>
                        <input
                          type="number"
                          min={1}
                          value={spec.split.segmentDurationSec}
                          onChange={(e) =>
                            setSpec((s) => ({
                              ...s,
                              split: { ...s.split!, segmentDurationSec: Number(e.target.value) },
                            }))
                          }
                          className="w-full px-2 py-1 rounded bg-surface-2 border border-border"
                        />
                      </label>
                    )}
                  </div>

                  {/* Speed, Reverse, Rotate */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="text-fg-muted">Playback Speed ({spec.speedFactor ?? 1}×)</span>
                        <input
                          type="number"
                          step={0.25}
                          min={0.25}
                          max={8}
                          value={spec.speedFactor ?? 1}
                          onChange={(e) => setSpec((s) => ({ ...s, speedFactor: Number(e.target.value) }))}
                          className="w-full px-2 py-1 rounded bg-surface-2 border border-border"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-fg-muted">Rotate</span>
                        <select
                          value={spec.rotateDeg ?? 0}
                          onChange={(e) =>
                            setSpec((s) => ({ ...s, rotateDeg: Number(e.target.value) as 0 | 90 | 180 | 270 }))
                          }
                          className="w-full px-2 py-1.5 rounded bg-surface-2 border border-border"
                        >
                          <option value={0}>0°</option>
                          <option value={90}>90° CW</option>
                          <option value={180}>180°</option>
                          <option value={270}>270° CW</option>
                        </select>
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(spec.flipH)}
                          onChange={(e) => setSpec((s) => ({ ...s, flipH: e.target.checked }))}
                        />
                        Flip Horizontal
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(spec.flipV)}
                          onChange={(e) => setSpec((s) => ({ ...s, flipV: e.target.checked }))}
                        />
                        Flip Vertical
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(spec.reverse)}
                          onChange={(e) => setSpec((s) => ({ ...s, reverse: e.target.checked }))}
                        />
                        Reverse Video & Audio
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {subTab === 'audio_subs' && (
                <div className="space-y-3">
                  {/* Audio */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2.5">
                    <div className="font-semibold">Audio Track Processing</div>
                    <select
                      value={spec.audio.action}
                      onChange={(e) =>
                        setSpec((s) => ({
                          ...s,
                          audio: { ...s.audio, action: e.target.value as VideoOperationSpec['audio']['action'] },
                        }))
                      }
                      className="w-full px-2 py-1.5 rounded bg-surface-2 border border-border"
                    >
                      <option value="encode">Re-encode Audio</option>
                      <option value="copy">Copy Audio Stream (Passthrough)</option>
                      <option value="extract">Extract Audio Only (MP3 / AAC / FLAC / WAV)</option>
                      <option value="mute">Remove / Mute Audio</option>
                      <option value="replace">Replace Audio Track with External File</option>
                    </select>

                    {spec.audio.action === 'extract' && (
                      <select
                        value={spec.audio.extractFormat ?? 'mp3'}
                        onChange={(e) =>
                          setSpec((s) => ({
                            ...s,
                            audio: { ...s.audio, extractFormat: e.target.value as VideoOperationSpec['audio']['extractFormat'] },
                          }))
                        }
                        className="w-full px-2 py-1.5 rounded bg-surface-2 border border-border"
                      >
                        <option value="mp3">MP3 (.mp3)</option>
                        <option value="aac">AAC (.aac)</option>
                        <option value="flac">FLAC Lossless (.flac)</option>
                        <option value="wav">WAV PCM (.wav)</option>
                        <option value="opus">Opus (.opus)</option>
                      </select>
                    )}

                    {spec.audio.action === 'replace' && (
                      <div className="flex gap-2">
                        <input
                          readOnly
                          value={spec.audio.replaceAudioPath ?? ''}
                          placeholder="Choose replacement audio file..."
                          className="flex-1 px-2 py-1 rounded bg-surface-2 border border-border"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const f = await window.morphe.pickFiles('audio');
                            if (f[0]) setSpec((s) => ({ ...s, audio: { ...s.audio, replaceAudioPath: f[0] } }));
                          }}
                          className="px-2 py-1 rounded bg-surface-2 border border-border cursor-pointer"
                        >
                          Browse
                        </button>
                      </div>
                    )}

                    {(spec.audio.action === 'encode' || spec.audio.action === 'extract') && (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <label className="space-y-0.5">
                            <span className="text-fg-muted">Bitrate (kbps)</span>
                            <input
                              type="number"
                              value={spec.audio.bitrateKbps}
                              onChange={(e) =>
                                setSpec((s) => ({
                                  ...s,
                                  audio: { ...s.audio, bitrateKbps: Number(e.target.value) },
                                }))
                              }
                              className="w-full px-2 py-1 rounded bg-surface-2 border border-border"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-fg-muted">Volume Gain (dB)</span>
                            <input
                              type="number"
                              step={1}
                              value={spec.audio.volumeDb ?? 0}
                              onChange={(e) =>
                                setSpec((s) => ({
                                  ...s,
                                  audio: { ...s.audio, volumeDb: Number(e.target.value) },
                                }))
                              }
                              className="w-full px-2 py-1 rounded bg-surface-2 border border-border"
                            />
                          </label>
                        </div>
                        <div className="flex flex-wrap gap-3">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(spec.audio.loudnorm)}
                              onChange={(e) =>
                                setSpec((s) => ({ ...s, audio: { ...s.audio, loudnorm: e.target.checked } }))
                              }
                            />
                            Normalize Loudness (EBU R128)
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(spec.audio.denoise)}
                              onChange={(e) =>
                                setSpec((s) => ({ ...s, audio: { ...s.audio, denoise: e.target.checked } }))
                              }
                            />
                            FFT Audio Denoise
                          </label>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Subtitles */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2.5">
                    <div className="font-semibold flex items-center gap-1.5">
                      <Subtitles className="w-3.5 h-3.5 text-accent" />
                      Subtitles & Chapters
                    </div>
                    <select
                      value={spec.subtitles.action}
                      onChange={(e) =>
                        setSpec((s) => ({
                          ...s,
                          subtitles: { ...s.subtitles, action: e.target.value as VideoOperationSpec['subtitles']['action'] },
                        }))
                      }
                      className="w-full px-2 py-1.5 rounded bg-surface-2 border border-border"
                    >
                      <option value="keep">Keep Embedded Subtitles</option>
                      <option value="strip">Strip Subtitles</option>
                      <option value="extract">Extract Embedded Subtitles to .srt</option>
                      <option value="add_mux">Mux External .srt Track</option>
                      <option value="burn_in">Burn Subtitles into Video Pixels</option>
                    </select>

                    {(spec.subtitles.action === 'add_mux' || spec.subtitles.action === 'burn_in') && (
                      <div className="flex gap-2">
                        <input
                          readOnly
                          value={spec.subtitles.externalSrtPath ?? ''}
                          placeholder="Select .srt / .ass subtitle file..."
                          className="flex-1 px-2 py-1 rounded bg-surface-2 border border-border"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const f = await window.morphe.pickFiles('subtitle');
                            if (f[0]) setSpec((s) => ({ ...s, subtitles: { ...s.subtitles, externalSrtPath: f[0] } }));
                          }}
                          className="px-2 py-1 rounded bg-surface-2 border border-border cursor-pointer"
                        >
                          Browse
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {subTab === 'enhance' && (
                <div className="space-y-3">
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2">
                    <div className="font-semibold">Conventional Video Enhancement</div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={spec.enhance.stabilize}
                          onChange={(e) =>
                            setSpec((s) => ({ ...s, enhance: { ...s.enhance, stabilize: e.target.checked } }))
                          }
                        />
                        2-Pass Stabilization (vidstab)
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={spec.enhance.deinterlace}
                          onChange={(e) =>
                            setSpec((s) => ({ ...s, enhance: { ...s.enhance, deinterlace: e.target.checked } }))
                          }
                        />
                        Deinterlace (YADIF)
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={spec.enhance.deblock}
                          onChange={(e) =>
                            setSpec((s) => ({ ...s, enhance: { ...s.enhance, deblock: e.target.checked } }))
                          }
                        />
                        Deblock Artifacts
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={spec.enhance.deband}
                          onChange={(e) =>
                            setSpec((s) => ({ ...s, enhance: { ...s.enhance, deband: e.target.checked } }))
                          }
                        />
                        Deband Gradients
                      </label>
                    </div>
                    <label className="block space-y-1 pt-1">
                      <span className="text-fg-muted">Denoise Strength: {spec.enhance.denoise}</span>
                      <input
                        type="range"
                        min={0}
                        max={10}
                        value={spec.enhance.denoise}
                        onChange={(e) =>
                          setSpec((s) => ({ ...s, enhance: { ...s.enhance, denoise: Number(e.target.value) } }))
                        }
                        className="w-full"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-fg-muted">Sharpen Strength: {spec.enhance.sharpen}</span>
                      <input
                        type="range"
                        min={0}
                        max={5}
                        step={0.5}
                        value={spec.enhance.sharpen}
                        onChange={(e) =>
                          setSpec((s) => ({ ...s, enhance: { ...s.enhance, sharpen: Number(e.target.value) } }))
                        }
                        className="w-full"
                      />
                    </label>
                  </div>

                  {/* Preview segment before full export */}
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2">
                    <label className="block space-y-1">
                      <span className="text-fg-muted font-medium">Test Preview Segment Duration (sec, optional)</span>
                      <input
                        type="number"
                        min={0}
                        placeholder="0 = full video, e.g. 5 = export first 5s only"
                        value={spec.previewSegmentSec ?? ''}
                        onChange={(e) =>
                          setSpec((s) => ({
                            ...s,
                            previewSegmentSec: e.target.value ? Number(e.target.value) : undefined,
                          }))
                        }
                        className="w-full px-2 py-1.5 rounded bg-surface-2 border border-border"
                      />
                    </label>

                    <label className="flex items-center justify-between font-medium pt-2 border-t border-border cursor-pointer">
                      <span>Opt-in Local AI Frame Upscale (2×)</span>
                      <input
                        type="checkbox"
                        checked={Boolean(spec.ai?.enabled)}
                        onChange={(e) =>
                          setSpec((s) => ({
                            ...s,
                            ai: {
                              enabled: e.target.checked,
                              task: 'upscale',
                              scaleFactor: 2,
                              previewDurationSec: s.previewSegmentSec || 4,
                            },
                          }))
                        }
                      />
                    </label>
                    {spec.ai?.enabled && (
                      <p className="text-[11px] text-amber-500">
                        Frame-by-frame ONNX AI video upscaling is compute- and disk-intensive. Test a short preview segment (e.g. 4s) before running a full clip.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {subTab === 'merge' && (
                <div className="space-y-3">
                  <div className="rounded-lg bg-surface-3 border border-border p-3 space-y-2.5">
                    <div className="font-semibold flex items-center gap-1.5">
                      <Film className="w-4 h-4 text-accent" />
                      Merge Video Clips / Create Image Slideshow
                    </div>
                    <select
                      value={mergeSpec.mode}
                      onChange={(e) =>
                        setMergeSpec((m) => ({ ...m, mode: e.target.value as VideoMergeSpec['mode'] }))
                      }
                      className="w-full px-2 py-1.5 rounded bg-surface-2 border border-border"
                    >
                      <option value="concat_clips">Merge Loaded Video Clips ({videoItems.length})</option>
                      <option value="slideshow">Create Slideshow from Loaded Images ({imageItems.length})</option>
                      <option value="image_sequence">Rebuild Video from Image Sequence ({imageItems.length})</option>
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="text-fg-muted">Target Width</span>
                        <input
                          type="number"
                          value={mergeSpec.targetWidth ?? 1920}
                          onChange={(e) => setMergeSpec((m) => ({ ...m, targetWidth: Number(e.target.value) }))}
                          className="w-full px-2 py-1 rounded bg-surface-2 border border-border"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-fg-muted">Target Height</span>
                        <input
                          type="number"
                          value={mergeSpec.targetHeight ?? 1080}
                          onChange={(e) => setMergeSpec((m) => ({ ...m, targetHeight: Number(e.target.value) }))}
                          className="w-full px-2 py-1 rounded bg-surface-2 border border-border"
                        />
                      </label>
                    </div>
                    {mergeSpec.mode === 'slideshow' && (
                      <label className="block space-y-1">
                        <span className="text-fg-muted">Seconds per Slide</span>
                        <input
                          type="number"
                          min={0.5}
                          step={0.5}
                          value={mergeSpec.slideDurationSec ?? 3}
                          onChange={(e) => setMergeSpec((m) => ({ ...m, slideDurationSec: Number(e.target.value) }))}
                          className="w-full px-2 py-1 rounded bg-surface-2 border border-border"
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleMergeOrSlideshow()}
                      className="w-full py-2 rounded-lg bg-accent text-accent-fg font-medium hover:bg-accent-hover cursor-pointer"
                    >
                      Queue {mergeSpec.mode === 'concat_clips' ? 'Merged Video' : 'Slideshow Video'}
                    </button>
                  </div>
                </div>
              )}

              {/* Validation Issues */}
              {issues.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-border">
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
              )}
            </div>

            {subTab !== 'merge' && (
              <div className="p-3 border-t border-border bg-surface-1 space-y-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <FolderOutput className="w-3.5 h-3.5 text-fg-muted shrink-0" />
                  <input
                    value={outputDir}
                    onChange={(e) => setOutputDir(e.target.value)}
                    className="flex-1 px-2 py-1 rounded bg-surface-2 border border-border truncate"
                    aria-label="Video output directory"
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

                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-[11px] text-fg-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={overwrite}
                      onChange={(e) => setOverwrite(e.target.checked)}
                    />
                    Overwrite if exists
                  </label>
                  <div className="flex items-center gap-2">
                    {videoItems.length > 1 && (
                      <button
                        type="button"
                        disabled={hasBlockingError}
                        onClick={() => void enqueueVideoTargets(videoItems)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-2 border border-border font-medium hover:bg-surface-3 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Process All ({videoItems.length})
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={hasBlockingError || !selectedProbe}
                      onClick={() => selectedProbe && void enqueueVideoTargets([selectedProbe])}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent text-accent-fg font-medium hover:bg-accent-hover cursor-pointer disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Export Video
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
