# Third-Party Notices & Component Inventory

Morphe is distributed under the **GNU General Public License v3.0 or later (`GPL-3.0-or-later`)**, ensuring full license compatibility with the bundled GPLv3 static build of FFmpeg/FFprobe.

## Core Runtime & Desktop Shell

| Component | Version / Source | License | Purpose |
|---|---|---|---|
| **Electron** | ^45.7.0 | MIT | Windows x64 desktop application shell & Chromium media preview |
| **React & ReactDOM** | ^19.3.1 | MIT | Declarative TypeScript UI |
| **Tailwind CSS** | ^4.3.5 | MIT | Utility CSS design tokens & theme engine |
| **Lucide React** | ^1.90.0 | ISC | Vector desktop icons |
| **Zustand** | ^5.1.0 | MIT | Application state store |

## Media & Inspection Engines

| Component | Version / Source | License | Purpose |
|---|---|---|---|
| **FFmpeg & FFprobe** | 9.0.2-essentials_build (Gyan.dev) | GPL-3.0-or-later | Video/audio/GIF transcoding, trimming, merging, stabilization, stream probing |
| **Sharp** | ^0.35.6 | Apache-2.0 | High-speed Node.js native binding to libvips |
| **libvips** (via `@img/sharp-win32-x64`) | 8.18.8 | LGPL-3.0-or-later | Streaming image conversion, resize, crop, color transforms, SVG rasterization |
| **exifr** | ^7.1.3 | MIT | Safe EXIF / GPS / ICC metadata parsing |
| **Tesseract.js** | ^7.0.0 | Apache-2.0 | Local offline optical character recognition |
| **jsQR** | ^1.4.0 | Apache-2.0 | QR code decoding |
| **@zxing/library** | ^0.23.0 | MIT | 1D/2D barcode decoding |

## Local AI Runtime

| Component | Version / Source | License | Purpose |
|---|---|---|---|
| **ONNX Runtime Node** (`onnxruntime-node`) | ^1.31.1 | MIT | Local neural inference via Windows DirectML GPU (`DirectML.dll`) and CPU fallback |

## Optional Downloadable Models (Never Bundled or Downloaded Silently)

| Model | License | Source |
|---|---|---|
| **ONNX ESPCN Super-Resolution (opset-10)** | BSD-3-Clause | https://github.com/onnx/models |
| **Swin2SR Classical 2x SR (`Xenova/swin2SR-classical-sr-x2-64`)** | Apache-2.0 | https://huggingface.co/Xenova/swin2SR-classical-sr-x2-64 |
| **U2-Net-p Subject Segmentation (`u2netp.onnx`)** | Apache-2.0 | https://github.com/danielgatis/rembg |

## FFmpeg Build Notice & Source Availability

The bundled `ffmpeg.exe` and `ffprobe.exe` binaries are unmodified releases from the Gyan.dev FFmpeg Essentials build (`ffmpeg-9.0.2-essentials_build`, `--enable-gpl --enable-version3`). The full license text is included in `resources/licenses/FFMPEG-LICENSE.txt` and `LICENSE`. Corresponding source archives for FFmpeg are available from https://ffmpeg.org/download.html and https://www.gyan.dev/ffmpeg/builds/.
