import React, { useEffect, useRef, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, Pause, Play, Scissors } from 'lucide-react';
import type { MediaProbe } from '@shared/types';
import { formatBytes, formatDuration } from '@shared/formats';

interface VideoPreviewPlayerProps {
  probe: MediaProbe;
  onSetTrimStart?: (sec: number) => void;
  onSetTrimEnd?: (sec: number) => void;
  onExtractFrame?: (sec: number) => void;
}

export function VideoPreviewPlayer({
  probe,
  onSetTrimStart,
  onSetTrimEnd,
  onExtractFrame,
}: VideoPreviewPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [previewInfo, setPreviewInfo] = useState<{ url: string; isProxy: boolean; note?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(probe.durationSec ?? 0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(probe.durationSec ?? 0);

    window.morphe
      .prepareVideoPreview(probe.filePath)
      .then((res) => {
        if (active) setPreviewInfo(res);
      })
      .catch((err) => {
        if (active) setErrorMsg(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [probe.filePath, probe.durationSec]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
    } else {
      v.pause();
    }
  };

  const stepFrame = (direction: -1 | 1) => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    const fps = probe.frameRate && probe.frameRate > 0 ? probe.frameRate : 30;
    const nextTime = Math.max(0, Math.min(duration || v.duration || 0, v.currentTime + direction * (1 / fps)));
    v.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const seekTo = (sec: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = sec;
    setCurrentTime(sec);
  };

  return (
    <div className="flex flex-col bg-surface-2 rounded-xl border border-border overflow-hidden">
      <div className="relative bg-black flex items-center justify-center min-h-[260px] max-h-[380px]">
        {loading && <div className="text-xs text-slate-300">Preparing video preview...</div>}
        {errorMsg && <div className="text-xs text-rose-400 px-4 text-center">{errorMsg}</div>}
        {!loading && previewInfo && (
          <video
            ref={videoRef}
            src={previewInfo.url}
            className="w-full max-h-[360px] object-contain"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setDuration(d);
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onError={() => setErrorMsg('Chromium preview decoder could not play this stream directly.')}
          />
        )}

        {previewInfo?.isProxy && (
          <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded bg-amber-500/90 text-black text-[11px] font-medium">
            {previewInfo.note}
          </div>
        )}
      </div>

      {/* Scrub & frame transport bar */}
      <div className="px-3 py-2.5 bg-surface-1 border-t border-border space-y-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={togglePlay}
            className="p-1.5 rounded-md bg-accent text-accent-fg hover:bg-accent-hover cursor-pointer"
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => stepFrame(-1)}
            className="p-1.5 rounded-md bg-surface-2 border border-border hover:bg-surface-3 cursor-pointer"
            title="Step back 1 frame"
            aria-label="Step back 1 frame"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => stepFrame(1)}
            className="p-1.5 rounded-md bg-surface-2 border border-border hover:bg-surface-3 cursor-pointer"
            title="Step forward 1 frame"
            aria-label="Step forward 1 frame"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <input
            type="range"
            min={0}
            max={Math.max(0.1, duration || 1)}
            step={0.05}
            value={Math.min(currentTime, duration || currentTime)}
            onChange={(e) => seekTo(Number(e.target.value))}
            className="flex-1 accent-blue-500 cursor-pointer"
            aria-label="Video timeline"
          />

          <span className="text-xs font-mono tabular-nums text-fg min-w-[110px] text-right">
            {formatDuration(currentTime)} / {formatDuration(duration || probe.durationSec)}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-muted">
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            <span className="text-fg font-medium">{probe.fileName}</span>
            <span>
              {probe.width ?? '?'}×{probe.height ?? '?'}
            </span>
            <span>{probe.videoCodec?.toUpperCase() ?? '—'}</span>
            <span>{probe.audioCodec?.toUpperCase() ?? 'No audio'}</span>
            <span>{probe.frameRate ? `${probe.frameRate} fps` : '—'}</span>
            <span>{formatBytes(probe.sizeBytes)}</span>
          </div>

          <div className="flex items-center gap-1.5">
            {onSetTrimStart && (
              <button
                type="button"
                onClick={() => onSetTrimStart(Math.round(currentTime * 100) / 100)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface-2 border border-border text-fg hover:bg-surface-3 cursor-pointer"
              >
                <Scissors className="w-3 h-3" />
                Set Start ({formatDuration(currentTime)})
              </button>
            )}
            {onSetTrimEnd && (
              <button
                type="button"
                onClick={() => onSetTrimEnd(Math.round(currentTime * 100) / 100)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface-2 border border-border text-fg hover:bg-surface-3 cursor-pointer"
              >
                <Scissors className="w-3 h-3" />
                Set End ({formatDuration(currentTime)})
              </button>
            )}
            {onExtractFrame && (
              <button
                type="button"
                onClick={() => onExtractFrame(currentTime)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-surface-2 border border-border text-fg hover:bg-surface-3 cursor-pointer"
              >
                <Camera className="w-3 h-3" />
                Extract Frame
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
