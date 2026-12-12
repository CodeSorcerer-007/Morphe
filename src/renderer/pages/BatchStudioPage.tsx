import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Download,
  FileSearch,
  FolderOutput,
  Layers,
  Play,
  Plus,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatBytes, formatDuration, formatToExtension } from '@shared/formats';
import { renderNamingTemplate } from '@shared/naming';
import { createWorkflowStep, validateWorkflow, WORKFLOW_STEP_CATALOG } from '@shared/workflow';
import type { DuplicateGroup, WorkflowDefinition, WorkflowStepKind } from '@shared/types';
import { FileDropZone } from '../components/FileDropZone';
import { StatusPill } from '../components/StatusPill';
import { useAppStore } from '../store/appStore';

type BatchSubTab = 'batch' | 'workflow' | 'organize';

export function BatchStudioPage() {
  const {
    mediaItems,
    selectedBatchIds,
    toggleBatchSelection,
    setBatchSelection,
    presets,
    workflows,
    setWorkflows,
    settings,
    setRoute,
    showToast,
    removeMediaItem,
  } = useAppStore();

  const [tab, setTab] = useState<BatchSubTab>('batch');
  const [selectedPresetId, setSelectedPresetId] = useState(presets[0]?.id ?? '');
  const [namingTemplate, setNamingTemplate] = useState(settings?.namingTemplate ?? '{name}_{seq}');
  const [outputDir, setOutputDir] = useState(settings?.defaultImageOutputDir ?? '');
  const [conflictPolicy, setConflictPolicy] = useState<'rename' | 'skip' | 'overwrite'>(
    settings?.conflictPolicy ?? 'rename'
  );
  const [minWidthFilter, setMinWidthFilter] = useState(0);

  // Workflow builder state
  const [activeWf, setActiveWf] = useState<WorkflowDefinition>(
    () =>
      workflows[0] ?? {
        id: `wf_${Date.now()}`,
        name: 'Custom Workflow',
        description: 'Multi-step local processing pipeline',
        builtIn: false,
        targetMedia: 'image',
        outputNamingTemplate: '{name}_wf',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        steps: [createWorkflowStep('strip_metadata', 's1')],
      }
  );
  const [dryRunResult, setDryRunResult] = useState<string[] | null>(null);

  // Organize / Duplicate / Rename state
  const [duplicates, setDuplicates] = useState<DuplicateGroup[] | null>(null);
  const [dupCheckExact, setDupCheckExact] = useState(true);
  const [dupCheckSimilar, setDupCheckSimilar] = useState(true);
  const [dupBusy, setDupBusy] = useState(false);
  const [pendingDeletePaths, setPendingDeletePaths] = useState<string[] | null>(null);

  const [renameTemplate, setRenameTemplate] = useState('{name}_{seq}');
  const [renamePreview, setRenamePreview] = useState<Array<{ oldPath: string; newPath: string; conflict: boolean }>>([]);

  const eligibleBatchItems = useMemo(() => {
    return mediaItems.filter((item) => {
      if (!selectedBatchIds.includes(item.id)) return false;
      if (minWidthFilter > 0 && (item.width ?? 0) < minWidthFilter) return false;
      return item.status === 'ready' || item.status === 'warning';
    });
  }, [mediaItems, selectedBatchIds, minWidthFilter]);

  const wfValidation = useMemo(() => validateWorkflow(activeWf), [activeWf]);

  const handleRunBatchPreset = async () => {
    const preset = presets.find((p) => p.id === selectedPresetId);
    if (!preset) {
      showToast('warning', 'Choose a preset to apply.');
      return;
    }
    const matching = eligibleBatchItems.filter((m) =>
      preset.category === 'image' ? m.kind === 'image' : preset.category === 'video' ? m.kind === 'video' : true
    );
    if (matching.length === 0) {
      showToast('warning', `No selected ${preset.category} files match the batch rules.`);
      return;
    }

    const batchId = `batch_${Date.now()}`;
    const targetDir = outputDir || settings?.defaultImageOutputDir || '';
    const inputs = matching.map((item, idx) => {
      let ext = item.ext || '.png';
      if (preset.operation.kind === 'image_process' && preset.operation.format !== 'same') {
        ext = formatToExtension(preset.operation.format);
      } else if (preset.operation.kind === 'video_process') {
        ext = preset.operation.audio.action === 'extract' ? '.mp3' : `.${preset.operation.container}`;
      } else if (preset.operation.kind === 'gif_process') {
        ext = '.gif';
      }
      return {
        batchId,
        title: `[Batch] ${item.fileName} (${preset.name})`,
        inputPath: item.filePath,
        outputDir: targetDir,
        targetExt: ext,
        namingTemplate,
        seqIndex: idx + 1,
        width: item.width,
        height: item.height,
        codec: item.videoCodec,
        presetName: preset.name.replace(/\s+/g, '_'),
        overwrite: conflictPolicy === 'overwrite',
        conflictPolicy,
        inputSizeBytes: item.sizeBytes,
        operation: preset.operation,
      };
    });

    await window.morphe.enqueueBatch(inputs);
    showToast('success', `Queued ${inputs.length} batch job(s).`);
    setRoute('queue');
  };

  const handleRunWorkflow = async () => {
    if (!wfValidation.valid) {
      showToast('error', wfValidation.errors[0] ?? 'Fix workflow validation errors first.');
      return;
    }
    const savedList = await window.morphe.saveWorkflow(activeWf);
    setWorkflows(savedList);

    const targets = eligibleBatchItems.filter((m) => m.kind === activeWf.targetMedia);
    if (targets.length === 0) {
      showToast('warning', `No selected ${activeWf.targetMedia} files loaded.`);
      return;
    }
    const batchId = `wf_${Date.now()}`;
    const lastEnabled = activeWf.steps.filter((s) => s.enabled).at(-1);
    const outDir = outputDir || settings?.defaultImageOutputDir || '';

    const inputs = targets.map((item, idx) => {
      let ext = item.ext || '.png';
      if (lastEnabled?.kind === 'video_to_gif') ext = '.gif';
      else if (lastEnabled?.kind === 'image_convert_compress') {
        const f = String(lastEnabled.params.format ?? 'webp');
        ext = f === 'jpeg' ? '.jpg' : `.${f}`;
      } else if (lastEnabled?.kind === 'video_transcode') {
        ext = `.${String(lastEnabled.params.container ?? 'mp4')}`;
      }
      return {
        batchId,
        title: `[Workflow: ${activeWf.name}] ${item.fileName}`,
        inputPath: item.filePath,
        outputDir: outDir,
        targetExt: ext,
        namingTemplate: activeWf.outputNamingTemplate || '{name}_wf',
        seqIndex: idx + 1,
        overwrite: false,
        conflictPolicy: 'rename' as const,
        inputSizeBytes: item.sizeBytes,
        operation: { kind: 'workflow_run' as const, workflowId: activeWf.id },
      };
    });
    await window.morphe.enqueueBatch(inputs);
    showToast('success', `Queued workflow for ${inputs.length} file(s).`);
    setRoute('queue');
  };

  const handleDryRunWorkflow = () => {
    const matching = eligibleBatchItems.filter((m) => m.kind === activeWf.targetMedia);
    const lines: string[] = [];
    if (!wfValidation.valid) {
      lines.push(...wfValidation.errors.map((e) => `ERROR: ${e}`));
    } else {
      lines.push(`Validated ${activeWf.steps.filter((s) => s.enabled).length} step(s) cleanly.`);
      lines.push(`Matching selected ${activeWf.targetMedia} inputs: ${matching.length}`);
      for (const m of matching.slice(0, 6)) {
        const previewOut = renderNamingTemplate(activeWf.outputNamingTemplate, {
          inputPath: m.filePath,
          outputDir: outputDir || settings?.defaultImageOutputDir || 'C:\\Output',
          targetExt: activeWf.targetMedia === 'image' ? '.webp' : '.mp4',
          seqIndex: 1,
        });
        lines.push(`OK: ${m.fileName} -> ${previewOut}`);
      }
    }
    setDryRunResult(lines);
  };

  const handleExportWorkflowJson = async () => {
    const savePath = await window.morphe.saveFileDialog(`${activeWf.name.replace(/\s+/g, '_')}.json`, [
      { name: 'Morphe Workflow JSON', extensions: ['json'] },
    ]);
    if (!savePath) return;
    await window.morphe.copyText(JSON.stringify(activeWf, null, 2));
    showToast('info', 'Workflow JSON copied to clipboard.');
  };

  const handleFindDuplicates = async () => {
    if (mediaItems.length < 2) {
      showToast('warning', 'Load at least 2 files to scan for duplicates.');
      return;
    }
    setDupBusy(true);
    try {
      const res = await window.morphe.findDuplicates(
        mediaItems.map((m) => m.filePath),
        dupCheckExact,
        dupCheckSimilar
      );
      setDuplicates(res);
      showToast('info', `Found ${res.length} duplicate/similar group(s).`);
    } finally {
      setDupBusy(false);
    }
  };

  const handleConfirmTrash = async () => {
    if (!pendingDeletePaths || pendingDeletePaths.length === 0) return;
    const res = await window.morphe.trashFilesConfirmed(pendingDeletePaths);
    for (const p of pendingDeletePaths) {
      const found = mediaItems.find((m) => m.filePath === p);
      if (found) removeMediaItem(found.id);
    }
    setPendingDeletePaths(null);
    setDuplicates(null);
    showToast('success', `Moved ${res.trashed} file(s) to Recycle Bin.`);
  };

  const moveStep = (index: number, dir: -1 | 1) => {
    const nextIdx = index + dir;
    if (nextIdx < 0 || nextIdx >= activeWf.steps.length) return;
    const copy = [...activeWf.steps];
    const tmp = copy[index]!;
    copy[index] = copy[nextIdx]!;
    copy[nextIdx] = tmp;
    setActiveWf((w) => ({ ...w, steps: copy, updatedAt: new Date().toISOString() }));
  };

  return (
    <div className="p-4 h-full flex flex-col gap-3 max-w-[1500px] mx-auto">
      <FileDropZone compact />

      <div className="flex flex-wrap gap-1 border-b border-border pb-2" role="tablist">
        {(
          [
            ['batch', 'Batch Runner & Rules'],
            ['workflow', 'Step Workflow Builder'],
            ['organize', 'Duplicates & Batch Rename'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              tab === id ? 'bg-accent text-accent-fg' : 'bg-surface-2 border border-border text-fg-muted hover:text-fg'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'batch' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0">
          {/* File selection table */}
          <div className="lg:col-span-7 rounded-xl bg-surface-2 border border-border flex flex-col overflow-hidden">
            <div className="px-3 py-2.5 border-b border-border bg-surface-1 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold">
                Selected Files ({eligibleBatchItems.length} of {mediaItems.length})
              </span>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-[11px] text-fg-muted">
                  Min Width:
                  <input
                    type="number"
                    min={0}
                    value={minWidthFilter}
                    onChange={(e) => setMinWidthFilter(Number(e.target.value))}
                    className="w-16 px-1.5 py-0.5 rounded bg-surface-2 border border-border"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setBatchSelection(mediaItems.map((m) => m.id))}
                  className="px-2 py-1 rounded bg-surface-2 border border-border cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => setBatchSelection([])}
                  className="px-2 py-1 rounded bg-surface-2 border border-border cursor-pointer"
                >
                  None
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-border">
              {mediaItems.length === 0 ? (
                <p className="p-6 text-center text-xs text-fg-muted">Import files or folders to run batch jobs.</p>
              ) : (
                mediaItems.map((item) => (
                  <label
                    key={item.id}
                    className="px-3 py-2 flex items-center justify-between gap-3 text-xs hover:bg-surface-3/40 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedBatchIds.includes(item.id)}
                        onChange={() => toggleBatchSelection(item.id)}
                      />
                      <div className="min-w-0">
                        <div className="font-medium truncate">{item.fileName}</div>
                        <div className="text-[11px] text-fg-muted tabular-nums">
                          {item.kind} • {item.width ?? '?'}×{item.height ?? '?'} • {formatBytes(item.sizeBytes)}
                        </div>
                      </div>
                    </div>
                    <StatusPill status={item.status} />
                  </label>
                ))
              )}
            </div>
          </div>

          {/* Batch Config */}
          <div className="lg:col-span-5 rounded-xl bg-surface-2 border border-border p-4 space-y-3 text-xs">
            <div className="font-semibold flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-accent" />
              Batch Configuration
            </div>
            <label className="block space-y-1">
              <span className="text-fg-muted">Preset Operation</span>
              <select
                value={selectedPresetId}
                onChange={(e) => setSelectedPresetId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
              >
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    [{p.category.toUpperCase()}] {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-fg-muted">Naming Template ({`{name}, {seq}, {dims}, {date}, {codec}`})</span>
              <input
                value={namingTemplate}
                onChange={(e) => setNamingTemplate(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-fg-muted">Existing Output Conflict Policy</span>
              <select
                value={conflictPolicy}
                onChange={(e) => setConflictPolicy(e.target.value as typeof conflictPolicy)}
                className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
              >
                <option value="rename">Auto-rename (e.g. file (1).webp)</option>
                <option value="skip">Skip existing output</option>
                <option value="overwrite">Overwrite existing output (explicit)</option>
              </select>
            </label>
            <div className="space-y-1">
              <span className="text-fg-muted">Output Folder</span>
              <div className="flex gap-2">
                <input
                  value={outputDir}
                  onChange={(e) => setOutputDir(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded bg-surface-3 border border-border truncate"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const d = await window.morphe.pickFolder();
                    if (d) setOutputDir(d);
                  }}
                  className="px-2.5 py-1.5 rounded bg-surface-3 border border-border cursor-pointer"
                >
                  Browse
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleRunBatchPreset()}
              className="w-full py-2.5 rounded-lg bg-accent text-accent-fg font-medium hover:bg-accent-hover cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <Play className="w-4 h-4" />
              Run Batch on {eligibleBatchItems.length} File(s)
            </button>
          </div>
        </div>
      )}

      {tab === 'workflow' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0">
          <div className="lg:col-span-4 rounded-xl bg-surface-2 border border-border p-3 space-y-3 text-xs overflow-y-auto">
            <div className="flex items-center justify-between font-semibold">
              <span>Saved Workflows</span>
              <button
                type="button"
                onClick={() =>
                  setActiveWf({
                    id: `wf_${Date.now()}`,
                    name: 'New Linear Workflow',
                    description: '',
                    builtIn: false,
                    targetMedia: 'image',
                    outputNamingTemplate: '{name}_wf',
                    steps: [createWorkflowStep('strip_metadata', `s_${Date.now()}`)],
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  })
                }
                className="inline-flex items-center gap-1 text-accent hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                New
              </button>
            </div>
            <div className="space-y-1.5">
              {workflows.map((wf) => (
                <button
                  key={wf.id}
                  type="button"
                  onClick={() => {
                    setActiveWf(structuredClone(wf));
                    setDryRunResult(null);
                  }}
                  className={`w-full text-left p-2.5 rounded-lg border cursor-pointer ${
                    activeWf.id === wf.id ? 'border-accent bg-accent/10' : 'border-border bg-surface-3 hover:bg-surface-1'
                  }`}
                >
                  <div className="font-medium text-fg">{wf.name}</div>
                  <div className="text-[11px] text-fg-muted mt-0.5">
                    {wf.targetMedia.toUpperCase()} • {wf.steps.length} steps
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 rounded-xl bg-surface-2 border border-border p-4 space-y-4 text-xs overflow-y-auto">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="text-fg-muted">Workflow Name</span>
                <input
                  value={activeWf.name}
                  onChange={(e) => setActiveWf((w) => ({ ...w, name: e.target.value, builtIn: false }))}
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                />
              </label>
              <label className="space-y-1">
                <span className="text-fg-muted">Input Media Type</span>
                <select
                  value={activeWf.targetMedia}
                  onChange={(e) =>
                    setActiveWf((w) => ({ ...w, targetMedia: e.target.value as 'image' | 'video', builtIn: false }))
                  }
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border"
                >
                  <option value="image">Image Pipeline</option>
                  <option value="video">Video Pipeline</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-fg-muted">Output Naming Template</span>
                <input
                  value={activeWf.outputNamingTemplate}
                  onChange={(e) => setActiveWf((w) => ({ ...w, outputNamingTemplate: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-border font-mono"
                />
              </label>
            </div>

            {/* Linear Steps */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Pipeline Steps</span>
                <select
                  value=""
                  onChange={(e) => {
                    if (!e.target.value) return;
                    const kind = e.target.value as WorkflowStepKind;
                    setActiveWf((w) => ({
                      ...w,
                      builtIn: false,
                      steps: [...w.steps, createWorkflowStep(kind, `step_${Date.now()}`)],
                    }));
                  }}
                  className="px-2.5 py-1 rounded bg-accent text-accent-fg cursor-pointer"
                >
                  <option value="">+ Add Step...</option>
                  {Object.entries(WORKFLOW_STEP_CATALOG).map(([k, meta]) => (
                    <option key={k} value={k}>
                      {meta.label} ({meta.inputType} → {meta.outputType})
                    </option>
                  ))}
                </select>
              </div>

              {activeWf.steps.map((step, idx) => (
                <div key={step.id} className="rounded-lg bg-surface-3 border border-border p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={step.enabled}
                        onChange={(e) =>
                          setActiveWf((w) => ({
                            ...w,
                            steps: w.steps.map((s) => (s.id === step.id ? { ...s, enabled: e.target.checked } : s)),
                          }))
                        }
                      />
                      <span className="font-medium">
                        {idx + 1}. {step.label}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-2 border border-border text-fg-muted">
                        {step.inputType} → {step.outputType}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => moveStep(idx, -1)} className="p-1 rounded hover:bg-surface-2 cursor-pointer" aria-label="Move up">
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => moveStep(idx, 1)} className="p-1 rounded hover:bg-surface-2 cursor-pointer" aria-label="Move down">
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveWf((w) => ({ ...w, steps: w.steps.filter((s) => s.id !== step.id) }))
                        }
                        className="p-1 rounded text-rose-500 hover:bg-surface-2 cursor-pointer"
                        aria-label="Remove step"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Validation Errors & Warnings */}
            {(wfValidation.errors.length > 0 || wfValidation.warnings.length > 0) && (
              <div className="space-y-1.5">
                {wfValidation.errors.map((err, i) => (
                  <div key={i} className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-2 text-rose-500 flex gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{err}</span>
                  </div>
                ))}
                {wfValidation.warnings.map((w, i) => (
                  <div key={i} className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-2 text-amber-500 flex gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {dryRunResult && (
              <div className="rounded-lg bg-surface-3 border border-border p-3 font-mono text-[11px] space-y-1">
                <div className="font-sans font-semibold text-xs mb-1">Dry-Run Validation Results:</div>
                {dryRunResult.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const updated = await window.morphe.saveWorkflow({
                      ...activeWf,
                      id: activeWf.builtIn ? `wf_${Date.now()}` : activeWf.id,
                      builtIn: false,
                    });
                    setWorkflows(updated);
                    showToast('success', 'Workflow saved.');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-3 border border-border hover:bg-surface-1 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Workflow
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportWorkflowJson()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-3 border border-border hover:bg-surface-1 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy JSON
                </button>
                <button
                  type="button"
                  onClick={handleDryRunWorkflow}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-3 border border-border hover:bg-surface-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Dry-Run Check
                </button>
              </div>
              <button
                type="button"
                disabled={!wfValidation.valid}
                onClick={() => void handleRunWorkflow()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-accent text-accent-fg font-medium hover:bg-accent-hover cursor-pointer disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                Execute Workflow
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'organize' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 flex-1 min-h-0">
          {/* Duplicate Detector */}
          <div className="rounded-xl bg-surface-2 border border-border p-4 space-y-3 text-xs flex flex-col overflow-hidden">
            <div className="flex items-center justify-between">
              <span className="font-semibold flex items-center gap-1.5">
                <FileSearch className="w-4 h-4 text-accent" />
                Exact & Visually Similar Duplicate Finder
              </span>
              <button
                type="button"
                disabled={dupBusy}
                onClick={() => void handleFindDuplicates()}
                className="px-3 py-1.5 rounded-lg bg-accent text-accent-fg font-medium hover:bg-accent-hover cursor-pointer disabled:opacity-50"
              >
                {dupBusy ? 'Scanning...' : 'Scan Loaded Files'}
              </button>
            </div>
            <div className="flex gap-4">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={dupCheckExact} onChange={(e) => setDupCheckExact(e.target.checked)} />
                Exact SHA-256 hash
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={dupCheckSimilar} onChange={(e) => setDupCheckSimilar(e.target.checked)} />
                Visually similar images (dHash)
              </label>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2">
              {duplicates && duplicates.length === 0 && (
                <p className="text-fg-muted p-4 text-center">No duplicate or similar media groups found.</p>
              )}
              {duplicates?.map((grp) => (
                <div key={grp.hash} className="rounded-lg bg-surface-3 border border-border p-3 space-y-2">
                  <div className="flex items-center justify-between font-medium">
                    <span>
                      {grp.kind === 'exact' ? 'Exact Duplicate' : 'Visually Similar'} ({grp.similarityPct}% match)
                    </span>
                    <button
                      type="button"
                      onClick={() => setPendingDeletePaths(grp.files.slice(1).map((f) => f.filePath))}
                      className="text-rose-500 hover:underline cursor-pointer"
                    >
                      Trash extra {grp.files.length - 1} copy...
                    </button>
                  </div>
                  {grp.files.map((f, i) => (
                    <div key={f.filePath} className="flex justify-between text-[11px] text-fg-muted">
                      <span className="truncate max-w-[300px]">
                        {i === 0 ? '[Keep] ' : '[Extra] '}
                        {f.filePath}
                      </span>
                      <span className="tabular-nums">{formatBytes(f.sizeBytes)}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* Batch File Renamer */}
          <div className="rounded-xl bg-surface-2 border border-border p-4 space-y-3 text-xs flex flex-col overflow-hidden">
            <div className="font-semibold">Batch Template File Renamer</div>
            <div className="flex gap-2">
              <input
                value={renameTemplate}
                onChange={(e) => setRenameTemplate(e.target.value)}
                className="flex-1 px-2.5 py-1.5 rounded bg-surface-3 border border-border font-mono"
                placeholder="{name}_{seq}"
              />
              <button
                type="button"
                onClick={async () => {
                  const res = await window.morphe.previewBatchRename(
                    mediaItems.map((m) => m.filePath),
                    renameTemplate
                  );
                  setRenamePreview(res);
                }}
                className="px-3 py-1.5 rounded-lg bg-surface-3 border border-border hover:bg-surface-1 cursor-pointer"
              >
                Preview
              </button>
              <button
                type="button"
                disabled={renamePreview.length === 0}
                onClick={async () => {
                  const res = await window.morphe.executeBatchRename(renamePreview);
                  showToast('success', `Renamed ${res.renamed} file(s), skipped ${res.skipped}.`);
                  setRenamePreview([]);
                }}
                className="px-3 py-1.5 rounded-lg bg-accent text-accent-fg font-medium hover:bg-accent-hover cursor-pointer disabled:opacity-50"
              >
                Apply Rename
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-border">
              {renamePreview.map((row) => (
                <div key={row.oldPath} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate text-fg-muted">{row.oldPath.split(/[\\/]/).pop()}</span>
                  <span className={`truncate font-mono ${row.conflict ? 'text-rose-500' : 'text-fg'}`}>
                    → {row.newPath.split(/[\\/]/).pop()} {row.conflict ? '(CONFLICT)' : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal for Moving Duplicates to Recycle Bin */}
      {pendingDeletePaths && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" role="dialog" aria-label="Confirm Move to Recycle Bin">
          <div className="w-full max-w-lg rounded-xl bg-surface-2 border border-border p-5 space-y-4">
            <h3 className="text-sm font-semibold text-rose-500">Confirm Move to Recycle Bin</h3>
            <p className="text-xs text-fg-muted">
              The following {pendingDeletePaths.length} file(s) will be moved to the Windows Recycle Bin:
            </p>
            <div className="max-h-48 overflow-y-auto rounded bg-surface-3 border border-border p-2.5 text-[11px] space-y-1 font-mono">
              {pendingDeletePaths.map((p) => (
                <div key={p} className="break-all">
                  {p}
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setPendingDeletePaths(null)}
                className="px-3 py-1.5 rounded-lg bg-surface-3 border border-border cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmTrash()}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-medium cursor-pointer"
              >
                Move to Recycle Bin
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
