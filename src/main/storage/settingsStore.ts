import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppSettings, JobRecord, PresetItem, WorkflowDefinition } from '../../shared/types';
import { BUILT_IN_PRESETS, BUILT_IN_WORKFLOWS } from '../../shared/presets';
import { ensureDirectory } from '../security/paths';

export const CURRENT_SETTINGS_SCHEMA = 1;

export function getDefaultSettings(): AppSettings {
  const picturesDir = path.join(os.homedir(), 'Pictures', 'Morphe Output');
  const videosDir = path.join(os.homedir(), 'Videos', 'Morphe Output');
  const tempDir = path.join(os.tmpdir(), 'morphe-work');
  return {
    schemaVersion: CURRENT_SETTINGS_SCHEMA,
    defaultImageOutputDir: picturesDir,
    defaultVideoOutputDir: videosDir,
    tempDir,
    namingTemplate: '{name}_morphe',
    conflictPolicy: 'rename',
    defaultImageFormat: 'webp',
    defaultImageQuality: 84,
    defaultVideoContainer: 'mp4',
    defaultVideoCodec: 'h264',
    defaultVideoCrf: 22,
    performanceProfile: 'balanced',
    maxConcurrency: Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2))),
    hwAccelMode: 'auto',
    customFfmpegPath: '',
    previewMaxDimension: 1600,
    previewCacheMaxMb: 512,
    theme: 'system',
    language: 'en',
    launchOnStartup: false,
    fileAssociationsEnabled: false,
    optInDiagnostics: false,
    updateChannel: 'stable',
    favoriteTools: ['image-compress', 'video-compress', 'video-to-gif', 'media-inspector'],
    recentTools: [],
    recentFiles: [],
    recentOutputDirs: [],
    firstRunCompleted: false,
  };
}

export class SettingsStore {
  private readonly rootDir: string;
  private readonly settingsPath: string;
  private readonly presetsPath: string;
  private readonly workflowsPath: string;
  private readonly jobsPath: string;
  private readonly previewCacheDir: string;

  private settings: AppSettings;
  private customPresets: PresetItem[] = [];
  private customWorkflows: WorkflowDefinition[] = [];
  private jobs: JobRecord[] = [];

  constructor(userDataDir: string) {
    this.rootDir = ensureDirectory(userDataDir);
    this.settingsPath = path.join(this.rootDir, 'settings.json');
    this.presetsPath = path.join(this.rootDir, 'presets.json');
    this.workflowsPath = path.join(this.rootDir, 'workflows.json');
    this.jobsPath = path.join(this.rootDir, 'jobs.json');
    this.previewCacheDir = ensureDirectory(path.join(this.rootDir, 'preview-cache'));

    this.settings = this.loadSettings();
    this.customPresets = this.loadJsonArray<PresetItem>(this.presetsPath);
    this.customWorkflows = this.loadJsonArray<WorkflowDefinition>(this.workflowsPath);
    this.jobs = this.loadJsonArray<JobRecord>(this.jobsPath);
  }

  getDataRoot(): string {
    return this.rootDir;
  }

  getPreviewCacheDir(): string {
    return this.previewCacheDir;
  }

  private loadSettings(): AppSettings {
    const defaults = getDefaultSettings();
    try {
      if (!fs.existsSync(this.settingsPath)) {
        this.saveJson(this.settingsPath, defaults);
        return defaults;
      }
      const raw = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8')) as Partial<AppSettings>;
      const merged: AppSettings = {
        ...defaults,
        ...raw,
        schemaVersion: CURRENT_SETTINGS_SCHEMA,
      };
      if ((raw.schemaVersion ?? 0) < CURRENT_SETTINGS_SCHEMA) {
        this.saveJson(this.settingsPath, merged);
      }
      return merged;
    } catch {
      return defaults;
    }
  }

  private loadJsonArray<T>(filePath: string): T[] {
    try {
      if (!fs.existsSync(filePath)) return [];
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return Array.isArray(data) ? (data as T[]) : [];
    } catch {
      return [];
    }
  }

  private saveJson(filePath: string, value: unknown): void {
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  }

