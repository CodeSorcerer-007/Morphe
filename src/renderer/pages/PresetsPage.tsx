import React, { useState } from 'react';
import { Bookmark, Play, Plus, Trash2 } from 'lucide-react';
import { formatToExtension } from '@shared/formats';
import { createDefaultImageOperation } from '@shared/presets';
import type { PresetItem } from '@shared/types';
import { useAppStore } from '../store/appStore';

export function PresetsPage() {
  const { presets, setPresets, mediaItems, settings, setRoute, showToast } = useAppStore();
  const [filterCat, setFilterCat] = useState<'all' | 'image' | 'video' | 'gif'>('all');
  const [newName, setNewName] = useState('');
  const [newFmt, setNewFmt] = useState<'webp' | 'jpeg' | 'png' | 'avif'>('webp');
  const [newQuality, setNewQuality] = useState(82);

  const visible = presets.filter((p) => filterCat === 'all' || p.category === filterCat);

  const handleApplyPresetToLoaded = async (preset: PresetItem) => {
    const targets = mediaItems.filter((m) =>
      preset.category === 'image' ? m.kind === 'image' : preset.category === 'video' ? m.kind === 'video' : true
    );
    if (targets.length === 0) {
      showToast('warning', `No ${preset.category} files loaded in workspace.`);
      return;
    }
    const outDir =
      preset.category === 'video'
        ? settings?.defaultVideoOutputDir ?? ''
        : settings?.defaultImageOutputDir ?? '';
    const batchId = targets.length > 1 ? `preset_${Date.now()}` : undefined;

    await window.morphe.enqueueBatch(
      targets.map((item, idx) => {
        let ext = item.ext || '.webp';
        if (preset.operation.kind === 'image_process' && preset.operation.format !== 'same') {
          ext = formatToExtension(preset.operation.format);
        } else if (preset.operation.kind === 'video_process') {
          ext = preset.operation.audio.action === 'extract' ? '.mp3' : `.${preset.operation.container}`;
        } else if (preset.operation.kind === 'gif_process') {
          ext = '.gif';
        }
        return {
          batchId,
          title: `${item.fileName} (${preset.name})`,
          inputPath: item.filePath,
          outputDir: outDir,
          targetExt: ext,
          seqIndex: idx + 1,
          inputSizeBytes: item.sizeBytes,
          operation: preset.operation,
        };
      })
    );
    showToast('success', `Applied "${preset.name}" to ${targets.length} file(s).`);
    setRoute('queue');
  };

  const handleCreateCustomImagePreset = async () => {
    if (!newName.trim()) return;
    const item: PresetItem = {
      id: `custom_${Date.now()}`,
      name: newName.trim(),
      category: 'image',
      description: `Convert to ${newFmt.toUpperCase()} q${newQuality} (strip GPS).`,
      rationale: 'User-defined custom image preset.',
      builtIn: false,
      operation: createDefaultImageOperation({
        format: newFmt,
        quality: newQuality,
        metadataMode: 'strip_gps',
      }),
    };
    const next = await window.morphe.savePreset(item);
    setPresets(next);
    setNewName('');
    showToast('success', `Saved preset "${item.name}".`);
  };

  return (
    <div className="p-4 space-y-4 max-w-[1300px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5 text-xs">
          {(['all', 'image', 'video', 'gif'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilterCat(cat)}
              className={`px-3 py-1.5 rounded-lg capitalize font-medium cursor-pointer ${
                filterCat === cat
                  ? 'bg-accent text-accent-fg'
                  : 'bg-surface-2 border border-border text-fg-muted hover:text-fg'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs bg-surface-2 border border-border rounded-lg p-1.5">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New image preset name..."
            className="px-2 py-1 rounded bg-surface-3 border border-border w-44"
          />
          <select
            value={newFmt}
            onChange={(e) => setNewFmt(e.target.value as typeof newFmt)}
            className="px-2 py-1 rounded bg-surface-3 border border-border"
          >
            <option value="webp">WebP</option>
            <option value="jpeg">JPEG</option>
            <option value="png">PNG</option>
            <option value="avif">AVIF</option>
          </select>
          <input
            type="number"
            min={10}
            max={100}
            value={newQuality}
            onChange={(e) => setNewQuality(Number(e.target.value))}
            className="w-16 px-2 py-1 rounded bg-surface-3 border border-border"
          />
          <button
            type="button"
            onClick={() => void handleCreateCustomImagePreset()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-accent text-accent-fg font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Save
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {visible.map((preset) => (
          <div key={preset.id} className="rounded-xl bg-surface-2 border border-border p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
                  <Bookmark className="w-3.5 h-3.5 text-accent" />
                  {preset.name}
                </span>
                <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-surface-3 border border-border text-fg-muted">
                  {preset.category}
                </span>
              </div>
              <p className="text-xs text-fg">{preset.description}</p>
              <p className="text-[11px] text-fg-muted">{preset.rationale}</p>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-border/60 text-xs">
              {!preset.builtIn ? (
                <button
                  type="button"
                  onClick={async () => {
                    const updated = await window.morphe.deletePreset(preset.id);
                    setPresets(updated);
                  }}
                  className="text-rose-500 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              ) : (
                <span className="text-[11px] text-fg-muted">Built-in</span>
              )}
              <button
                type="button"
                onClick={() => void handleApplyPresetToLoaded(preset)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-fg font-medium hover:bg-accent-hover cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Apply to Workspace
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
