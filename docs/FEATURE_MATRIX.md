# Feature-Status Matrix

Status definitions follow strict engineering acceptance criteria: a feature is marked **Implemented** only after end-to-end execution and output verification pass.

| Area | Feature | Status | Notes |
|---|---|---|---|
| Desktop Shell | Windows x64 Electron + React 19 + TS shell, Light/Dark/System themes, Ctrl+K launcher, Keyboard Shortcuts | Implemented | Tested in Playwright Electron E2E |
| File Handling | Drag/drop files & recursive folders, native pickers, clipboard paste, corrupt/truncated detection, duplicate import guard | Implemented | Tested with valid, 0-byte, and malformed fixtures |
| Image Conversion | JPEG, PNG, WebP, AVIF, TIFF, GIF, BMP, ICO, SVG (sanitized) | Implemented | Verified by Sharp + header integration tests |
| Image Formats (Restricted) | HEIC/HEIF & Camera RAW (DNG/CR2/NEF/ARW) & JPEG XL | Unavailable | Patent/LibRaw decoders excluded; reported honestly in UI |
| Image Compression | Lossy/lossless, Smart Compression, Target KB binary search, MozJPEG chroma subsampling, EXIF/GPS strip | Implemented | Auto-orient runs before metadata strip |
| Image Editing | Resize (exact/%/longest/shortest/DPI), Crop (box + numeric), Rotate/Flip, Border/Radius, Watermark, Annotate, Irreversible Redact, Collage/Tiles | Implemented | Pixel-level irreversible redaction verified |
| Image Enhancement | Brightness, contrast, exposure, shadows/highlights, vibrance, temp/tint, gamma, dehaze, levels, sharpen, denoise | Implemented | Conventional deterministic algorithms |
| Image Specialist | EXIF/GPS inspector, dominant palette, 32-bin histogram, pixel RGBA loupe, local OCR (Tesseract), QR/Barcode | Implemented | Local execution only |
| Image AI | Local ONNX DirectML/CPU ESPCN-x3, Swin2SR-x2, U2-Net-p BG removal + non-AI fallbacks | Implemented | Opt-in model download with SHA-256 verification |
| Video Transcode | MP4, MKV, MOV, WebM, AVI; H.264, H.265, AV1, VP9, MPEG-4; NVENC/AMF/QSV/Software; CRF, bitrate, target MB, 2-pass | Implemented | Hardware encoders runtime-probed with 1-frame null encode |
| Video Editing | Trim (stream-copy & frame-accurate), split segments, merge clips with normalize, slideshow, crop/rotate/flip/speed/reverse | Implemented | Real FFmpeg process progress + cancellation |
| Video Audio & Subtitles | Audio extract/mute/replace/loudnorm/afftdn/fade, subtitle extract/mux/burn-in, chapters & stream map | Implemented | Verified via FFprobe output checks |
| Video Enhance & AI | 2-pass `vidstab` stabilization, deinterlace, deblock, deband, denoise, sharpen, preview segment, frame-by-frame AI upscale | Partially implemented | Video AI upscale works frame-by-frame; optical-flow frame interpolation (RIFE) is Planned |
| GIF & Animation | Video→GIF (2-pass palettegen/paletteuse), GIF→MP4/WebM, Images→GIF, optimize, extract frames, contact sheet | Implemented | Verified output frames & metadata |
| Batch & Workflows | Batch rules, naming templates, linear workflow builder (reorder/disable/validate/dry-run/export), duplicate SHA-256 + dHash finder, batch rename | Implemented | Confirmation modal required before moving to Recycle Bin |
| Queue & Reliability | Concurrency profiles, pause/resume/cancel/retry, atomic temp commits, post-run validation, CSV/TXT export, redacted diagnostic export | Implemented | Tested with unit & integration cancellation tests |
| Windows Distribution | Windows x64 NSIS Installer (`Setup.exe`), Portable `.exe`, Start Menu/Desktop shortcuts, clean uninstaller prompt, opt-in HKCU file associations | Implemented | Unsigned installer; documented in README & Known Limitations |
