# Build Prompt: The Ultimate Windows Image & Video Toolkit

> **Instructions to the AI developer:** Treat this as a product engineering brief, not a brainstorming exercise. Build a real, installable Windows application. Do not stop at mockups, a landing page, a clickable prototype, or a feature list. Every feature shown as available must work end to end, produce a verifiable result, and handle errors honestly. When a feature depends on a model, codec, GPU, or optional system component, detect that dependency and explain it clearly instead of pretending it is available.

---

## 1. Product vision

Create a premium, highly capable, all-in-one **Windows desktop media utility** that combines the image, video, GIF, and media-processing tools most people currently need several separate applications or websites to perform.

The product should become the user's default place for everyday and advanced media work: compress, convert, resize, edit, enhance, restore, upscale, batch-process, inspect, organize, and export images and videos from one consistent interface.

The core promise is:

**One installation. One workspace. A comprehensive set of dependable media tools. Local processing by default. No unnecessary subscriptions, websites, or scattered utilities.**

This is a utility-first product. Functionality, output quality, reliability, speed, privacy, and predictable results are more important than flashy effects or decorative UI. The product should feel professional enough for advanced users while remaining understandable to a normal Windows user.

Do not claim that the app can recover information that has been permanently destroyed by lossy compression. Explain the difference between lossless decompression, format decoding, and AI-assisted restoration of degraded media. Make realistic promises and show users what each operation can and cannot do.

## 2. Non-negotiable product principles

1. **Real functionality only.** No fake controls, sample-only actions, dead buttons, placeholder output, simulated progress, or features that merely open an unrelated website.
2. **Local-first and private.** Image and video processing should happen on the user's PC by default. Never upload source files without an explicit user action and a clear explanation.
3. **Offline-capable core.** Core operations such as crop, resize, convert, compress, trim, merge, metadata inspection, and standard transcoding must work without an internet connection once the app and its required engines are installed.
4. **No destructive originals.** Never overwrite an input file by default. Use a separate output path, preserve originals, and provide an explicit overwrite option with a warning.
5. **Batch processing is a first-class feature.** Every suitable operation should support multiple files and folders, with per-file status and useful error reporting.
6. **Transparent quality and size controls.** Explain quality settings in understandable terms and expose advanced controls when useful. Show estimated output size only when it is genuinely estimated; show actual size after processing.
7. **Graceful capability detection.** Detect supported codecs, hardware encoders, GPU acceleration, available memory, and installed optional models. Never expose an unavailable option as though it will work.
8. **No arbitrary artificial limits.** Do not impose artificial file-count, resolution, duration, or export limits. Real system limitations should be detected and explained.
9. **Safe operations.** Validate paths and inputs, prevent accidental data loss, handle malformed files, and avoid executing embedded content or scripts from media files.
10. **A cohesive experience.** All tools should share the same file picker, preview, queue, settings conventions, output management, notifications, and visual language.

## 3. Platform and technical direction

Build a genuine Windows desktop application for **Windows 10 (supported current builds) and Windows 11, 64-bit**. Choose the stack that gives the best balance of native Windows integration, maintainability, performance, packaging, and access to mature media libraries.

A suitable starting architecture is:

- **Desktop shell:** Tauri 2 with Rust, or a well-justified native Windows stack such as .NET with WinUI/WPF. Choose one architecture and explain the decision briefly.
- **Interface:** React + TypeScript if using Tauri; use a maintainable component system and strict type checking.
- **Image pipeline:** Use mature, actively maintained libraries such as libvips, ImageMagick, or equivalent where appropriate. Choose the right engine for each operation rather than forcing every task through one library.
- **Video pipeline:** Use FFmpeg/FFprobe as the primary media engine, subject to the selected build's licensing obligations. Bundle or acquire dependencies in a legally compliant way and provide accurate third-party notices.
- **AI enhancement:** Use local inference through a suitable runtime such as ONNX Runtime, DirectML, or another well-supported Windows-compatible inference backend. Choose models based on actual licensing, quality, performance, and hardware support.
- **Metadata and media inspection:** Use reliable parsers and probing tools. Treat metadata as untrusted input.
- **Background processing:** Run long-running jobs outside the UI thread. Use cancellable worker processes or task workers with controlled concurrency.

