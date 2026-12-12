# AI Models & Dependencies Guide

## Execution Backend

Morphe uses **`onnxruntime-node` (`1.31.1`)** for local neural inference on Windows x64:
- **DirectML GPU (`dml`)**: Automatically enabled on Windows 10/11 when a supported DX12 GPU (NVIDIA, AMD, Intel) and `DirectML.dll` are detected.
- **CPU (`cpu`)**: Automatic fallback if DirectML is unavailable or rejects a specific model operator.
- **No Cloud Inference**: All tensors stay on the user's PC.

## Optional Model Catalog (Opt-In Download Only)

Morphe does **not** silently download multi-gigabyte weights during startup or installation. Users explicitly initiate downloads from **Settings → AI Models & Engines**, with pre-download disk checks and strict **SHA-256 verification**:

1. **ONNX ESPCN Super-Resolution (`super-resolution-10.onnx`)** — `240 KB`
   - License: BSD-3-Clause
   - Task: Fast 3× luminance super-resolution (tiled `224×224` Y-channel with Lanczos3 Cb/Cr).
   - SHA-256: `85f36ff88cc504a24af5e0602148bc56a8aa09a58eca8c0da2756f3e8186035e`
2. **Swin2SR Classical 2× SR (`swin2sr-classical-sr-x2-64.onnx`)** — `54.4 MB`
   - License: Apache-2.0
   - Task: Transformer-based 2× RGB image restoration & super-resolution (`64×64` tiled).
   - SHA-256: `6dde3fe2440543ccae7c40d175609f83c18aeaa3d8456745c4329ef97ae744bd`
3. **U2-Net-p Subject Segmentation (`u2netp.onnx`)** — `4.57 MB`
   - License: Apache-2.0
   - Task: Foreground subject saliency mask (`320×320`) for automatic background removal.
   - SHA-256: `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8`

## Non-AI Local Fallbacks

When no AI model is downloaded (or when the user selects traditional processing):
- **Upscale fallback**: `Lanczos3` interpolation + edge-aware unsharp mask.
- **Denoise / restore fallback**: `Median` filtering + contrast normalization + sharpening.
- **Background removal fallback**: Corner-sampled border color keying with alpha feathering.

## Realistic Expectations

AI upscaling and restoration **synthesize plausible high-frequency texture** based on learned priors. They do **not** magically recover destroyed ground-truth pixels lost to heavy compression or severe blur. Morphe labels all AI-upscaled outputs clearly.
