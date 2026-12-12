export type MediaKind = 'image' | 'video' | 'gif' | 'audio' | 'unknown';

export type MediaHealthStatus =
  | 'ready'
  | 'warning'
  | 'unsupported'
  | 'corrupt'
  | 'encrypted'
  | 'incomplete';

export interface MediaStreamInfo {
  index: number;
  type: 'video' | 'audio' | 'subtitle' | 'data';
  codec: string;
  codecLongName?: string;
  language?: string;
  title?: string;
  isDefault?: boolean;
  width?: number;
  height?: number;
  frameRate?: number;
  isVfr?: boolean;
  bitRateBps?: number;
  pixFmt?: string;
  colorSpace?: string;
  colorTransfer?: string;
  colorPrimaries?: string;
  bitDepth?: number;
  channels?: number;
  sampleRate?: number;
  disposition?: string[];
}

export interface MediaChapterInfo {
  id: number;
  startSec: number;
  endSec: number;
  title?: string;
}

export interface MediaMetadataSummary {
  hasExif: boolean;
  hasGps: boolean;
  gpsLat?: number;
  gpsLon?: number;
  cameraMake?: string;
  cameraModel?: string;
  dateTaken?: string;
  dpiX?: number;
  dpiY?: number;
  iccProfileName?: string;
  orientation?: number;
  tags: Record<string, string | number | boolean>;
}

export interface MediaProbe {
  id: string;
  filePath: string;
  fileName: string;
  ext: string;
  sizeBytes: number;
  modifiedMs: number;
  kind: MediaKind;
  status: MediaHealthStatus;
  statusReason?: string;
  format: string;
  container?: string;
  width?: number;
  height?: number;
  aspectRatio?: string;
  displayAspectRatio?: string;
  durationSec?: number;
  frameRate?: number;
  isVfr?: boolean;
  bitrateBps?: number;
  videoCodec?: string;
  audioCodec?: string;
  bitDepth?: number;
  colorSpace?: string;
  hasAlpha?: boolean;
  rotationDeg?: number;
  isAnimated?: boolean;
  frameCount?: number;
  hdrInfo?: string;
  streams: MediaStreamInfo[];
  chapters: MediaChapterInfo[];
  metadata: MediaMetadataSummary;
  warnings: string[];
  errors: string[];
  thumbnailUrl?: string;
}

export type ImageOutputFormat =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'avif'
  | 'tiff'
  | 'gif'
  | 'bmp'
  | 'ico'
  | 'svg';

export type VideoContainer = 'mp4' | 'mkv' | 'mov' | 'webm' | 'avi';
export type VideoCodec = 'h264' | 'h265' | 'av1' | 'vp9' | 'mpeg4' | 'copy';
export type AudioCodec = 'aac' | 'opus' | 'mp3' | 'flac' | 'vorbis' | 'pcm' | 'copy';

export type PerformanceProfile = 'quiet' | 'balanced' | 'maximum';
export type ConflictPolicy = 'rename' | 'skip' | 'overwrite';
export type ThemeMode = 'system' | 'dark' | 'light';

export interface ModelCatalogItem {
  id: string;
  name: string;
  version: string;
  task: 'upscale' | 'denoise' | 'bg_remove' | 'face_restore' | 'ocr_lang';
  scaleFactor?: number;
  description: string;
  license: string;
  sourceUrl: string;
  downloadUrl: string;
  sha256: string;
  sizeBytes: number;
  fileName: string;
  installed: boolean;
  localPath?: string;
  verified?: boolean;
  inputShapeNote: string;
  limitations: string;
}

export interface VideoEncoderOption {
  id: string;
  label: string;
  codec: Exclude<VideoCodec, 'copy'>;
  isHardware: boolean;
  backend: 'nvenc' | 'qsv' | 'amf' | 'software';
}

