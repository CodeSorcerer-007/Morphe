import React from 'react';
import {
  Bookmark,
  Clapperboard,
  Film,
  Home,
  Image,
  Info,
  Layers,
  ListChecks,
  Settings,
} from 'lucide-react';
import { NavRoute, useAppStore } from '../store/appStore';

interface NavItem {
  id: NavRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  shortcut: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Home', icon: Home, shortcut: '1' },
  { id: 'image', label: 'Image Tools', icon: Image, shortcut: '2' },
  { id: 'video', label: 'Video Tools', icon: Clapperboard, shortcut: '3' },
  { id: 'gif', label: 'GIF & Frames', icon: Film, shortcut: '4' },
  { id: 'batch', label: 'Batch Studio', icon: Layers, shortcut: '5' },
  { id: 'inspector', label: 'Media Inspector', icon: Info, shortcut: '6' },
  { id: 'queue', label: 'Job Queue', icon: ListChecks, shortcut: '7' },
  { id: 'presets', label: 'Presets', icon: Bookmark, shortcut: '8' },
  { id: 'settings', label: 'Settings', icon: Settings, shortcut: '9' },
];

export function Sidebar() {
  const { route, setRoute, jobs, capabilities, appInfo } = useAppStore();
  const activeCount = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length;

  return (
    <aside className="w-56 shrink-0 bg-surface-1 border-r border-border flex flex-col justify-between h-full">
      <div className="p-3">
        <div className="flex items-center gap-2.5 px-2 py-2 mb-3">
          <div className="w-7 h-7 rounded-md bg-accent flex items-center justify-center text-accent-fg font-bold text-sm">
            M
          </div>
          <div>
            <div className="text-sm font-semibold leading-tight tracking-tight">Morphe</div>
            <div className="text-[11px] text-fg-muted leading-tight">Local Media Toolkit</div>
          </div>
        </div>

        <nav aria-label="Main Navigation" className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-${item.id}`}
                onClick={() => setRoute(item.id)}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-accent/14 text-accent border border-accent/25'
                    : 'text-fg-muted hover:text-fg hover:bg-surface-2 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'queue' && activeCount > 0 ? (
                  <span className="px-1.5 py-0.5 rounded-full bg-accent text-accent-fg text-[10px] tabular-nums">
                    {activeCount}
                  </span>
                ) : (
                  <span className="text-[10px] text-fg-muted/60 font-mono">^{item.shortcut}</span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-3 border-t border-border space-y-1.5 text-[11px] text-fg-muted">
        <div className="flex items-center justify-between">
          <span>FFmpeg Engine</span>
          <span className={capabilities?.ffmpeg.available ? 'text-emerald-500 font-medium' : 'text-rose-500 font-medium'}>
            {capabilities?.ffmpeg.available ? 'Ready' : 'Missing'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>AI Runtime</span>
          <span className="text-fg font-medium">
            {capabilities?.aiEngine.gpuAccelerated ? 'DirectML GPU' : capabilities?.aiEngine.ortAvailable ? 'CPU' : 'Off'}
          </span>
        </div>
        <div className="flex items-center justify-between pt-1 border-t border-border/60">
          <span>v{appInfo?.version ?? '1.0.0'}</span>
          <span>{appInfo?.isPortable ? 'Portable' : 'Local-First'}</span>
        </div>
      </div>
    </aside>
  );
}