These are implementation directions, not permission to ship incompatible or unlicensed dependencies. Verify each dependency's current license and redistribution terms before bundling it. Include a third-party licenses / notices screen and ship all required notices.

### Architecture requirements

Separate the application into clear layers:

- UI and interaction layer.
- Application/service layer for commands, settings, job orchestration, and validation.
- Media engine adapters for image, video, metadata, and AI workloads.
- Background job queue and worker management.
- File system and output management layer.
- Capability detection layer for codecs, hardware acceleration, models, and system resources.
- Logging, diagnostics, and crash/error reporting that do not expose private file contents.

Use a stable internal job format so that operations can be queued, cancelled, retried, monitored, and eventually composed into workflows. Never freeze the UI during a transcode or enhancement job.

## 4. Essential application experience

The application should open quickly and make its main actions obvious. Design a clean, premium, desktop-first interface with restrained styling, excellent spacing, clear hierarchy, and useful information density.

### Main navigation

Create an understandable navigation structure. Suggested areas:

- **Home** — drop files, choose a common task, resume recent jobs, and access presets.
- **Image Tools** — image editing, compression, conversion, enhancement, and batch actions.
- **Video Tools** — video editing, transcoding, compression, enhancement, and extraction.
- **GIF & Animation** — GIF creation, optimization, conversion, and frame tools.
- **Batch Studio** — multi-file and folder workflows.
- **Media Inspector** — technical details, metadata, streams, codecs, and file health.
- **Job Queue** — current, waiting, completed, failed, and cancelled jobs.
- **Presets & Workflows** — saved settings and repeatable multi-step operations.
- **Settings** — performance, paths, privacy, models, updates, and diagnostics.

The navigation can be improved if there is a clearer structure, but do not bury common operations in deeply nested menus.

### Import and file handling

Support:

- Drag-and-drop files and folders onto the window.
- Multi-select through the native Windows file picker.
- Add files from File Explorer using a documented context-menu integration if practical.
- Paste an image from the clipboard where the format and permissions allow it.
- Import a frame or image from a video.
- Add entire folders recursively, with optional file-type filters.
- Clear warnings for unsupported, corrupt, encrypted, or incomplete inputs.
- Duplicate-file detection for batch jobs, with user-controlled behavior.

For every imported item, show a thumbnail or preview when possible, filename, format, dimensions or resolution, duration where relevant, file size, and processing status.

### Preview and comparison

Provide:

- Before/after image comparison with split slider and side-by-side modes.
- Zoom, pan, fit-to-window, 100% view, and pixel-level inspection for images.
- Video preview with timeline scrubbing, play/pause, frame stepping, and timestamp display.
- Source/output technical details beside the preview.
- A clear indication when the preview is reduced-resolution or otherwise not identical to the final export.
- Preview generation that does not modify the original media.

### Job queue

The queue must support:

- Progress reporting based on actual engine progress where available.
- Current step and elapsed time.
- Pause, resume, cancel, retry, and remove actions where technically supported.
- Per-file result, output location, output size, and error details.
- Open output folder and open output file actions.
- A final summary for batch runs: succeeded, failed, skipped, and total saved space.
- Concurrency controls to balance speed and responsiveness.
- Persistent job history, with a setting to clear history.

Never fabricate a percentage when an engine cannot provide meaningful progress. In those cases, show an honest indeterminate progress state and the current operation.

---

# 5. Image toolkit — required feature set

Organize image tools into clear, searchable categories. Make suitable operations available for both one image and a batch of images.

## 5.1 Image formats and conversion

Support widely used formats wherever the selected libraries and Windows environment can reliably handle them:

- JPEG / JPG
- PNG
- WebP
- AVIF
- BMP
- TIFF
- GIF (static frame and animated workflows where applicable)
- ICO
- SVG (safe rasterization and export; do not execute scripts or external references)
- HEIF / HEIC when a legally distributable decoder is available
- RAW camera formats through a suitable supported decoder, with clear coverage limitations
- JPEG XL only when the selected engine/build supports it reliably

Requirements:

- Convert between supported formats.
- Preserve transparency when the destination format supports it.
- Warn before transparency is flattened.
- Offer background color selection when flattening transparency.
- Preserve color profiles when possible and offer explicit color-space conversion.
- Support bit depth and alpha-channel settings where relevant.
- Show format-specific options without overwhelming beginners.
- Report unsupported features or metadata that cannot be preserved during conversion.