export interface CapabilityReport {
  platform: string;
  osVersion: string;
  arch: string;
  cpuModel: string;
  logicalCores: number;
  totalRamBytes: number;
  freeRamBytes: number;
  gpus: Array<{ name: string; vramBytes?: number; driverVersion?: string }>;
  ffmpeg: {
    available: boolean;
    path: string;
    ffprobePath: string;
    version: string;
    isGpl: boolean;
    licenseLabel: string;
    hwaccels: string[];
    videoEncoders: VideoEncoderOption[];
    audioEncoders: string[];
    filters: string[];
    decoders: string[];
  };
  imageEngine: {
    sharpVersion: string;
    libvipsVersion: string;
    supportedInputs: string[];
    supportedOutputs: ImageOutputFormat[];
    heicSupport: 'unavailable' | 'ffmpeg' | 'system';
    rawSupport: 'unavailable' | 'limited';
    jxlSupport: 'unavailable' | 'supported';
  };
  aiEngine: {
    ortAvailable: boolean;
    ortVersion: string;
    availableProviders: string[];
    preferredProvider: 'dml' | 'cpu' | 'none';
    gpuAccelerated: boolean;
    ocrAvailable: boolean;
    qrAvailable: boolean;
    models: ModelCatalogItem[];
  };
  disk: {
    tempDir: string;
    tempFreeBytes: number;
    outputDir: string;
    outputFreeBytes: number;
  };
}

export interface ImageResizeSpec {
  enabled: boolean;
  mode: 'exact' | 'percent' | 'longest' | 'shortest';
  width?: number;
  height?: number;
  percent?: number;
  edgePx?: number;
  keepAspect: boolean;
  fit: 'inside' | 'cover' | 'contain' | 'fill';
  padColor?: string;
  preventUpscale?: boolean;
  dpi?: number;
}

export interface ImageCropSpec {
  enabled: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  unit: 'px' | 'percent';
}

export interface ImageColorSpec {
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
  exposure: number; // -2 to 2 EV
  highlights: number; // -100 to 100
  shadows: number; // -100 to 100
  saturation: number; // -100 to 100
  vibrance: number; // -100 to 100
  temperature: number; // -100 to 100
  tint: number; // -100 to 100
  gamma: number; // 0.3 to 3.0 (default 1.0)
  hue: number; // -180 to 180
  grayscale: boolean;
  sharpen: number; // 0 to 10
  unsharpRadius: number;
  denoise: number; // 0 to 10
  deband: boolean;
  dehaze: number; // 0 to 100
  normalize: boolean;
  levelsBlack: number; // 0..254
  levelsWhite: number; // 1..255
}

export interface ImageWatermarkSpec {
  enabled: boolean;
  mode: 'text' | 'image';
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  color?: string;
  outlineColor?: string;
  opacity: number; // 0..1
  position: 'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'tiled';
  marginPx: number;
  imagePath?: string;
  imageScalePct?: number;
}

export interface RedactRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  mode: 'blur' | 'pixelate' | 'solid';
  strength: number;
  color?: string;
}

export interface ImageAnnotationShape {
  kind: 'rect' | 'arrow' | 'line' | 'text';
  x1: number;
  y1: number;
  x2?: number;
  y2?: number;
  text?: string;
  color: string;
  strokeWidth: number;
  fontSize?: number;
}

export interface ImageOperationSpec {
  kind: 'image_process';
  format: ImageOutputFormat | 'same';
  quality: number; // 1..100
  lossless: boolean;
  smartCompress: boolean;
  smartTarget?: 'balanced' | 'smallest' | 'high_quality' | 'web' | 'email';
  targetSizeKb?: number;
  chromaSubsampling?: '4:4:4' | '4:2:2' | '4:2:0';
  pngEffort?: number;
  webpEffort?: number;
  avifEffort?: number;
  flattenColor?: string;
  colorSpace?: 'keep' | 'srgb' | 'p3' | 'cmyk' | 'grey';
  bitDepth?: 'auto' | 8 | 16;
  metadataMode: 'keep' | 'strip_gps' | 'strip_all';
  preserveTimestamps: boolean;
  rotateDeg: number; // arbitrary or 0/90/180/270
  autoOrient: boolean;
  flipH: boolean;
  flipV: boolean;
  resize: ImageResizeSpec;
  crop: ImageCropSpec;
  border?: {
    enabled: boolean;
    paddingPx: number;
    color: string;
    roundedRadiusPx: number;
  };
  color: ImageColorSpec;
  watermark: ImageWatermarkSpec;
  redactRegions: RedactRegion[];
  annotations: ImageAnnotationShape[];
  icoSizes?: number[];
  ai?: {
    enabled: boolean;
    task: 'upscale' | 'denoise' | 'bg_remove' | 'restore' | 'face_restore';
    modelId?: string;
    scaleFactor?: 2 | 4;
    useNonAiFallback?: boolean;
  };
}

