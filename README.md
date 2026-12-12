# Morphe — The Ultimate Windows Image & Video Toolkit

Morphe is a **local-first, offline-capable Windows x64 desktop media utility** built with Electron, React 19, TypeScript, Sharp (libvips), FFmpeg/FFprobe, and ONNX Runtime (Windows DirectML GPU + CPU).

<p align="center">
  <img src="docs/assets/morphe-demo.gif" alt="Morphe — Local-First Windows Media Toolkit Demo" width="780" />
</p>

## Key Capabilities

- **Image Toolkit**: Convert & optimize JPEG (MozJPEG), PNG, WebP, AVIF, TIFF, GIF, BMP, ICO, and sanitized SVG. Smart compression, target-KB iteration, resize/crop/rotate/flip/border, conventional tone/color/sharpen/denoise, irreversible pixel redaction, text/image watermarks, grid collages, contact sheets, tile split/join, EXIF/GPS viewer & stripper, dominant palette & histogram, local OCR (`tesseract.js`), and QR/Barcode scanning.
- **Video Toolkit**: Container/codec separation (MP4, MKV, MOV, WebM, AVI; H.264, H.265, AV1, VP9, MPEG-4), runtime-verified hardware encoders (NVIDIA NVENC, AMD AMF, Intel QSV) with software fallback, CRF/Bitrate/Target-Size/2-pass, frame-accurate & stream-copy trim, split, multi-clip merge with normalization, slideshows, audio extract/replace/loudnorm/denoise, subtitle mux/extract/burn-in, 2-pass `vidstab` stabilization, and stream inspection.
- **GIF & Animation Studio**: 2-pass adaptive palette `Video → GIF`, `GIF → MP4/WebM`, `Images → GIF`, GIF resize/crop/trim/speed/reverse/loop/dither optimization, frame extraction, and contact sheets.
- **Batch Studio & Workflow Builder**: Multi-file & recursive folder batch processing, custom naming templates, linear step-based workflow builder with type/loss validation & dry-run check, exact SHA-256 + perceptual dHash duplicate finder, and batch renamer.
- **Local AI Enhancement (Opt-In)**: DirectML GPU + CPU ONNX Runtime inference for ESPCN 3× & Swin2SR 2× super-resolution and U2-Net-p background removal, with explicit user-initiated downloads, SHA-256 verification, and non-AI local fallbacks.
- **Privacy by Design**: Zero accounts, zero cloud uploads, zero telemetry, safe path validation, SVG script sanitization, atomic temporary writes, and never overwriting source files by default.

## System Requirements

- **OS**: Windows 10 (64-bit, supported current builds) or Windows 11 (64-bit)
- **CPU**: x64 processor (4+ logical cores recommended)
- **RAM**: 8 GB minimum (16 GB recommended for 4K video / AI upscaling)
- **GPU**: Optional DirectX 12 GPU (NVIDIA/AMD/Intel) for DirectML AI acceleration & NVENC/AMF/QSV video encoding; CPU software fallback works on any PC.
- **Runtime**: Self-contained packaged Windows installer and portable `.exe` bundle Electron, libvips, ONNX Runtime, and FFmpeg/FFprobe — no Python, Node.js, or Rust installation required by end users.

## Quick Documentation Map

- [Build & Development Guide](docs/BUILD_AND_DEV.md)
- [User Guide](docs/USER_GUIDE.md)
- [Supported Formats & Codecs](docs/SUPPORTED_FORMATS.md)
- [AI Models & Dependencies](docs/AI_MODELS_AND_DEPENDENCIES.md)
- [Feature-Status Matrix](docs/FEATURE_MATRIX.md)
- [Third-Party Licenses & Notices](docs/THIRD_PARTY_NOTICES.md)
- [Known Limitations & Troubleshooting](docs/KNOWN_LIMITATIONS.md)
- [Automated Test Results](docs/TEST_RESULTS.md)