## 5.2 Compression and optimization

Build a proper image compression workspace:

- Lossy and lossless compression where supported by the format.
- JPEG quality control and chroma-subsampling options for advanced users.
- PNG optimization and lossless recompression.
- WebP and AVIF quality / effort controls where supported.
- Metadata removal options, including EXIF, GPS, comments, and thumbnails.
- Preserve orientation correctly when removing EXIF orientation metadata.
- Resize during compression.
- Batch compression with a target file size or target maximum dimensions.
- Presets such as smallest file, balanced, high quality, lossless, web, email, and social sharing.
- Before/after file size, percentage reduction, and image-quality preview.
- Option to retain metadata, strip selected metadata, or strip all removable metadata.
- Avoid claiming a guaranteed output size when the encoder cannot guarantee it.

Include a **smart compression** mode that selects sensible settings based on source format, dimensions, content, transparency, and the user's target. Let the user inspect and override the chosen settings.

## 5.3 Resize, crop, and transform

- Resize by exact width and height.
- Resize by percentage or longest/shortest edge.
- Maintain aspect ratio or unlock dimensions.
- Presets for common display, print, web, and social dimensions.
- Crop with freeform and aspect-ratio presets.
- Rotate by 90-degree increments and arbitrary angles where supported.
- Flip horizontally and vertically.
- Perspective correction where a reliable implementation is available.
- Canvas expansion and padding.
- Fit, fill, contain, and cover modes.
- Batch resize and crop with a consistent rule.
- Print size and DPI/PPI metadata controls, with a clear explanation that changing DPI metadata alone does not add pixels.

## 5.4 Image quality enhancement and restoration

Provide conventional enhancement tools and optional AI-powered tools as distinct operations:

**Conventional tools**
- Brightness, contrast, exposure, highlights, shadows, saturation, vibrance, temperature, tint, gamma, hue, and white balance.
- Curves and levels where practical.
- Sharpening and unsharp mask.
- Denoising and deblocking.
- Debanding and artifact reduction where supported.
- Dehazing and local contrast where practical.
- Color correction and grayscale conversion.
- Lens/orientation corrections where metadata and supported profiles allow it.

**AI-assisted tools**
- Image super-resolution / upscaling.
- Face-aware restoration only as an optional, clearly identified operation.
- General photo restoration for degraded images.
- Denoising.
- Deblurring where a suitable model is available.
- JPEG artifact reduction.
- Old-photo enhancement and colorization as optional creative tools.
- Background removal and subject segmentation.
- Object removal / inpainting with a selection mask.
- Automatic subject selection where a suitable model is installed.

Requirements:

- Make it clear which operations use AI and which use traditional algorithms.
- Let the user choose scale factors and quality/performance presets for AI upscaling.
- Preserve source dimensions unless the user explicitly requests a change.
- Provide model management: model name, version, size, license, source, checksum, download status, and removal option.
- Do not silently download multi-gigabyte models. Ask the user first and show disk-space requirements.
- Do not claim that AI reconstruction restores the exact original details. Label generated or inferred detail as AI-enhanced.
- Offer a non-AI fallback when possible.
- Keep model execution local unless the user explicitly chooses a cloud provider in a future, separately consented feature.

## 5.5 Image editing utilities

- Add text with font, size, alignment, color, opacity, outline, and placement controls.
- Add shapes, arrows, lines, and simple annotations.
- Watermark text or image, tiled or positioned, with opacity and scale controls.
- Blur, pixelate, or redact selected regions.
- Border, frame, rounded-corner, and padding tools.
- Color picker and pixel information.
- Palette extraction and dominant-color analysis.
- Image comparison and difference view.
- Contact sheet creation.
- Collage and simple grid layouts.
- Split an image into tiles and combine tiles where dimensions and formats are compatible.
- Remove or edit metadata.
- Rename files using templates and sequential numbering.

For redaction, provide a clearly labeled irreversible export operation and a safe preview. Do not merely draw a visual overlay while leaving the original sensitive pixels recoverable in the exported file.

## 5.6 Image information and specialist tools