  getSettings(): AppSettings {
    return { ...this.settings };
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const merged: AppSettings = {
      ...this.settings,
      ...patch,
      schemaVersion: CURRENT_SETTINGS_SCHEMA,
    };
    // Enforce safe bounds on concurrency
    merged.maxConcurrency = Math.max(1, Math.min(16, Math.round(merged.maxConcurrency || 2)));
    this.settings = merged;
    this.saveJson(this.settingsPath, merged);
    return { ...this.settings };
  }

  restoreDefaults(): AppSettings {
    const defaults = getDefaultSettings();
    defaults.firstRunCompleted = this.settings.firstRunCompleted;
    this.settings = defaults;
    this.saveJson(this.settingsPath, defaults);
    return { ...this.settings };
  }

  addRecentFile(filePath: string): void {
    const next = [filePath, ...this.settings.recentFiles.filter((p) => p !== filePath)].slice(0, 20);
    this.updateSettings({ recentFiles: next });
  }

  addRecentOutputDir(dirPath: string): void {
    const next = [dirPath, ...this.settings.recentOutputDirs.filter((p) => p !== dirPath)].slice(0, 12);
    this.updateSettings({ recentOutputDirs: next });
  }

  recordToolUsage(toolId: string): void {
    const next = [toolId, ...this.settings.recentTools.filter((t) => t !== toolId)].slice(0, 8);
    this.updateSettings({ recentTools: next });
  }

  clearRecentHistory(): AppSettings {
    return this.updateSettings({ recentFiles: [], recentOutputDirs: [], recentTools: [] });
  }

  getAllPresets(): PresetItem[] {
    // Allow custom presets to override or extend built-ins
    const customIds = new Set(this.customPresets.map((p) => p.id));
    return [...BUILT_IN_PRESETS.filter((p) => !customIds.has(p.id)), ...this.customPresets];
  }

  savePreset(preset: PresetItem): PresetItem[] {
    const idx = this.customPresets.findIndex((p) => p.id === preset.id);
    if (idx >= 0) {
      this.customPresets[idx] = preset;
    } else {
      this.customPresets.push(preset);
    }
    this.saveJson(this.presetsPath, this.customPresets);
    return this.getAllPresets();
  }

  deletePreset(id: string): PresetItem[] {
    this.customPresets = this.customPresets.filter((p) => p.id !== id);
    this.saveJson(this.presetsPath, this.customPresets);
    return this.getAllPresets();
  }

  getAllWorkflows(): WorkflowDefinition[] {
    const customIds = new Set(this.customWorkflows.map((w) => w.id));
    return [...BUILT_IN_WORKFLOWS.filter((w) => !customIds.has(w.id)), ...this.customWorkflows];
  }

  saveWorkflow(workflow: WorkflowDefinition): WorkflowDefinition[] {
    const idx = this.customWorkflows.findIndex((w) => w.id === workflow.id);
    if (idx >= 0) {
      this.customWorkflows[idx] = workflow;
    } else {
      this.customWorkflows.push(workflow);
    }
    this.saveJson(this.workflowsPath, this.customWorkflows);
    return this.getAllWorkflows();
  }

  deleteWorkflow(id: string): WorkflowDefinition[] {
    this.customWorkflows = this.customWorkflows.filter((w) => w.id !== id);
    this.saveJson(this.workflowsPath, this.customWorkflows);
    return this.getAllWorkflows();
  }

  getJobs(): JobRecord[] {
    return this.jobs;
  }

  saveJobs(jobs: JobRecord[]): void {
    // Mark any leftover running jobs from an unexpected crash as failed/interrupted
    this.jobs = jobs.slice(0, 500);
    this.saveJson(this.jobsPath, this.jobs);
  }

  clearJobHistory(): void {
    this.jobs = this.jobs.filter((j) => j.status === 'running' || j.status === 'queued' || j.status === 'paused');
    this.saveJson(this.jobsPath, this.jobs);
  }

  clearPreviewCache(): number {
    let freed = 0;
    try {
      for (const name of fs.readdirSync(this.previewCacheDir)) {
        const full = path.join(this.previewCacheDir, name);
        try {
          const st = fs.statSync(full);
          if (st.isFile()) {
            freed += st.size;
            fs.unlinkSync(full);
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
    return freed;
  }
}
