# Build & Development Instructions

## Architecture Decision

Morphe uses **Electron + React 19 + TypeScript + Vite + Tailwind CSS v4** paired with:
- **Sharp (`libvips 8.18.8`)** via prebuilt N-API binaries for streaming image operations.
- **FFmpeg & FFprobe (`9.0.2`)** via safe argument-array subprocess execution with live `-progress pipe:1` parsing and Windows process-tree termination.
- **ONNX Runtime (`onnxruntime-node 1.31.1`)** via N-API with Windows DirectML (`DirectML.dll`) GPU acceleration and CPU fallback.
- **electron-builder (`26.18.0`)** generating both an NSIS Windows x64 installer (`Setup.exe`) and a standalone Windows x64 Portable `.exe`.

*(Target environment verification showed `rustc`/`cargo` and Windows SDK headers were unavailable for Tauri 2, and NuGet TLS inspection failed under the local proxy certificate for `.NET`, while Node.js v24.13 x64, Sharp, ONNX Runtime DirectML, and FFmpeg 9.0.2 operated reliably.)*

## Directory Structure

- `src/shared/` — Pure TypeScript types, presets, naming templates, format matrix, workflow validator, input validation.
- `src/main/` — Electron main process, strict sandboxed preload bridge, IPC handlers, path/SVG security, capability detector, image/video/GIF/AI/OCR/library engines, persistent job queue, structured logger.
- `src/renderer/` — React 19 UI components, Tailwind v4 design tokens, Zustand state store, and 9 desktop workspaces.
- `tests/` — Vitest unit & real-engine integration tests + Playwright Electron E2E tests.
- `scripts/` — Dev launcher (`dev.mjs`), icon generator (`generate-icon.mjs`), resource staging (`prepare-resources.mjs`).
- `docs/` — User guide, format matrix, notices, feature matrix, limitations, and test report.

## Development Commands

```powershell
# 1. Install dependencies
npm install

# 2. Prepare bundled FFmpeg/FFprobe binaries and Windows app icons
npm run prepare:resources

# 3. Typecheck both main and renderer
npm run typecheck

# 4. Run development mode (Vite + Electron)
npm run dev

# 5. Build production JS/HTML bundles
npm run build

# 6. Run automated unit + integration tests
npm test

# 7. Run Electron E2E UI tests
npm run test:e2e

# 8. Build Windows x64 NSIS Installer + Portable executable
npm run dist:win
```

Output installers are written to `release/`:
- `release/Morphe-Setup-1.0.0-x64.exe` (unsigned NSIS installer)
- `release/Morphe-1.0.0-x64-Portable.exe` (portable executable)