- Show dimensions, aspect ratio, file size, format, bit depth, color space, alpha, ICC profile, and available metadata.
- EXIF viewer and editor where safe and supported.
- GPS metadata viewer and remover, with privacy warnings.
- Histogram and basic image statistics.
- OCR text extraction using a local OCR engine where available.
- QR code and barcode detection from images.
- Duplicate and visually similar image detection using optional perceptual hashing.
- Corrupt-image checks and clear diagnostics.
- Extract frames from animated images.
- Create an image from a selected video frame.

---

# 6. Video toolkit — required feature set

Video work must be robust. Use mature media engines and expose a practical simple mode plus an advanced mode. Do not attempt to implement a video codec from scratch.

## 6.1 Video formats, codecs, and containers

Support common containers and codecs where the selected FFmpeg build and legal distribution terms permit:

**Containers:** MP4, MKV, MOV, WebM, AVI, and other widely used formats when supported.

**Video codecs:** H.264/AVC, H.265/HEVC, AV1, VP9, MPEG-4 Part 2, and additional codecs exposed by the installed engine.

**Audio codecs:** AAC, Opus, MP3, FLAC, Vorbis, PCM, and other codecs exposed by the installed engine.

Requirements:

- Separate container format from video and audio codec in the UI.
- Display the actual codecs and streams in the source and output.
- Detect encoder/decoder availability at runtime.
- Make hardware and software encoding choices explicit.
- Handle variable frame rate, constant frame rate, time bases, rotation metadata, and audio synchronization correctly.
- Preserve subtitles, chapters, and multiple audio tracks when the user chooses to copy them and the target container supports them.
- Explain when a conversion requires re-encoding and may reduce quality.

## 6.2 Video compression and transcoding

- Compress video with target quality, bitrate, or target-size modes where technically feasible.
- Presets for messaging, email, web upload, social media, mobile playback, archive, and high quality.
- H.264, H.265, AV1, VP9, and other available codec selection.
- Constant Rate Factor / quality-based mode where the encoder supports it.
- Average and variable bitrate options when supported.
- Resolution scaling and frame-rate conversion.
- Audio bitrate, codec, channel count, sample rate, and passthrough controls.
- Two-pass encoding when supported and useful.
- Hardware encoding through available NVIDIA NVENC, Intel Quick Sync, AMD AMF, or other detected backends.
- Software encoding fallback.
- Estimate output size from bitrate and duration only where a meaningful estimate can be calculated.
- Show final size, size reduction, duration, and codec details.
- A smart compression mode that recommends a codec/preset based on source properties and user goal.
- A clear warning before settings that may cause a substantial quality loss.

## 6.3 Basic video editing

- Trim and cut by timestamps.
- Frame-accurate or best-supported accurate seeking and trimming, with the exact behavior explained for stream-copy versus re-encoded cuts.
- Split video into multiple segments.
- Merge compatible clips, with options to normalize resolution, frame rate, orientation, audio, and encoding.
- Join clips with optional transitions only if genuinely implemented.
- Crop, resize, rotate, and flip.
- Change playback speed, including slow motion and fast motion.
- Reverse video if the engine can do so reliably.
- Extract audio from video.
- Mute, remove, replace, or add an audio track.
- Adjust volume and audio fade-in/fade-out.
- Extract a frame as an image.
- Create thumbnails and contact sheets.
- Add text, image watermark, logo, or timestamp overlays.
- Add letterbox/pillarbox padding or crop to a target aspect ratio.
- Change frame rate with correct frame pacing.
- Create a video from a sequence of still images.
- Create a simple slideshow with duration, transitions, and optional audio.

For multi-clip editing, keep the scope realistic: deliver a dependable utility editor, not a non-linear editing suite clone. Prioritize precise trim, crop, merge, conversion, and export reliability over complex timeline effects.

## 6.4 Video enhancement and restoration

**Conventional processing**
- Denoise and reduce compression artifacts.
- Sharpen with adjustable strength.
- Adjust exposure, brightness, contrast, saturation, temperature, tint, gamma, highlights, and shadows.
- Stabilization with a preview or analysis phase where supported.
- Deinterlace.
- Deband where supported.
- Correct rotation and orientation.
- Normalize audio loudness where a dependable analysis method is available.
- Reduce background noise using a suitable audio filter where available.

**AI-assisted processing**
- AI video upscaling.
- Frame interpolation / frame-rate enhancement.
- AI denoising and restoration.
- AI deblurring where supported.
- Face enhancement only as an optional, clearly identified operation.
- Optional background removal / segmentation when a suitable video-capable model exists.

