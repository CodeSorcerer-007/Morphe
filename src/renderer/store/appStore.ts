import { create } from 'zustand';
import type {
  AppSettings,
  CapabilityReport,
  FeatureMatrixEntry,
  JobRecord,
  MediaProbe,
  ModelCatalogItem,
  PresetItem,
  WorkflowDefinition,
} from '@shared/types';

export type NavRoute =
  | 'home'
  | 'image'
  | 'video'
  | 'gif'
  | 'batch'
  | 'inspector'
  | 'queue'
  | 'presets'
  | 'settings';

interface AppState {
  route: NavRoute;
  setRoute: (route: NavRoute) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;

  appInfo: { version: string; isPackaged: boolean; isPortable: boolean; userDataDir: string } | null;
  capabilities: CapabilityReport | null;
  settings: AppSettings | null;
  presets: PresetItem[];
  workflows: WorkflowDefinition[];
  models: ModelCatalogItem[];
  featureMatrix: FeatureMatrixEntry[];

  mediaItems: MediaProbe[];
  selectedMediaId: string | null;
  selectedBatchIds: string[];
  isProbing: boolean;

  jobs: JobRecord[];
  queuePaused: boolean;
  modelProgress: Record<string, { pct: number; downloadedBytes: number; totalBytes: number }>;

  toast: { type: 'info' | 'success' | 'warning' | 'error'; message: string } | null;
  showToast: (type: 'info' | 'success' | 'warning' | 'error', message: string) => void;

  initialize: () => Promise<void>;
  refreshCapabilities: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  importPaths: (paths: string[], selectFirst?: boolean) => Promise<MediaProbe[]>;
  importClipboardImage: () => Promise<MediaProbe | null>;
  selectMedia: (id: string | null) => void;
  toggleBatchSelection: (id: string) => void;
  setBatchSelection: (ids: string[]) => void;
  removeMediaItem: (id: string) => void;
  clearMediaItems: () => void;
  recordToolUsed: (toolId: string) => void;
  setPresets: (presets: PresetItem[]) => void;
  setWorkflows: (workflows: WorkflowDefinition[]) => void;
  refreshModels: () => Promise<void>;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export const useAppStore = create<AppState>((set, get) => ({
  route: 'home',
  setRoute: (route) => set({ route }),
  commandOpen: false,
  setCommandOpen: (open) => set({ commandOpen: open }),
  shortcutsOpen: false,
  setShortcutsOpen: (open) => set({ shortcutsOpen: open }),

  appInfo: null,
  capabilities: null,
  settings: null,
  presets: [],
  workflows: [],
  models: [],
  featureMatrix: [],

  mediaItems: [],
  selectedMediaId: null,
  selectedBatchIds: [],
  isProbing: false,

  jobs: [],
  queuePaused: false,
  modelProgress: {},

  toast: null,
  showToast: (type, message) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toast: { type, message } });
    toastTimer = setTimeout(() => set({ toast: null }), 5000);
  },

  initialize: async () => {
    const settingsPromise = window.morphe.getSettings().then((s) => {
      applyThemeClass(s.theme);
      return s;
    });
    const [appInfo, settings, capabilities, presets, workflows, jobs, queuePaused, models, featureMatrix] =
      await Promise.all([
        window.morphe.getAppInfo(),
        settingsPromise,
        window.morphe.getCapabilities(),
        window.morphe.getPresets(),
        window.morphe.getWorkflows(),
        window.morphe.getJobs(),
        window.morphe.isQueuePaused(),
        window.morphe.listModels(),
        window.morphe.getFeatureMatrix(),
      ]);

    set({
      appInfo,
      settings,
      capabilities,
      presets,
      workflows,
      jobs,
      queuePaused,
      models,
      featureMatrix,
    });

    window.morphe.onJobsUpdated((updatedJobs) => {
      set({ jobs: updatedJobs });
    });

    window.morphe.onModelDownloadProgress((data) => {
      set((state) => ({
        modelProgress: {
          ...state.modelProgress,
          [data.modelId]: {
            pct: data.pct,
            downloadedBytes: data.downloadedBytes,
            totalBytes: data.totalBytes,
          },
        },
      }));
    });
  },

