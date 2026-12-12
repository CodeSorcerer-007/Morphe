import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AppSettings,
  CapabilityReport,
  DuplicateGroup,
  FeatureMatrixEntry,
  JobRecord,
  MediaProbe,
  ModelCatalogItem,
  OcrResult,
  PresetItem,
  WorkflowDefinition,
  BarcodeResult,
} from '../shared/types';
import type { EnqueueJobInput } from './queue/jobQueue';

export interface MorpheBridgeApi {
  getAppInfo: () => Promise<{ version: string; isPackaged: boolean; isPortable: boolean; userDataDir: string }>;
  getCapabilities: (forceRefresh?: boolean) => Promise<CapabilityReport>;
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  restoreDefaultSettings: () => Promise<AppSettings>;
  clearPrivacyData: (targets: {
    recentHistory?: boolean;
    jobHistory?: boolean;
    logs?: boolean;
    previewCache?: boolean;
    tempFiles?: boolean;
    models?: boolean;
  }) => Promise<{ freedBytes: number; clearedLogs: number }>;
  exportDiagnostics: () => Promise<string | null>;

  pickFiles: (mode: 'all' | 'image' | 'video' | 'subtitle' | 'audio') => Promise<string[]>;
  pickFolder: () => Promise<string | null>;
  saveFileDialog: (defaultName: string, filters?: Array<{ name: string; extensions: string[] }>) => Promise<string | null>;
  scanFolder: (options: {
    folderPath: string;
    recursive: boolean;
    includeImages: boolean;
    includeVideos: boolean;
    includeGifs: boolean;
  }) => Promise<string[]>;
  pasteClipboardImage: () => Promise<MediaProbe | null>;
  getDroppedFilePath: (file: File) => string;

  probeFiles: (paths: string[]) => Promise<MediaProbe[]>;
  getImageStats: (filePath: string) => Promise<{
    width: number;
    height: number;
    channels: number;
    isOpaque: boolean;
    dominantRgb: { r: number; g: number; b: number };
    paletteHex: string[];
    histogram: { r: number[]; g: number[]; b: number[]; luma: number[] };
    channelStats: Array<{ channel: string; min: number; max: number; mean: number; stdev: number }>;
  }>;
  generateImagePreview: (filePath: string, spec: unknown) => Promise<{
    previewDataUrl: string;
    isReducedResolution: boolean;
    warnings: string[];
  }>;
  generateImageDiff: (pathA: string, pathB: string) => Promise<{
    diffDataUrl: string;
    mae: number;
    changedPixelsPct: number;
  }>;
  prepareVideoPreview: (filePath: string) => Promise<{
    url: string;
    isProxy: boolean;
    note?: string;
  }>;
  extractVideoPreviewFrame: (filePath: string, timeSec: number) => Promise<string>;

  runOcr: (filePath: string, lang?: string) => Promise<OcrResult>;
  detectBarcodes: (filePath: string) => Promise<BarcodeResult[]>;
  findDuplicates: (paths: string[], checkExact: boolean, checkSimilarImages: boolean) => Promise<DuplicateGroup[]>;
  previewBatchRename: (paths: string[], template: string) => Promise<Array<{ oldPath: string; newPath: string; conflict: boolean }>>;
  executeBatchRename: (plan: Array<{ oldPath: string; newPath: string; conflict: boolean }>) => Promise<{ renamed: number; skipped: number; errors: string[] }>;
  trashFilesConfirmed: (paths: string[]) => Promise<{ trashed: number; errors: string[] }>;

  enqueueJob: (input: EnqueueJobInput) => Promise<JobRecord>;
  enqueueBatch: (inputs: EnqueueJobInput[]) => Promise<JobRecord[]>;
  getJobs: () => Promise<JobRecord[]>;
  pauseQueue: () => Promise<boolean>;
  resumeQueue: () => Promise<boolean>;
  isQueuePaused: () => Promise<boolean>;
  cancelJob: (jobId: string) => Promise<boolean>;
  retryJob: (jobId: string) => Promise<JobRecord | null>;
  removeJob: (jobId: string) => Promise<boolean>;
  clearFinishedJobs: () => Promise<number>;
  exportBatchReport: (format: 'csv' | 'txt', batchId?: string) => Promise<string | null>;

  getPresets: () => Promise<PresetItem[]>;
  savePreset: (preset: PresetItem) => Promise<PresetItem[]>;
  deletePreset: (id: string) => Promise<PresetItem[]>;

  getWorkflows: () => Promise<WorkflowDefinition[]>;
  saveWorkflow: (wf: WorkflowDefinition) => Promise<WorkflowDefinition[]>;
  deleteWorkflow: (id: string) => Promise<WorkflowDefinition[]>;

  listModels: () => Promise<ModelCatalogItem[]>;
  downloadModel: (modelId: string) => Promise<ModelCatalogItem>;
  removeModel: (modelId: string) => Promise<boolean>;

  openPathInOs: (filePath: string) => Promise<string>;
  showInExplorer: (filePath: string) => Promise<void>;
  copyText: (text: string) => Promise<void>;
  getThirdPartyNotices: () => Promise<{ licenseText: string; thirdPartyNotices: string }>;
  getFeatureMatrix: () => Promise<FeatureMatrixEntry[]>;
  getLogs: () => Promise<Array<{ timestamp: string; level: string; category: string; jobId?: string; message: string; details?: string }>>;

