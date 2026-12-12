# Morphe User Guide

## Installation

1. **Installer (`Morphe-Setup-1.0.0-x64.exe`)**: Double-click to install per-user (no admin required unless choosing a protected directory). Creates a Start Menu shortcut and optional Desktop shortcut. *(Note: This build is unsigned; Windows SmartScreen may ask you to click "More info → Run anyway".)*
2. **Portable (`Morphe-1.0.0-x64-Portable.exe`)**: Run directly from any folder or USB drive. Settings, logs, and downloaded models are stored in a `morphe-data` folder beside the portable executable.
3. **Uninstall**: Use Windows **Installed Apps** or the Start Menu uninstaller. The uninstaller asks explicitly whether to keep or delete your settings, logs, job history, and downloaded AI models.

## Importing Media

- Drag and drop individual files or whole folders anywhere onto the Home or tool workspaces.
- Click **Import Files** (`Ctrl+O`), **Folder** (`Ctrl+Shift+O` for recursive scan), or **Paste Image** (`Ctrl+V`) to import directly from the Windows clipboard.
- Morphe automatically probes files for dimensions, codecs, frame rate, HDR/VFR metadata, EXIF/GPS tags, and corruption or truncation.

## Core Workflows

1. **Image Tools (`Ctrl+2`)**: Use the live **Before/After Split Slider**, **Side-by-Side**, **Pixel Diff**, **100% Zoom**, and **Pixel RGBA Eyedropper** while configuring compression, resize/crop, tone/color, irreversible redaction, watermarks, collages, OCR, or QR scanning.
2. **Video Tools (`Ctrl+3`)**: Switch between **Simple** and **Advanced** modes. Use the scrubber and frame-step buttons to set trim Start/End points or extract still frames. Choose container, codec, hardware encoder (NVENC/AMF/QSV), audio normalization, subtitles, or 2-pass stabilization.
3. **GIF & Frames (`Ctrl+4`)**: Convert video segments to 2-pass adaptive-palette GIFs, convert GIFs back to MP4/WebM, optimize existing GIFs, or extract frame sequences and contact sheets.
4. **Batch Studio (`Ctrl+5`)**: Apply presets across filtered selections, build validated multi-step linear workflows with dry-run verification, scan for exact/visually similar duplicates (with explicit Recycle Bin confirmation), and preview batch renames.
5. **Job Queue (`Ctrl+7`)**: Monitor real progress, pause/resume queue execution, cancel active jobs cleanly without leaving corrupted partial outputs, retry failed jobs, open output files/folders, and export CSV/TXT reports.