  refreshCapabilities: async () => {
    const [capabilities, models, featureMatrix] = await Promise.all([
      window.morphe.getCapabilities(true),
      window.morphe.listModels(),
      window.morphe.getFeatureMatrix(),
    ]);
    set({ capabilities, models, featureMatrix });
  },

  updateSettings: async (patch) => {
    const updated = await window.morphe.updateSettings(patch);
    applyThemeClass(updated.theme);
    set({ settings: updated });
  },

  importPaths: async (paths, selectFirst = true) => {
    if (paths.length === 0) return [];
    set({ isProbing: true });
    try {
      const existingByPath = new Map(get().mediaItems.map((m) => [m.filePath.toLowerCase(), m]));
      const uniqueNewPaths: string[] = [];
      let duplicateCount = 0;

      for (const p of paths) {
        if (existingByPath.has(p.toLowerCase())) {
          duplicateCount++;
        } else {
          uniqueNewPaths.push(p);
        }
      }

      const probed = uniqueNewPaths.length > 0 ? await window.morphe.probeFiles(uniqueNewPaths) : [];
      if (duplicateCount > 0) {
        get().showToast('info', `Skipped ${duplicateCount} file(s) already in workspace.`);
      }

      if (probed.length > 0) {
        set((state) => {
          const merged = [...state.mediaItems, ...probed];
          const firstValid = probed.find((p) => p.status !== 'corrupt') ?? probed[0];
          const nextSelected =
            selectFirst || !state.selectedMediaId ? firstValid?.id ?? state.selectedMediaId : state.selectedMediaId;
          const nextBatchIds = Array.from(new Set([...state.selectedBatchIds, ...probed.map((p) => p.id)]));
          return {
            mediaItems: merged,
            selectedMediaId: nextSelected,
            selectedBatchIds: nextBatchIds,
          };
        });
      }
      return probed;
    } finally {
      set({ isProbing: false });
    }
  },

  importClipboardImage: async () => {
    const probe = await window.morphe.pasteClipboardImage();
    if (!probe) {
      get().showToast('warning', 'Clipboard does not contain a readable image.');
      return null;
    }
    set((state) => ({
      mediaItems: [probe, ...state.mediaItems],
      selectedMediaId: probe.id,
      selectedBatchIds: [probe.id, ...state.selectedBatchIds],
    }));
    get().showToast('success', 'Pasted image from clipboard.');
    return probe;
  },

  selectMedia: (id) => set({ selectedMediaId: id }),

  toggleBatchSelection: (id) =>
    set((state) => ({
      selectedBatchIds: state.selectedBatchIds.includes(id)
        ? state.selectedBatchIds.filter((x) => x !== id)
        : [...state.selectedBatchIds, id],
    })),

  setBatchSelection: (ids) => set({ selectedBatchIds: ids }),

  removeMediaItem: (id) =>
    set((state) => {
      const next = state.mediaItems.filter((m) => m.id !== id);
      const nextSel = state.selectedMediaId === id ? next[0]?.id ?? null : state.selectedMediaId;
      return {
        mediaItems: next,
        selectedMediaId: nextSel,
        selectedBatchIds: state.selectedBatchIds.filter((x) => x !== id),
      };
    }),

  clearMediaItems: () => set({ mediaItems: [], selectedMediaId: null, selectedBatchIds: [] }),

  recordToolUsed: (toolId) => {
    const s = get().settings;
    if (!s) return;
    const recentTools = [toolId, ...s.recentTools.filter((t) => t !== toolId)].slice(0, 8);
    void get().updateSettings({ recentTools });
  },

  setPresets: (presets) => set({ presets }),
  setWorkflows: (workflows) => set({ workflows }),

  refreshModels: async () => {
    const models = await window.morphe.listModels();
    set({ models });
  },
}));

export function applyThemeClass(theme: 'system' | 'dark' | 'light'): void {
  const root = document.documentElement;
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
  const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
  root.classList.toggle('dark', isDark);
}
