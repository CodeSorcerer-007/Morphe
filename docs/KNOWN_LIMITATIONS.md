# Known Limitations & Troubleshooting

## Known Limitations

1. **HEIC/HEIF & Camera RAW Inputs**: Not decoded by the bundled LGPL libvips / GPL FFmpeg Essentials build due to patent/LibRaw licensing constraints. Morphe detects these extensions and displays a clear unsupported status rather than failing silently.
2. **JPEG XL (.jxl)**: Currently unavailable in prebuilt Sharp win32-x64 binaries.
3. **Video Preview Proxy for Non-HTML5 Containers**: Chromium `<video>` plays MP4 (H.264/AV1/VP9) and WebM natively. For `.mkv`, `.avi`, `.mov` with HEVC, or 10-bit streams, Morphe generates an automatic temporary H.264 preview proxy (up to 90s) labeled with a warning badge while still exporting from the full untouched original source.
4. **AI Video Frame Interpolation & Face-Specific Restoration**: Dedicated optical-flow frame interpolation (e.g. RIFE) and face-only restoration models are not bundled by default; frame rate changes use FFmpeg `fps` pacing and video AI upscaling processes frame-by-frame using installed super-resolution ONNX models.
5. **Tesseract OCR Language Data**: English (`eng.traineddata.gz`) is downloaded on first OCR use and cached locally in `%APPDATA%\morphe\models\tessdata` for subsequent offline OCR runs.
6. **Unsigned Windows Installer**: No commercial Authenticode code-signing certificate is configured in this build; Windows SmartScreen may prompt "Windows protected your PC" on first execution until signed with an organization certificate.

## Troubleshooting

- **Hardware Encoder Not Appearing**: Morphe runs a 1-frame runtime test on `nvenc`, `amf`, and `qsv` at startup. Update your GPU driver if NVENC/AMF fails initialization, or switch **Settings → Hardware Acceleration** to **Software Only** for maximum compatibility.
- **Insufficient Disk Space Error**: Large video transcodes, 2-pass stabilization, and AI video frame extraction pre-check available bytes in the temp/output directories. Change **Temporary Folder** in Settings to a drive with more free space.
- **Corrupt / Truncated Input**: Morphe runs `ffprobe` / `sharp` structural validation before queuing. Check **Media Inspector** for detailed error messages without exposing raw wall-of-logs.