Requirements:

- Make AI video processing opt-in and clearly identify its compute and storage requirements.
- Provide low, balanced, and high-quality presets where the selected model supports them.
- Let users process a short preview segment before committing to an entire large video.
- Estimate disk space and processing demands before starting when possible.
- Do not promise real-time processing unless measured on the user's hardware.
- Support cancellation and clean up temporary files safely.

## 6.5 Subtitles, audio, and streams

- Detect and list embedded subtitle streams.
- Extract subtitle tracks where supported.
- Add external SRT and other supported subtitle formats.
- Adjust subtitle offset and select subtitle stream.
- Burn subtitles into video with style controls where supported.
- OCR hardcoded subtitles only if a suitable OCR workflow is implemented; label it experimental if accuracy is uncertain.
- Extract, replace, remove, or copy audio streams.
- Select language and default audio track where metadata is available.
- Preserve multiple audio tracks and chapters where the destination format allows it.
- Show a stream map before export in advanced mode.

## 6.6 Video diagnostics and information

- Display duration, file size, container, video codec, audio codec, resolution, aspect ratio, frame rate, average bitrate, color space, bit depth, HDR metadata when available, audio channels, sample rate, subtitles, and chapters.
- Show rotation and display-aspect-ratio information.
- Inspect keyframes and basic stream properties.
- Generate a technical report that the user can copy or save.
- Detect corrupt/truncated inputs and show the relevant engine error without exposing an unreadable wall of logs.

---

# 7. GIF, animation, and frame tools

Provide a dedicated area for short animations and frame sequences:

- Convert video segments to GIF.
- Convert GIF to MP4 or WebM where supported.
- Create GIF from a set of images.
- Resize, crop, trim, reverse, and change playback speed.
- Set frame rate and loop behavior.
- Optimize palette and lossy/lossless settings where supported.
- Reduce file size through dimensions, frame rate, color count, and dithering controls.
- Extract frames from GIF and supported animated formats.
- Create a contact sheet from video or animation frames.
- Export an image sequence from video.
- Rebuild a video from a numbered image sequence.
- Preview animation timing and loop behavior accurately.

---

# 8. Batch Studio and workflow automation

This is one of the product's most important differentiators. Make it powerful without making it complicated.

## 8.1 Batch operations

Every eligible image/video operation should be available for multiple files and folders. Include:

- Apply one configuration to all selected files.
- Apply rules based on file type, extension, dimensions, duration, or folder.
- Per-file overrides.
- Output naming templates, variables, and sequential numbering.
- Keep folder structure, flatten output, or define a custom directory structure.
- Skip existing outputs, rename conflicts, or ask before replacing.
- Filter supported and unsupported files before starting.
- Save and reuse batch configurations.
- Export a CSV or text report of job results.

## 8.2 Workflow builder

Create a straightforward step-based workflow editor for chained operations. Example:

`Import folder → Remove GPS metadata → Resize to 1920 px wide → Convert to WebP → Compress → Save to output folder`

Video example:

`Import folder → Trim first/last segment using saved rule → Downscale to 1080p → Encode H.265 → Normalize audio → Save with suffix`

Requirements:

- Reorder, edit, disable, and remove steps.
- Validate incompatible steps before execution.
- Show the expected input/output type at each step.
- Allow a workflow to be saved, renamed, duplicated, imported, and exported in a documented format.
- Provide a small library of useful built-in workflows.
- Make it clear when a workflow requires re-encoding or may lose metadata/quality.
- Support a dry-run/validation mode that checks inputs and settings without changing files.

Do not build a complex visual node editor unless it materially improves usability. A clear linear workflow builder is preferred.

## 8.3 Presets

Include useful presets that are editable and saveable. Examples:

- Image: Web, email, messaging, social media, thumbnail, print, lossless archive, maximum compression, high quality.
- Video: email, messaging, web upload, mobile, 720p, 1080p, 4K archive, small file, high quality, audio-only.
- GIF: small file, smooth motion, high quality, social sharing.

Avoid pretending one preset is optimal for all media. Display the key choices behind each preset and allow users to customize them.

---

# 9. Media library and file organization helpers

Include practical utilities that complement processing:

- Recent files and recent output folders.
- Search and filter the current import list by filename, format, dimensions, duration, and status.
- Sort by name, size, date, dimensions, duration, and format.
- Rename files in batches using templates.
- Detect exact duplicates using cryptographic hashes.
- Detect visually similar images using optional perceptual hashes; show confidence and let the user review before deletion.
- Find unusually large files and identify candidates for compression.
- Compare two files and display their properties side by side.
- Open the containing folder in Windows File Explorer.
- Copy file path and media details.

Do not automatically delete files. Any deletion or cleanup action must show exactly which files will be affected and require explicit confirmation.

---

# 10. Performance, hardware acceleration, and resource management

The app must adapt to the user's PC rather than assume a powerful GPU.

- Detect CPU, logical cores, RAM, GPU(s), available VRAM where possible, Windows version, and relevant codec/encoder capabilities.
- Detect NVIDIA NVENC, Intel Quick Sync, AMD AMF, and supported Windows acceleration backends where available.
- Prefer a reliable automatic selection, but let advanced users choose an encoder.
- Provide software-only mode for compatibility and troubleshooting.
- Let users limit worker concurrency and resource usage.
- Avoid launching too many memory-intensive jobs simultaneously.
- Detect insufficient disk space before jobs that need large temporary files.
- Use a configurable temporary directory and clean up abandoned temporary files safely.
- Keep the UI responsive throughout processing.
- Show when an AI task is CPU-bound, GPU-accelerated, or running with a fallback backend.
- Measure performance honestly; never display invented speedups or benchmark claims.

Add a simple performance profile:

- **Quiet / Low resource** — fewer parallel tasks, reduced resource contention.
- **Balanced** — sensible automatic settings.
- **Maximum throughput** — higher concurrency when system resources permit.

---

# 11. Privacy, security, and data integrity

Privacy must be a product feature, not merely a marketing claim.

- No account required for local functionality.
- No analytics or telemetry by default. Any optional diagnostics must be opt-in, explain what is collected, and exclude file contents and private paths wherever possible.
- No cloud upload by default.
- No remote processing without explicit, per-feature user consent.
- Do not scan unrelated folders or index the whole PC without the user's action.
- Do not collect EXIF/GPS data for analytics.
- Keep settings and job history local.
- Provide clear controls to clear recent-file history, job history, logs, cached previews, downloaded models, and temporary files.
- Use safe file handling and validate all paths.
- Treat imported files, metadata, embedded thumbnails, subtitles, SVGs, and filenames as untrusted input.
- Avoid shell command construction from user-controlled strings. Use safe process APIs and argument escaping.
- Run media engines with the least privileges practical.
- Handle symlinks, path traversal, malformed metadata, and unusually large inputs safely.
- Do not execute scripts embedded in media or SVG files.
- Preserve original file timestamps/metadata only when the user requests it and the operation supports it safely.
- Write outputs atomically where practical so interrupted jobs do not leave apparently complete corrupted files.

---

# 12. Settings and customization

Provide a complete Settings area with:

- Default image output folder.
- Default video output folder.
- Default temporary/cache folder.
- Output naming rules.
- Default formats and quality preferences.
- Default overwrite/conflict behavior.
- Worker concurrency and resource profile.
- Hardware acceleration selection.
- Preview quality and cache size.
- AI model downloads, updates, licenses, and removal.
- Optional integrations and supported codec information.
- Theme: light, dark, and system.
- Language-ready architecture, even if the first release ships in English only.
- Startup behavior and optional file associations.
- Update channel and update controls.
- Privacy and diagnostic preferences.
- Restore defaults.

Persist settings safely and migrate configuration across application updates.

---

# 13. UX and visual design direction

Create a polished, premium Windows utility. Avoid generic AI-generated dashboard styling, excessive gradients, glowing borders, giant empty cards, unnecessary animations, or a web-admin look.

Design qualities:

- Professional, minimal, precise, and visually calm.
- Strong typography and clear spacing.
- Neutral base palette with one restrained accent color.
- Excellent dark mode and a considered light mode.
- Native-feeling Windows interactions and keyboard support.
- Clear icons with consistent semantics.
- Dense enough for power users without overwhelming beginners.
- Subtle transitions only where they improve orientation or feedback.
- Consistent control behavior across image, video, and batch tools.

### Essential UX details