export interface ImageCollageSpec {
  kind: 'image_collage';
  mode: 'grid' | 'contact_sheet' | 'split_tiles' | 'join_tiles';
  columns: number;
  rows?: number;
  gapPx: number;
  paddingPx: number;
  tileWidth?: number;
  tileHeight?: number;
  backgroundColor: string;
  includeLabels?: boolean;
  format: 'png' | 'jpeg' | 'webp';
  quality: number;
}

export interface VideoOperationSpec {
  kind: 'video_process';
  mode: 'simple' | 'advanced';
  container: VideoContainer;
  videoCodec: VideoCodec;
  encoderId?: string;
  qualityMode: 'crf' | 'bitrate' | 'target_size' | 'copy';
  crf: number;
  videoBitrateKbps?: number;
  targetSizeMb?: number;
  twoPass: boolean;
  smartCompress: boolean;
  smartGoal?: 'messaging' | 'email' | 'web' | 'social' | 'mobile' | 'archive' | 'high_quality';
  scale?: {
    enabled: boolean;
    width?: number;
    height?: number;
    mode: 'fit' | 'fill' | 'letterbox';
  };
  fps?: {
    enabled: boolean;
    value: number;
    cfr: boolean;
  };
  trim?: {
    enabled: boolean;
    startSec: number;
    endSec?: number;
    mode: 'stream_copy' | 'reencode_accurate';
  };
  split?: {
    enabled: boolean;
    segmentDurationSec: number;
  };
  crop?: {
    enabled: boolean;
    x: number;
    y: number;
    width: number;
    height: number;
  };
  rotateDeg?: 0 | 90 | 180 | 270;
  flipH?: boolean;
  flipV?: boolean;
  speedFactor?: number;
  reverse?: boolean;
  audio: {
    action: 'copy' | 'encode' | 'extract' | 'mute' | 'replace';
    codec: AudioCodec;
    bitrateKbps: number;
    channels?: 1 | 2 | 6;
    sampleRate?: 44100 | 48000;
    volumeDb?: number;
    fadeInSec?: number;
    fadeOutSec?: number;
    loudnorm?: boolean;
    denoise?: boolean;
    replaceAudioPath?: string;
    extractFormat?: 'mp3' | 'aac' | 'flac' | 'wav' | 'opus';
    trackIndex?: number;
  };
  subtitles: {
    action: 'keep' | 'strip' | 'extract' | 'add_mux' | 'burn_in';
    streamIndex?: number;
    externalSrtPath?: string;
    offsetSec?: number;
    burnFontSize?: number;
    burnColor?: string;
  };
  overlay?: {
    enabled: boolean;
    mode: 'text' | 'image' | 'timestamp';
    text?: string;
    imagePath?: string;
    position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center';
    opacity: number;
  };
  enhance: {
    denoise: number; // 0..10
    deblock: boolean;
    deband: boolean;
    sharpen: number; // 0..5
    deinterlace: boolean;
    stabilize: boolean;
    brightness: number; // -1..1
    contrast: number; // 0..2
    saturation: number; // 0..3
    gamma: number; // 0.5..2.5
  };
  ai?: {
    enabled: boolean;
    task: 'upscale' | 'denoise' | 'interpolate';
    modelId?: string;
    scaleFactor?: 2 | 4;
    targetFps?: number;
    previewDurationSec?: number;
  };
  keepChapters: boolean;
  keepAllAudioTracks: boolean;
  previewSegmentSec?: number;
  extractFrameAtSec?: number;
  extractFrameFormat?: 'png' | 'jpeg' | 'webp';
}

export interface VideoMergeSpec {
  kind: 'video_merge';
  mode: 'concat_clips' | 'slideshow' | 'image_sequence';
  container: VideoContainer;
  videoCodec: Exclude<VideoCodec, 'copy'>;
  encoderId?: string;
  normalize: boolean;
  targetWidth?: number;
  targetHeight?: number;
  targetFps?: number;
  slideDurationSec?: number;
  transition?: 'none' | 'fade';
  transitionDurationSec?: number;
  audioPath?: string;
  crf: number;
}

