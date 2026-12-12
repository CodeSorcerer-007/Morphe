# Morphe System Architecture

## Layered Design

Morphe strictly separates user interface, orchestration, media engines, security, and platform capabilities:

1. **UI & Interaction Layer (`src/renderer/`)**
   - React 19 + TypeScript + Tailwind CSS v4.
   - Communicates exclusively over the typed `window.morphe` contextBridge (`src/main/preload.ts`) with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
   - Local file previews load safely through a restricted `morphe-media://` custom scheme supporting HTTP `Range` video seeking only for explicitly imported/output files and sanitized preview cache items.

2. **Application & Orchestration Layer (`src/main/queue/`, `src/main/ipc/`)**
   - `JobQueueManager` executes jobs off the UI thread with configurable concurrency (`Quiet`, `Balanced`, `Maximum`), RAM/heavy-job guarding, pause/resume, per-job cancellation (`AbortController`), retry without overwriting valid outputs, and persistent JSON job history.
   - `SettingsStore` manages versioned configuration, presets, workflows, and privacy cleanup actions.

3. **Media Engine Adapters (`src/main/engines/`)**
   - **Image Engine (`imageEngine.ts`)**: `Sharp` / `libvips 8.18.8` for raster formats + pure TypeScript BMP/ICO codecs + RGBA pixel tone curves + irreversible region redactions + SVG overlays/watermarks/collages/tiles.
   - **Video Engine (`videoEngine.ts`)**: Safe argument-array FFmpeg subprocess execution (`ffmpegRunner.ts`) with live `-progress pipe:1` parsing, Windows `taskkill /T /F` process-tree termination on cancel, 2-pass `vidstab` stabilization, EBU R128 `loudnorm`, SRT subtitle mux/burn-in, and post-encode `ffprobe` stream verification.
   - **GIF Engine (`gifEngine.ts`)**: 2-pass `palettegen` / `paletteuse` optimization, GIF↔Video conversion, frame extraction, and contact sheets.
   - **Local AI Engine (`aiEngine.ts`, `modelManager.ts`)**: `onnxruntime-node` supporting Windows DirectML (`dml`) GPU inference with CPU fallback, tiled image processing, opt-in HTTPS model downloads with disk checks & SHA-256 verification, and non-AI local fallbacks.
   - **OCR, QR & Library Tools (`ocrBarcode.ts`, `libraryOps.ts`)**: `tesseract.js` local OCR, `jsqr` + `@zxing/library` QR/barcode decoding, recursive folder scanning, SHA-256 exact & dHash perceptual duplicate detection, and batch template renaming.

4. **Security & Capability Layer (`src/main/security/`, `src/main/capabilities/`)**
   - `paths.ts`: Path traversal / null-byte validation, symlink resolution, sibling temporary files with atomic rename commits, 0-byte rejection, free disk-space checks, and profile path redaction.
   - `svgSanitizer.ts`: Strips `<script>`, `<foreignObject>`, inline `on*=` attributes, `javascript:` URIs, and remote external links before SVG rasterization.
   - `detector.ts`: Probes OS, CPU, RAM, GPUs (`Win32_VideoController`), FFmpeg encoders (verifying each hardware encoder with a 1-frame null encode), libvips formats, and ONNX DirectML/CPU providers.