  onJobsUpdated: (cb: (jobs: JobRecord[]) => void) => () => void;
  onModelDownloadProgress: (cb: (data: { modelId: string; pct: number; downloadedBytes: number; totalBytes: number }) => void) => () => void;
}

const api: MorpheBridgeApi = {
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  getCapabilities: (forceRefresh) => ipcRenderer.invoke('capabilities:get', forceRefresh),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  restoreDefaultSettings: () => ipcRenderer.invoke('settings:restoreDefaults'),
  clearPrivacyData: (targets) => ipcRenderer.invoke('settings:clearPrivacyData', targets),
  exportDiagnostics: () => ipcRenderer.invoke('diagnostics:export'),

  pickFiles: (mode) => ipcRenderer.invoke('dialog:pickFiles', mode),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  saveFileDialog: (defaultName, filters) => ipcRenderer.invoke('dialog:saveFile', defaultName, filters),
  scanFolder: (options) => ipcRenderer.invoke('library:scanFolder', options),
  pasteClipboardImage: () => ipcRenderer.invoke('library:pasteClipboardImage'),
  getDroppedFilePath: (file) => webUtils.getPathForFile(file),

  probeFiles: (paths) => ipcRenderer.invoke('media:probeFiles', paths),
  getImageStats: (filePath) => ipcRenderer.invoke('media:imageStats', filePath),
  generateImagePreview: (filePath, spec) => ipcRenderer.invoke('media:imagePreview', filePath, spec),
  generateImageDiff: (pathA, pathB) => ipcRenderer.invoke('media:imageDiff', pathA, pathB),
  prepareVideoPreview: (filePath) => ipcRenderer.invoke('media:prepareVideoPreview', filePath),
  extractVideoPreviewFrame: (filePath, timeSec) => ipcRenderer.invoke('media:extractVideoFrame', filePath, timeSec),

  runOcr: (filePath, lang) => ipcRenderer.invoke('tools:runOcr', filePath, lang),
  detectBarcodes: (filePath) => ipcRenderer.invoke('tools:detectBarcodes', filePath),
  findDuplicates: (paths, checkExact, checkSimilarImages) =>
    ipcRenderer.invoke('library:findDuplicates', paths, checkExact, checkSimilarImages),
  previewBatchRename: (paths, template) => ipcRenderer.invoke('library:previewRename', paths, template),
  executeBatchRename: (plan) => ipcRenderer.invoke('library:executeRename', plan),
  trashFilesConfirmed: (paths) => ipcRenderer.invoke('library:trashConfirmed', paths),

  enqueueJob: (input) => ipcRenderer.invoke('jobs:enqueue', input),
  enqueueBatch: (inputs) => ipcRenderer.invoke('jobs:enqueueBatch', inputs),
  getJobs: () => ipcRenderer.invoke('jobs:list'),
  pauseQueue: () => ipcRenderer.invoke('jobs:pauseQueue'),
  resumeQueue: () => ipcRenderer.invoke('jobs:resumeQueue'),
  isQueuePaused: () => ipcRenderer.invoke('jobs:isQueuePaused'),
  cancelJob: (jobId) => ipcRenderer.invoke('jobs:cancel', jobId),
  retryJob: (jobId) => ipcRenderer.invoke('jobs:retry', jobId),
  removeJob: (jobId) => ipcRenderer.invoke('jobs:remove', jobId),
  clearFinishedJobs: () => ipcRenderer.invoke('jobs:clearFinished'),
  exportBatchReport: (format, batchId) => ipcRenderer.invoke('jobs:exportReport', format, batchId),

  getPresets: () => ipcRenderer.invoke('presets:list'),
  savePreset: (preset) => ipcRenderer.invoke('presets:save', preset),
  deletePreset: (id) => ipcRenderer.invoke('presets:delete', id),

  getWorkflows: () => ipcRenderer.invoke('workflows:list'),
  saveWorkflow: (wf) => ipcRenderer.invoke('workflows:save', wf),
  deleteWorkflow: (id) => ipcRenderer.invoke('workflows:delete', id),

  listModels: () => ipcRenderer.invoke('models:list'),
  downloadModel: (modelId) => ipcRenderer.invoke('models:download', modelId),
  removeModel: (modelId) => ipcRenderer.invoke('models:remove', modelId),

  openPathInOs: (filePath) => ipcRenderer.invoke('os:openPath', filePath),
  showInExplorer: (filePath) => ipcRenderer.invoke('os:showInExplorer', filePath),
  copyText: (text) => ipcRenderer.invoke('os:copyText', text),
  getThirdPartyNotices: () => ipcRenderer.invoke('app:notices'),
  getFeatureMatrix: () => ipcRenderer.invoke('app:featureMatrix'),
  getLogs: () => ipcRenderer.invoke('app:logs'),

  onJobsUpdated: (cb) => {
    const handler = (_event: Electron.IpcRendererEvent, jobs: JobRecord[]) => cb(jobs);
    ipcRenderer.on('jobs:updated', handler);
    return () => ipcRenderer.removeListener('jobs:updated', handler);
  },
  onModelDownloadProgress: (cb) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      data: { modelId: string; pct: number; downloadedBytes: number; totalBytes: number }
    ) => cb(data);
    ipcRenderer.on('models:progress', handler);
    return () => ipcRenderer.removeListener('models:progress', handler);
  },
};

contextBridge.exposeInMainWorld('morphe', api);
