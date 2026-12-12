import React, { useState } from 'react';
import { ClipboardPaste, FolderOpen, Plus, Upload } from 'lucide-react';
import { useAppStore } from '../store/appStore';

interface FileDropZoneProps {
  mode?: 'all' | 'image' | 'video';
  compact?: boolean;
  onImported?: () => void;
}

export function FileDropZone({ mode = 'all', compact = false, onImported }: FileDropZoneProps) {
  const { importPaths, importClipboardImage, showToast } = useAppStore();
  const [dragging, setDragging] = useState(false);

  const handleBrowseFiles = async () => {
    const files = await window.morphe.pickFiles(mode);
    if (files.length > 0) {
      await importPaths(files, true);
      onImported?.();
    }
  };

  const handleBrowseFolder = async () => {
    const folder = await window.morphe.pickFolder();
    if (!folder) return;
    const files = await window.morphe.scanFolder({
      folderPath: folder,
      recursive: true,
      includeImages: mode !== 'video',
      includeVideos: mode !== 'image',
      includeGifs: true,
    });
    if (files.length === 0) {
      showToast('warning', 'No supported media files found in selected folder.');
      return;
    }
    await importPaths(files, true);
    showToast('success', `Imported ${files.length} file(s) from folder.`);
    onImported?.();
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const items = Array.from(e.dataTransfer.files);
    if (items.length === 0) return;

    const paths: string[] = [];
    for (const f of items) {
      const p = window.morphe.getDroppedFilePath(f);
      if (p) paths.push(p);
    }
    if (paths.length === 0) return;

    // Expand dropped directories if any (items with no extension or directory entry)
    const expanded: string[] = [];
    const dataItems = e.dataTransfer.items ? Array.from(e.dataTransfer.items) : [];
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i]!;
      const entry = dataItems[i]?.webkitGetAsEntry?.();
      if (entry?.isDirectory) {
        const scanned = await window.morphe.scanFolder({
          folderPath: p,
          recursive: true,
          includeImages: mode !== 'video',
          includeVideos: mode !== 'image',
          includeGifs: true,
        });
        expanded.push(...scanned);
      } else {
        expanded.push(p);
      }
    }

    if (expanded.length > 0) {
      await importPaths(expanded, true);
      onImported?.();
    }
  };

  if (compact) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => void handleDrop(e)}
        className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 transition-colors ${
          dragging
            ? 'border-accent bg-accent/10'
            : 'border-dashed border-border bg-surface-2'
        }`}
      >
        <button
          type="button"
          onClick={() => void handleBrowseFiles()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-accent text-accent-fg text-xs font-medium hover:bg-accent-hover cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Files
        </button>
        <button
          type="button"
          onClick={() => void handleBrowseFolder()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-surface-3 border border-border text-xs font-medium hover:bg-surface-1 cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          Add Folder
        </button>
        {mode !== 'video' && (
          <button
            type="button"
            onClick={() => void importClipboardImage()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-surface-3 border border-border text-xs font-medium hover:bg-surface-1 cursor-pointer"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Paste Image
          </button>
        )}
        <span className="text-xs text-fg-muted ml-auto">Drop files or folders anywhere</span>
      </div>
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => void handleDrop(e)}
      className={`rounded-xl border-2 border-dashed p-7 text-center transition-colors ${
        dragging ? 'border-accent bg-accent/8' : 'border-border bg-surface-2'
      }`}
    >
      <div className="mx-auto w-11 h-11 rounded-lg bg-surface-3 border border-border flex items-center justify-center mb-3">
        <Upload className="w-5 h-5 text-accent" />
      </div>
      <h3 className="text-sm font-semibold text-fg">Drop images, videos, GIFs, or folders here</h3>
      <p className="text-xs text-fg-muted mt-1 max-w-md mx-auto">
        All processing runs locally on your PC. Source files are never modified or overwritten by default.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => void handleBrowseFiles()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent text-accent-fg text-xs font-medium hover:bg-accent-hover cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Select Files
        </button>
        <button
          type="button"
          onClick={() => void handleBrowseFolder()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-surface-3 border border-border text-xs font-medium hover:bg-surface-1 cursor-pointer"
        >
          <FolderOpen className="w-4 h-4" />
          Import Folder (Recursive)
        </button>
        {mode !== 'video' && (
          <button
            type="button"
            onClick={() => void importClipboardImage()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-surface-3 border border-border text-xs font-medium hover:bg-surface-1 cursor-pointer"
          >
            <ClipboardPaste className="w-4 h-4" />
            Paste from Clipboard
          </button>
        )}
      </div>
    </div>
  );
}