export interface GifOperationSpec {
  kind: 'gif_process';
  action:
    | 'video_to_gif'
    | 'gif_to_video'
    | 'images_to_gif'
    | 'gif_optimize'
    | 'extract_frames'
    | 'contact_sheet';
  startSec?: number;
  endSec?: number;
  width?: number;
  height?: number;
  fps: number;
  speedFactor: number;
  reverse: boolean;
  loopCount: number; // 0 = infinite, -1 = no loop
  maxColors: number; // 16..256
  dither: 'bayer' | 'floyd_steinberg' | 'sierra2_4a' | 'none';
  lossyLevel?: number; // 0..100
  targetVideoFormat?: 'mp4' | 'webm';
  frameFormat?: 'png' | 'jpeg' | 'webp';
  columns?: number;
  crop?: { enabled: boolean; x: number; y: number; width: number; height: number };
}

export type JobOperationSpec =
  | ImageOperationSpec
  | ImageCollageSpec
  | VideoOperationSpec
  | VideoMergeSpec
  | GifOperationSpec
  | { kind: 'workflow_run'; workflowId: string };

export type JobStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'completed'
  | 'completed_with_warnings'
  | 'failed'
  | 'cancelled'
  | 'skipped';

export interface JobRecord {
  id: string;
  batchId?: string;
  title: string;
  inputPath: string;
  inputPaths?: string[];
  outputPath: string;
  outputDir: string;
  overwrite: boolean;
  conflictPolicy: ConflictPolicy;
  status: JobStatus;
  progressMode: 'determinate' | 'indeterminate';
  progressPct: number;
  currentStep: string;
  elapsedMs: number;
  etaSec?: number;
  inputSizeBytes: number;
  outputSizeBytes?: number;
  warnings: string[];
  errorSummary?: string;
  errorDetails?: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  operation: JobOperationSpec;
}

export interface PresetItem {
  id: string;
  name: string;
  category: 'image' | 'video' | 'gif';
  description: string;
  rationale: string;
  builtIn: boolean;
  operation: JobOperationSpec;
}

export type WorkflowStepKind =
  | 'strip_metadata'
  | 'image_resize'
  | 'image_color'
  | 'image_watermark'
  | 'image_convert_compress'
  | 'video_trim'
  | 'video_scale'
  | 'video_transcode'
  | 'video_audio_normalize'
  | 'video_to_gif';

export interface WorkflowStep {
  id: string;
  kind: WorkflowStepKind;
  label: string;
  enabled: boolean;
  inputType: 'image' | 'video' | 'gif';
  outputType: 'image' | 'video' | 'gif';
  params: Record<string, unknown>;
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  targetMedia: 'image' | 'video';
  outputNamingTemplate: string;
  steps: WorkflowStep[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  stepTypes: Array<{ stepId: string; inputType: string; outputType: string }>;
}

export interface AppSettings {
  schemaVersion: number;
  defaultImageOutputDir: string;
  defaultVideoOutputDir: string;
  tempDir: string;
  namingTemplate: string;
  conflictPolicy: ConflictPolicy;
  defaultImageFormat: ImageOutputFormat;
  defaultImageQuality: number;
  defaultVideoContainer: VideoContainer;
  defaultVideoCodec: Exclude<VideoCodec, 'copy'>;
  defaultVideoCrf: number;
  performanceProfile: PerformanceProfile;
  maxConcurrency: number;
  hwAccelMode: 'auto' | 'nvenc' | 'qsv' | 'amf' | 'software';
  customFfmpegPath: string;
  previewMaxDimension: number;
  previewCacheMaxMb: number;
  theme: ThemeMode;
  language: 'en';
  launchOnStartup: boolean;
  fileAssociationsEnabled: boolean;
  optInDiagnostics: boolean;
  updateChannel: 'stable' | 'beta';
  favoriteTools: string[];
  recentTools: string[];
  recentFiles: string[];
  recentOutputDirs: string[];
  firstRunCompleted: boolean;
}

export interface DuplicateGroup {
  hash: string;
  kind: 'exact' | 'similar';
  similarityPct: number;
  files: Array<{
    filePath: string;
    fileName: string;
    sizeBytes: number;
    width?: number;
    height?: number;
    modifiedMs: number;
  }>;
}

export interface OcrResult {
  text: string;
  confidence: number;
  wordsCount: number;
  language: string;
  source: 'tesseract_local';
}

export interface BarcodeResult {
  format: string;
  text: string;
}

export type FeatureImplementationStatus =
  | 'Implemented'
  | 'Partially implemented'
  | 'Unavailable'
  | 'Planned';

export interface FeatureMatrixEntry {
  area: string;
  feature: string;
  status: FeatureImplementationStatus;
  notes: string;
}
