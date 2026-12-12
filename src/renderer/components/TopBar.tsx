import React from 'react';
import { ClipboardPaste, FolderOpen, HelpCircle, Plus, Search } from 'lucide-react';
import { useAppStore } from '../store/appStore';

const ROUTE_TITLES: Record<string, string> = {
  home: 'Home Workspace',
  image: 'Image Tools',
  video: 'Video Tools',
  gif: 'GIF & Frame Studio',
  batch: 'Batch Studio & Workflow Builder',
  inspector: 'Media Inspector',
  queue: 'Job Queue & History',
  presets: 'Presets & Saved Workflows',
  settings: 'Settings, Models & Notices',
};

export function TopBar() {
  const {
    route,
    setCommandOpen,
    setShortcutsOpen,
    importPaths,
    importClipboardImage,
    mediaItems,
    showToast,
  } = useAppStore();

  const handleOpenFiles = async () => {
    const files = await window.morphe.pickFiles('all');
    if (files.length > 0) await importPaths(files, true);
  };

  const handleOpenFolder = async () => {
    const folder = await window.morphe.pickFolder();
    if (!folder) return;
    const files = await window.morphe.scanFolder({
      folderPath: folder,
      recursive: true,
      includeImages: true,
      includeVideos: true,
      includeGifs: true,
    });
    if (files.length === 0) {
      showToast('warning', 'No supported media files found in folder.');
      return;
    }
    await importPaths(files, true);
    showToast('success', `Imported ${files.length} media file(s).`);
  };

  return (
    <header className="h-12 shrink-0 bg-surface-1 border-b border-border px-4 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <h1 className="text-sm font-semibold text-fg truncate">{ROUTE_TITLES[route] ?? 'Morphe'}</h1>
        <span className="text-xs text-fg-muted tabular-nums">
          {mediaItems.length} {mediaItems.length === 1 ? 'item' : 'items'} loaded
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-surface-2 border border-border text-xs text-fg-muted hover:text-fg cursor-pointer"
        >
          <Search className="w-3.5 h-3.5" />
          <span>Find tool...</span>
          <kbd className="text-[10px] font-mono px-1 rounded bg-surface-3">Ctrl+K</kbd>
        </button>

        <button
          type="button"
          onClick={() => void handleOpenFiles()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-accent text-accent-fg text-xs font-medium hover:bg-accent-hover cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Import Files
        </button>

        <button
          type="button"
          onClick={() => void handleOpenFolder()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-surface-2 border border-border text-xs font-medium hover:bg-surface-3 cursor-pointer"
          title="Import Folder (Ctrl+Shift+O)"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          Folder
        </button>

        <button
          type="button"
          onClick={() => void importClipboardImage()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-surface-2 border border-border text-xs font-medium hover:bg-surface-3 cursor-pointer"
          title="Paste Image from Clipboard (Ctrl+V)"
        >
          <ClipboardPaste className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setShortcutsOpen(true)}
          className="p-1.5 rounded-md bg-surface-2 border border-border text-fg-muted hover:text-fg cursor-pointer"
          title="Keyboard Shortcuts (?)"
          aria-label="Keyboard Shortcuts"
        >
          <HelpCircle className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
