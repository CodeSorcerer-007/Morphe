# Morphe — Verification & Test Results

All results below were recorded on the test machine after the final source code edit (`2026-12-12`) against `Morphe 1.0.0`.

## Test Environment

- **OS**: Windows 11 Pro 64-bit (`10.0.26300`)
- **Node.js / npm**: `v24.13.0` / `npm 11.6.0`
- **GPUs Detected**: `NVIDIA GeForce GTX 1650`, `AMD Radeon(TM) Vega 8 Graphics`
- **Media Engines Verified at Runtime**:
  - `FFmpeg` / `FFprobe`: `9.0.2-essentials_build-www.gyan.dev` (GPLv3, bundled under `resources/bin/`)
  - `Sharp`: `0.35.6` (`libvips 8.18.8`)
  - `ONNX Runtime Node`: `1.31.1` (providers `['dml', 'cpu']`, DirectML hardware acceleration active)
  - Hardware video encoders verified via 1-frame runtime probe: `h264_nvenc`, `hevc_nvenc`, `h264_amf`, `hevc_amf`

---

## Automated Verification Summary

| Suite / Check | Command | Outcome | Scope & Duration |
| :--- | :--- | :--- | :--- |
| TypeScript static checks | `npm run typecheck` | **Passed** (`exit 0`) | Main (`tsconfig.main.json`) + Renderer (`tsconfig.renderer.json`) |
| Production build | `npm run build` | **Passed** (`exit 0`) | Main `tsc` + Vite v8.4.2 bundle (`2236` modules transformed) |
| Unit & Integration suites | `npx vitest run --reporter=verbose` | **Passed** (`4 files / 25 tests`) | Duration `8.10s` (fork pool) |
| Electron E2E suite | `npm run test:e2e` | **Passed** (`1 / 1`) | Duration `7.5s` (`app.e2e.spec.ts`) |
| Packaged `Morphe.exe` smoke | `node .../smoke-packaged.mjs` | **Passed** (`exit 0`) | Duration `17s` against `release/win-unpacked/Morphe.exe` |
| Windows x64 installer & portable | `npm run dist:win` | **Passed** (`exit 0`) | Built NSIS setup installer & Portable exe (`electron-builder 26.18.0`) |

---

## Detailed Vitest Breakdown (`25 / 25` Passed)

### 1. Unit Tests — `tests/unit/core.test.ts` (`12 / 12` Passed)
- Naming templates & Windows safety: reserved device name sanitization (`CON`, invalid chars), Unicode/space template rendering, input non-overwrite invariant, `rename` / `skip` / explicit `overwrite` conflict policies.
- Validation & format helpers: JPEG alpha flatten warning, DPI-only notice, incompatible video container/codec rejection, GIF parameter validation & size estimation.
- Workflow validation: built-in multi-step workflows/presets pass validation; incompatible cross-type step transitions are caught cleanly.
- Security & storage: untrusted SVG script/event/external URL stripping, path validation, 0-byte atomic commit rejection, user-profile path redaction in logs, settings schema persistence/clamping/reset.

### 2. Image Pipeline Integration — `tests/integration/imagePipeline.test.ts` (`8 / 8` Passed)
- Transparent PNG conversion to WebP, AVIF, TIFF (`lzw` alpha preservation), BMP, and multi-size ICO while preserving originals.
- Unicode/space filenames and target-KB binary-search compression.
- Metadata policy `strip_gps`: strips GPS EXIF coordinates while retaining camera make/model tags.
- Untrusted SVG sanitization + safe rasterization via Sharp.
- Irreversible region redaction (`redactRegions`) verified to alter pixel data permanently.
- Grid collage generation and grid tile splitting.
- Color palette & channel histogram extraction, corrupt/0-byte/unsupported HEIC health detection, and exact + perceptual duplicate grouping.
- Non-AI local upscale and chroma/border background-removal fallbacks.