- Global search / command launcher to find a tool quickly.
- Recently used tools and pinned favorites.
- Tooltips that explain unfamiliar terms.
- Beginner and advanced settings views where appropriate.
- Useful empty states with real actions.
- Clear validation before processing.
- Helpful errors with a suggested next step.
- Confirmations for destructive or expensive operations.
- Keyboard shortcuts for common actions, with a shortcut reference screen.
- High-DPI and multi-monitor support.
- Responsive layout for typical laptop and desktop window sizes.
- Accessible contrast, focus indicators, keyboard navigation, and screen-reader labels where supported.

Do not hide critical options behind hover-only controls. Ensure all important actions remain discoverable.

---

# 14. Reliability and failure handling

Media applications encounter malformed, unusual, and partially supported files. Reliability is essential.

Implement:

- File validation before processing.
- Accurate capability checks before presenting export choices.
- Meaningful handling of unsupported codecs, corrupted files, missing dependencies, and interrupted jobs.
- Safe cancellation and process termination.
- Retry behavior that does not overwrite valid outputs.
- Temporary-file cleanup after failure or cancellation.
- Checks that an output exists, is non-empty, and can be probed/opened after processing.
- A clear distinction between completed, completed with warnings, failed, cancelled, and skipped.
- Human-readable error summaries with expandable technical details.
- Structured logs with job IDs and timestamps.
- A diagnostic export that the user can review before sharing; redact personal paths where possible.

Never report a job as successful only because an external process exited. Validate the output to the extent practical.

---

# 15. Licensing, codecs, models, and updates

This application may depend on third-party multimedia libraries, codecs, and AI models. Handle these responsibly.

- Check the actual license and redistribution obligations of every dependency, codec build, and model.
- Do not bundle a component whose license conflicts with the product's distribution model.
- Provide third-party notices and a component/version inventory.
- Clearly distinguish bundled features from optional downloadable engines, codecs, and models.
- Explain when a feature is unavailable because a codec or model cannot legally or technically be bundled.
- Verify download source, HTTPS transport, checksums/signatures where available, and model file integrity.
- Do not silently replace a model or engine with a different one after an update.
- Provide a changelog and rollback/recovery strategy for failed application updates where feasible.
- Use signed installers and signed updates when the release infrastructure supports it.

Do not make blanket claims such as "supports every format". Publish an accurate, runtime-aware compatibility list.

---

# 16. Windows installation and distribution

The final product must be straightforward to install and uninstall on a normal Windows PC.

Deliver:

1. A production build for Windows x64.
2. A signed installer if signing credentials are available; otherwise produce a clean installer and clearly state that it is unsigned.
3. A portable build if the chosen framework supports it reliably.
4. A proper Start Menu entry and optional desktop shortcut.
5. A clean uninstaller that removes application files and offers a clear choice about whether to retain user settings, logs, downloaded models, and job history.
6. Correct file associations only when the user opts in.
7. No requirement for the user to install Python, Node.js, Rust, FFmpeg, or developer tools manually for the normal packaged release unless that dependency is intentionally external and prominently documented.
8. A first-run setup that checks essential components and explains optional model downloads without forcing them.
9. A simple version/update screen.
10. A README explaining installation, supported Windows versions, minimum/recommended system requirements, limitations, and troubleshooting.

The installer must not bundle unnecessary development files, source maps, test fixtures, caches, or debug binaries.

---

# 17. Testing and quality assurance

Create a proper test strategy. Do not rely only on visual inspection or a successful local demo.

## 17.1 Automated tests

- Unit tests for settings, validation, presets, naming templates, workflow parsing, and job-state transitions.
- Integration tests for image conversions, metadata handling, video probing, transcoding, trimming, merging, and output validation.
- Tests for cancellation, retry, missing codecs, malformed inputs, and insufficient disk space.
- Tests for batch operations with mixed supported and unsupported files.
- Tests for paths with spaces, Unicode, long filenames, and Windows-specific path edge cases.
- UI tests for critical user journeys where practical.
- Regression fixtures for output dimensions, frame rate, duration, audio presence, transparency, and metadata behavior.

## 17.2 Manual test matrix

Test at minimum:

- Small and very large images.
- Transparent PNG and WebP.
- JPEG with EXIF orientation and GPS metadata.
- Animated GIF.
- High-resolution images.
- A range of video containers and codecs.
- Variable-frame-rate phone recordings.
- Portrait video with rotation metadata.
- Videos with multiple audio tracks and subtitles.
- Videos with no audio.
- Corrupt and truncated files.
- Long videos and large temporary-file workloads.
- A PC without a supported discrete GPU.
- Hardware acceleration when available, plus software fallback.
- AI features with a supported GPU and with CPU fallback if supported.

