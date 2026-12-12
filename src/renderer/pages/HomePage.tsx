import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Clapperboard,
  Cpu,
  Film,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { formatBytes, formatDuration } from '@shared/formats';
import { FileDropZone } from '../components/FileDropZone';
import { StatusPill } from '../components/StatusPill';
import { useAppStore } from '../store/appStore';

export function HomePage() {
  const {
    mediaItems,
    selectedMediaId,
    selectMedia,
    removeMediaItem,
    clearMediaItems,
    capabilities,
    settings,
    presets,
    setRoute,
    importPaths,
    updateSettings,
    jobs,
  } = useAppStore();

  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'image' | 'video' | 'gif'>('all');
  const [sortBy, setSortBy] = useState<'name' | 'size' | 'kind'>('name');

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = mediaItems.filter((item) => {
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (q && !item.fileName.toLowerCase().includes(q) && !item.format.toLowerCase().includes(q)) return false;
      return true;
    });
    return list.sort((a, b) => {
      if (sortBy === 'size') return b.sizeBytes - a.sizeBytes;
      if (sortBy === 'kind') return a.kind.localeCompare(b.kind);
      return a.fileName.localeCompare(b.fileName);
    });
  }, [mediaItems, search, kindFilter, sortBy]);

  const quickTasks = [
    {
      id: 'qt-img',
      title: 'Compress & Convert Images',
      desc: 'WebP, AVIF, JPEG, PNG, SVG, ICO, EXIF/GPS strip',
      icon: ImageIcon,
      route: 'image' as const,
    },
    {
      id: 'qt-vid',
      title: 'Compress & Edit Video',
      desc: 'MP4/MKV/WebM, NVENC/AMF hardware encode, trim & merge',
      icon: Clapperboard,
      route: 'video' as const,
    },
    {
      id: 'qt-gif',
      title: 'GIF & Frame Studio',
      desc: '2-pass adaptive palette GIFs, GIF→MP4, frame extraction',
      icon: Film,
      route: 'gif' as const,
    },
    {
      id: 'qt-batch',
      title: 'Batch Studio & Workflows',
      desc: 'Folder rules, multi-step pipelines, duplicates & renamer',
      icon: Layers,
      route: 'batch' as const,
    },
  ];

  const recentJobs = jobs.slice(0, 4);

  return (
    <div className="p-5 space-y-5 max-w-[1400px] mx-auto">
      {/* First-run environment check banner */}
      {settings && !settings.firstRunCompleted && capabilities && (
        <div className="rounded-xl bg-surface-2 border border-accent/30 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-fg">
              <Sparkles className="w-4 h-4 text-accent" />
              Welcome to Morphe — Environment Verification Complete
            </div>
            <p className="text-xs text-fg-muted">
              libvips {capabilities.imageEngine.libvipsVersion} ready • FFmpeg{' '}
              {capabilities.ffmpeg.available ? 'ready' : 'not found'} •{' '}
              {capabilities.aiEngine.gpuAccelerated
                ? `DirectML GPU (${capabilities.gpus[0]?.name ?? 'GPU'}) detected`
                : 'CPU ONNX Runtime ready'}
              . Optional AI models stay un-downloaded until you choose them in Settings.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRoute('settings')}
              className="px-3 py-1.5 rounded-lg bg-surface-3 border border-border text-xs font-medium hover:bg-surface-1 cursor-pointer"
            >
              Manage AI Models
            </button>
            <button
              type="button"
              onClick={() => void updateSettings({ firstRunCompleted: true })}
              className="px-3 py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:bg-accent-hover cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {/* Drop Zone */}
      <FileDropZone />

      {/* Quick Tasks */}
      <section aria-label="Quick Actions" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {quickTasks.map((task) => {
          const Icon = task.icon;
          return (
            <button
              key={task.id}
              type="button"
              onClick={() => setRoute(task.route)}
              className="group text-left rounded-xl bg-surface-2 border border-border p-4 hover:border-accent/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between mb-2">
                <div className="w-8 h-8 rounded-lg bg-accent/12 text-accent flex items-center justify-center">
                  <Icon className="w-4 h-4" />
                </div>
                <ArrowRight className="w-4 h-4 text-fg-muted group-hover:text-accent transition-colors" />
              </div>
              <div className="text-sm font-semibold text-fg">{task.title}</div>
              <div className="text-xs text-fg-muted mt-0.5">{task.desc}</div>
            </button>
          );
        })}
      </section>

      {/* Loaded Workspace Media Library */}
      <section className="rounded-xl bg-surface-2 border border-border overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-surface-1">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold">Workspace Queue ({mediaItems.length})</h2>
            {mediaItems.length > 0 && (
              <button
                type="button"
                onClick={clearMediaItems}
                className="text-xs text-fg-muted hover:text-rose-500 inline-flex items-center gap-1 ml-2 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear list
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-fg-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter workspace..."
                className="pl-8 pr-2.5 py-1 rounded-md bg-surface-2 border border-border text-xs w-44"
              />
            </div>

            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}
              className="px-2 py-1 rounded-md bg-surface-2 border border-border text-xs"
              aria-label="Filter by media type"
            >
              <option value="all">All types</option>
              <option value="image">Images</option>
              <option value="video">Videos</option>
              <option value="gif">GIFs</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="px-2 py-1 rounded-md bg-surface-2 border border-border text-xs"
              aria-label="Sort workspace items"
            >
              <option value="name">Sort: Name</option>
              <option value="size">Sort: Size</option>
              <option value="kind">Sort: Type</option>
            </select>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="p-6 text-center text-xs text-fg-muted">
            {mediaItems.length === 0
              ? 'No media files loaded yet. Drop files above or use Import Files to get started.'
              : 'No loaded items match your filter.'}
          </div>
        ) : (
          <div className="divide-y divide-border max-h-72 overflow-y-auto">
            {filteredItems.map((item) => {
              const selected = item.id === selectedMediaId;
              return (
                <div
                  key={item.id}
                  className={`px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                    selected ? 'bg-accent/8' : 'hover:bg-surface-3/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      selectMedia(item.id);
                      if (item.kind === 'image') setRoute('image');
                      else if (item.kind === 'video') setRoute('video');
                      else if (item.kind === 'gif') setRoute('gif');
                    }}
                    className="flex items-center gap-3 min-w-0 text-left flex-1 cursor-pointer"
                  >
                    <div className="w-10 h-10 rounded-md bg-surface-3 border border-border overflow-hidden flex items-center justify-center shrink-0">
                      {item.thumbnailUrl ? (
                        <img src={item.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                      ) : item.kind === 'video' ? (
                        <Clapperboard className="w-4 h-4 text-fg-muted" />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-fg-muted" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-fg truncate">{item.fileName}</div>
                      <div className="text-[11px] text-fg-muted tabular-nums flex flex-wrap gap-2">
                        <span>{item.format.toUpperCase()}</span>
                        {item.width && item.height && (
                          <span>
                            {item.width}×{item.height}
                          </span>
                        )}
                        {item.durationSec !== undefined && <span>{formatDuration(item.durationSec)}</span>}
                        <span>{formatBytes(item.sizeBytes)}</span>
                      </div>
                      {item.statusReason && (
                        <div className="text-[11px] text-amber-500 truncate">{item.statusReason}</div>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <StatusPill status={item.status} />
                    <button
                      type="button"
                      onClick={() => {
                        selectMedia(item.id);
                        setRoute('inspector');
                      }}
                      className="px-2 py-1 rounded bg-surface-3 border border-border text-[11px] hover:bg-surface-1 cursor-pointer"
                    >
                      Inspect
                    </button>
                    <button
                      type="button"
                      onClick={() => removeMediaItem(item.id)}
                      className="p-1 rounded text-fg-muted hover:text-rose-500 cursor-pointer"
                      aria-label={`Remove ${item.fileName}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Bottom 3-column summary: Hardware, Recent Jobs, Recent Paths/Presets */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl bg-surface-2 border border-border p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-fg">
            <Cpu className="w-4 h-4 text-accent" />
            Detected System Capabilities
          </div>
          {capabilities ? (
            <div className="space-y-1.5 text-xs text-fg-muted tabular-nums">
              <div className="flex justify-between">
                <span>CPU</span>
                <span className="text-fg truncate max-w-[200px]" title={capabilities.cpuModel}>
                  {capabilities.logicalCores} threads
                </span>
              </div>
              <div className="flex justify-between">
                <span>Memory</span>
                <span className="text-fg">
                  {formatBytes(capabilities.freeRamBytes)} free / {formatBytes(capabilities.totalRamBytes)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>GPU(s)</span>
                <span className="text-fg truncate max-w-[210px]">
                  {capabilities.gpus.map((g) => g.name).join(', ') || 'None detected'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>HW Encoders</span>
                <span className="text-fg">
                  {capabilities.ffmpeg.videoEncoders
                    .filter((e) => e.isHardware)
                    .map((e) => e.id)
                    .join(', ') || 'Software only'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Disk Free (Temp)</span>
                <span className="text-fg">{formatBytes(capabilities.disk.tempFreeBytes)}</span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-fg-muted">Probing system...</p>
          )}
        </div>

        <div className="rounded-xl bg-surface-2 border border-border p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-fg">Recent Jobs</span>
            <button type="button" onClick={() => setRoute('queue')} className="text-[11px] text-accent hover:underline cursor-pointer">
              View queue
            </button>
          </div>
          {recentJobs.length === 0 ? (
            <p className="text-xs text-fg-muted">No jobs executed yet.</p>
          ) : (
            <div className="space-y-2">
              {recentJobs.map((j) => (
                <div key={j.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate text-fg">{j.title}</span>
                  <StatusPill status={j.status} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl bg-surface-2 border border-border p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-fg flex items-center gap-1.5">
              <HardDrive className="w-4 h-4 text-accent" />
              Recent Output Folders & Files
            </span>
            <span className="text-[11px] text-fg-muted">{presets.length} presets</span>
          </div>
          {settings && settings.recentOutputDirs.length > 0 ? (
            <div className="space-y-1.5">
              {settings.recentOutputDirs.slice(0, 3).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => void window.morphe.openPathInOs(dir)}
                  className="w-full flex items-center gap-2 text-left text-xs text-fg-muted hover:text-fg truncate cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{dir}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-fg-muted">Processed output folders appear here.</p>
          )}

          {settings && settings.recentFiles.length > 0 && (
            <div className="pt-2 border-t border-border/60 space-y-1">
              {settings.recentFiles.slice(0, 2).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => void importPaths([f], true)}
                  className="w-full text-left text-[11px] text-accent hover:underline truncate cursor-pointer"
                >
                  Re-open: {f}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