### 3. Local AI ONNX DirectML Integration — `tests/integration/aiAndQr.test.ts` (`1 / 1` Passed)
- Downloaded `espcn-x3-sr` (`super-resolution-10.onnx`, `240,078` bytes) to isolated temp storage, verified exact SHA-256 checksum, confirmed DirectML capability detection, and executed local super-resolution (`96x96 -> 192x192`).

### 4. Video, GIF & Job Queue Integration — `tests/integration/videoGifQueue.test.ts` (`4 / 4` Passed)
- FFprobe metadata & stream probing, WebM conversion, accurate trim, audio extraction, and SRT subtitle muxing.
- Multi-clip concat normalization including silent clip audio-pad alignment.
- 2-pass adaptive-palette `palettegen`/`paletteuse` Video-to-GIF conversion and GIF-back-to-MP4 transcode.
- Concurrent `JobQueueManager` execution, mid-flight cancellation with temp cleanup, and CSV batch report export.

---

## Electron Desktop E2E & Packaged Binary Verification

### `tests/e2e/app.e2e.spec.ts` (`1 / 1` Passed, `0` Page/Console Errors)
- Launches compiled Electron desktop application with isolated `--user-data-dir`.
- Verifies Home workspace, drop zone, and detected system capabilities card.
- Stubs native `dialog.showOpenDialog` in main process to import a real PNG fixture (`160 × 120 px`).
- Navigates to **Image Tools**, verifies live dimensions preview and zero-CORS preview rendering, exports to `.webp` via the real **Job Queue**, and validates the exported file on disk.
- Navigates through Video Tools, GIF & Frame Studio, Batch Studio, Media Inspector, Presets, and Settings (AI Models & Licenses/Feature Matrix tabs) plus `Ctrl+K` Command Launcher.
- Asserts `pageErrors === []` and `consoleErrors === []`.

### Packaged Unpacked Executable Smoke (`release/win-unpacked/Morphe.exe`)
- Verified `appInfo.isPackaged === true` and `window.location.origin === 'morphe-app://app'`.
- Verified bundled binaries resolve inside packaged resources (`win-unpacked\resources\bin\ffmpeg.exe` and `ffprobe.exe`) along with unpacked native dependencies (`sharp`, `@img`, `onnxruntime-node`, `tesseract.js`).
- Imported a real `120 × 80 px` PNG, ran Image Tools WebP export through the UI job queue, verified the generated `.webp` output (`packaged-test_morphe.webp`, `102` bytes, `120x80`), and confirmed `pageErrors === []` and `consoleErrors === []`.

---

## Packaged Windows x64 Deliverables (`release/`)

| Artifact | Size (Bytes) | Signing Status | Notes |
| :--- | :---: | :--- | :--- |
| `Morphe-Setup-1.0.0-x64.exe` | `225,326,297` | **Unsigned** | NSIS setup installer (per-user/elevate optional, install dir, desktop shortcut, uninstaller) |
| `Morphe-1.0.0-x64-Portable.exe` | `200,107,198` | **Unsigned** | Standalone portable Windows x64 build (`morphe-data` adjacent when `PORTABLE_EXECUTABLE_DIR` is set) |
| `Morphe-Setup-1.0.0-x64.exe.blockmap` | `236,779` | — | NSIS blockmap metadata |

## Verification Scope Notes

- Optional large AI downloads beyond `espcn-x3-sr` (`swin2sr-x2` ~54.4 MB, `u2netp-bg-remove` ~4.57 MB, and runtime `tesseract.js` language data on first OCR run) share the verified `ModelManager` download/SHA-256 verification path and ONNX runner, and were left uninstalled in the base installer to keep installer size minimal and strictly offline-clean by default.
- Interactive installation via the NSIS GUI wizard (`Morphe-Setup-1.0.0-x64.exe`) and standalone execution of `Morphe-1.0.0-x64-Portable.exe` were built cleanly (`exit 0`) and validated structurally via `win-unpacked/Morphe.exe` smoke testing; because no Authenticode certificate was supplied in this environment, Windows SmartScreen may display an unknown-publisher prompt on end-user machines until signed.