Use legally usable test media. Do not include private or copyrighted user material in test fixtures.

## 17.3 Acceptance criteria

A feature is complete only when:

- The user can select valid input files.
- The UI validates the requested settings.
- The real processing engine runs.
- The output is written to the expected destination.
- The output can be probed or opened successfully.
- The UI reports the actual result and any limitations.
- Errors and cancellations leave the source intact and do not mark partial output as complete.

Create a feature-status matrix with **Implemented**, **Partially implemented**, **Unavailable**, or **Planned** for every major feature. Do not label an item implemented until it passes its acceptance tests.

---

# 18. Build and delivery requirements

Work in practical development stages, but deliver a working application rather than stopping after the first stage.

### Stage 1 — Foundation

- Establish the desktop architecture and build pipeline.
- Implement the main shell, navigation, theme, file import, preview framework, settings, and job queue.
- Integrate the image and video engines.
- Implement capability detection and structured error handling.

### Stage 2 — Core image tools

- Conversion, compression, resize, crop, rotate, metadata, batch processing, and before/after preview.
- Add image editing and conventional enhancement tools.

### Stage 3 — Core video tools

- Probe, transcode, compress, trim, split, merge, extract audio, extract frames, subtitles, and batch processing.
- Add hardware acceleration detection and reliable fallback.

### Stage 4 — Advanced tools

- AI image enhancement and restoration.
- AI video enhancement where a valid local model and reliable pipeline are available.
- GIF tools, OCR, background removal, object removal, and advanced analysis.

### Stage 5 — Workflow and polish

- Workflow builder, presets, media inspector, duplicate detection, keyboard shortcuts, diagnostics, and accessibility.
- Optimize startup, memory use, previews, and queue responsiveness.

### Stage 6 — Release

- Run the test matrix.
- Fix release-blocking issues.
- Build and test the Windows installer on a clean Windows environment.
- Verify installation, upgrade, repair if supported, and uninstall.
- Produce documentation, licenses, changelog, and feature-status matrix.

### Required final deliverables

Provide all of the following:

- Complete application source code.
- A working Windows x64 installer.
- A portable build if supported.
- A clear project directory structure.
- Build and development instructions.
- Installation and user guide.
- Supported format / codec matrix.
- Third-party license and notices file.
- AI model and dependency documentation.
- Automated test suite and test results.
- Feature-status matrix identifying any incomplete or unavailable items.
- Known limitations and troubleshooting guide.

Do not claim to have built an installer, run tests, or verified a feature unless you actually did so. Include exact commands used to build and test the release.

---

# 19. Definition of a successful product

The finished application should let a user perform the overwhelming majority of common image and video utility tasks without needing to open a separate compression website, converter, resizer, basic editor, GIF maker, metadata viewer, or routine transcoding utility.

A successful first release must be exceptionally reliable at its core operations:

- Import and inspect media.
- Convert formats.
- Compress images and videos.
- Resize and crop images and videos.
- Trim and merge videos.
- Extract audio, frames, and thumbnails.
- Process entire folders in batches.
- Preserve originals and report accurate results.
- Use hardware acceleration when available and fall back safely.
- Run core operations offline.

Advanced AI restoration and enhancement are valuable differentiators, but they must never compromise the reliability of core media operations. Prefer a smaller set of genuinely excellent, verified tools over a huge menu of unfinished features.

## 20. Final instructions to the AI developer

Before coding, inspect the target environment, identify available build tools, and choose a stack that can produce a real Windows desktop release. Then implement the product in the repository.

Do not respond with only a proposal, architecture diagram, screenshots, or a list of planned features. Create the working application and its build pipeline. Make sensible decisions without repeatedly asking the user to choose minor implementation details.

When a feature is too large or a dependency is unavailable, implement the strongest reliable version possible, mark the limitation accurately, and continue with the rest of the product. Never use a fake button or simulated result to make the app appear more complete.

**The priority order is: correctness → reliability → output quality → privacy → performance → usability → visual polish.**

Build this as a product people can trust with their original photos and videos—not as a demo that merely looks impressive.
