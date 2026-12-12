# Supported Formats & Codecs Matrix

Capabilities below reflect what is **genuinely verified at runtime** in Morphe's bundled engines (`Sharp / libvips 8.18.8` + `FFmpeg 9.0.2`). Unavailable formats are reported honestly in the UI rather than simulated.

## Image Formats

| Format | Decode | Encode | Alpha | Animation | EXIF / ICC | Notes |
|---|---|---|---|---|---|---|
| **JPEG / JPG** | Yes | Yes | Flattened | No | Yes | Uses MozJPEG; supports 4:4:4, 4:2:2, 4:2:0 chroma subsampling |
| **PNG** | Yes | Yes | Yes | No | Yes | Lossless zlib compression or palette quantization |
| **WebP** | Yes | Yes | Yes | Yes | Yes | Supports both lossy and lossless compression |
| **AVIF** | Yes | Yes | Yes | No | Yes | Powered by libaom inside libheif/libvips |
| **TIFF** | Yes | Yes | Yes | No | Yes | Supports LZW lossless and JPEG-in-TIFF compression |
| **GIF** | Yes | Yes | 1-bit | Yes | No | Static & animated via Sharp/libvips and 2-pass FFmpeg palettegen |
| **BMP** | Yes (24/32-bit) | Yes (32-bit) | Yes | No | No | Pure TypeScript RGBA BMP codec |
| **ICO** | Yes (PNG entries) | Yes (Multi-size) | Yes | No | No | Encodes multi-resolution 16–256px PNG-in-ICO icons |
| **SVG** | Safe rasterize | Sanitized SVG | Yes | No | No | Strips `<script>`, `on*`, `<foreignObject>`, and external URLs before rasterizing |
| **HEIC / HEIF** | **Unavailable** | **Unavailable** | — | — | — | Patent-encumbered HEVC image codec excluded from bundled libvips/FFmpeg Essentials |
| **Camera RAW (DNG/CR2/NEF/ARW)** | **Unavailable** | **Unavailable** | — | — | — | Requires LibRaw/dcraw not bundled in this release |
| **JPEG XL (.jxl)** | **Unavailable** | **Unavailable** | — | — | — | Not compiled into prebuilt Sharp win32-x64 libvips |

## Video Containers & Codecs

| Container | Video Codecs | Audio Codecs | Subtitles | Chapters |
|---|---|---|---|---|
| **MP4 (.mp4)** | H.264, H.265, AV1, MPEG-4, Copy | AAC, MP3, Opus, FLAC, Copy | Soft `mov_text` | Yes |
| **MKV (.mkv)** | H.264, H.265, AV1, VP9, MPEG-4, Copy | AAC, Opus, MP3, FLAC, Vorbis, PCM, Copy | SRT / ASS | Yes |
| **MOV (.mov)** | H.264, H.265, MPEG-4, Copy | AAC, MP3, PCM, Copy | Soft `mov_text` | Yes |
| **WebM (.webm)** | VP9, AV1, Copy | Opus, Vorbis, Copy | Not supported | Yes |
| **AVI (.avi)** | H.264, MPEG-4, Copy | MP3, PCM, Copy | Not supported | No |

## Hardware Acceleration Detection

Morphe tests candidate encoders (`*_nvenc`, `*_amf`, `*_qsv`) with a 1-frame runtime probe at capability detection time and only exposes encoders whose hardware & driver initialize successfully on the current PC. Software encoding (`libx264`, `libx265`, `libsvtav1`/`libaom-av1`, `libvpx-vp9`) is always available as a reliable fallback.
