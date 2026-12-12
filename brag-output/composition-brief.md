# Hyperframes Composition Brief: Morphe

## Objective
Create an 18-second `1920x1080` landscape launch & README showcase video (and companion looped README GIF) for **Morphe**, a local-first Windows x64 media toolkit.

## Output
- Composition directory: `brag-output/composition/`
- Rendered video: `brag-output/brag.mp4`
- Format: landscape — `1920x1080` (`30 fps`, plus README GIF derivative at `15 fps`)
- Duration: `18` seconds

## Source Material
- Project root: `E:\Morphe`
- Primary files read: `README.md`, `src/renderer/styles/app.css`, `src/renderer/components/Sidebar.tsx`, `src/renderer/pages/HomePage.tsx`, `src/renderer/pages/ImageToolsPage.tsx`, `src/renderer/pages/VideoToolsPage.tsx`, `src/renderer/pages/JobQueuePage.tsx`
- Product name: `Morphe`
- Tagline / strongest claim: `"All processing runs locally on your PC. Source files are never modified or overwritten by default."` + real job receipt `"3.52 MB → 17.7 KB • Done in 00:00.1"`
- Key UI or visual moments included as genuine assets:
  - `assets/icon.png` (copied from `build/icon.png`)
  - `assets/screens/01-home.png`
  - `assets/screens/02-image-tools.png`
  - `assets/screens/03-video-tools.png`
  - `assets/screens/04-job-queue.png`
- Copy that must appear verbatim (grounded in repo files):
  - `"Local Media Toolkit"`
  - `"All processing runs locally on your PC."`
  - `"Source files are never modified or overwritten by default."`
  - `"libvips 8.18.8 ready • FFmpeg ready • DirectML GPU"`
  - `"3.52 MB → 17.7 KB"`

## Creative Direction
- Tone preset: `polished`
- Creative direction: Clean, confident, dark-graphite desktop product showcase anchored in real captured UI screens and verified capabilities.
- Interpretation: Readable holds (`≥ 1.5s` settled per statement), crisp `power4.out` motion, dark graphite layered surfaces (`#111318`, `#161920`, `#1c2029`), cobalt accents (`#3b82f6`), radial background atmosphere (avoiding banded dark linear gradients), and strict WCAG AA contrast.
- Hook: Morphe icon + bold statement `"No cloud uploads. Built for your machine."` visible from frame 0.
- Outro / punchline: Stack capabilities (`libvips` · `FFmpeg` · `ONNX DirectML`) locking into `"Morphe — Local Windows Media Toolkit"`.
- Avoid: Generic SaaS phrasing ("streamline your workflow"), waveform bars, glowing neon particles, fast unreadable text flashes.

## Visual Identity (LOOK)
- Background (`--color-ground`): `#111318`
- Card Surface (`--color-surface`): `#161920` / elevated `#1c2029` / border `#2a303d`
- Ink (`--color-ink`): `#e6eaf0`, Muted Ink: `#a3adbf` (WCAG AA compliant on `#111318`/`#161920`)
- Accent (`--color-accent`): `#3b82f6`, Brand tile: `#2563eb`, Success highlight: `#10b981`
- Display & Body font (`--font-display`): `Inter` (bundled in HyperFrames)
- Mono metrics font: `JetBrains Mono` (bundled in HyperFrames)
- Visual references: Dark-mode screenshots captured from `Morphe` desktop build (`1360x860`).

## Storyboard
1. **Hook & Identity (`hook`)** — `0.0s → 3.5s` (`3.5s`): Emblem + hero headline (`No cloud uploads. Built for your machine.`) + stack telemetry strip (`libvips 8.18.8 • FFmpeg 9.0.2 • DirectML ONNX`) + audio-reactive ambient halo.
2. **Home Workspace (`workspace`)** — `3.5s → 8.0s` (`4.5s`): `01-home.png` framed stage with animated zoom emphasis on capability verification & dropzone safety (`Source files never modified by default`) + simulated pointer click moving to `Image Tools`.
3. **Split Compare & Job Payoff (`pipeline`)** — `8.0s → 14.5s` (`6.5s`): Transitions into `02-image-tools.png` (`8.74s` strong cue), animates split divider reveal cue, transitions at `10.93s` to side-by-side / cascade of `03-video-tools.png` (`NVENC / AMF Hardware Video`) & `04-job-queue.png` (`Completed • 3.52 MB → 17.7 KB`).
4. **Capabilities & Outro (`outro`)** — `14.5s → 18.0s` (`3.5s`): Sequential capability stack strip snaps gently on beats, holds, then settles into clean Morphe logo lockup until `18.0s`.

## Audio
- Audio role: Clean instrumental bed with minimal, warm UI & reveal cues.
- Music: `assets/music/happy-beats-business-moves-vol-12-by-ende-dot-app.mp3` (`data-volume="0.30"`, fade-in `0.4s`, fade-out `1.2s`).
- Music cue guidance: From preset `happy-beats-business-moves-vol-12-by-ende-dot-app.music-cues.json` (`109.96 BPM`, strong cues `8.74s`, `10.93s`, `13.11s`, `17.47s`).
- Audio-reactive data: Extracted via `extract-audio-data.py` to `assets/audio-data.json` (or fallback documented if Python deps unavailable); modulates background cobalt halo warmth cleanly.
- SFX choices (low/medium HF risk from `sfx-analysis.md`):
  - `assets/sfx/interface/drop_001.ogg` (`track 11`, `0.30s`)
  - `assets/sfx/interface/click_003.ogg` (`track 12`, `7.65s` and `track 13`, `10.80s`)
  - `assets/sfx/impact/impactSoft_medium_001.ogg` (`track 14`, `8.74s`)
  - `assets/sfx/interface/bong_001.ogg` (`track 15`, `11.46s`)
  - `assets/sfx/impact/impactSoft_medium_004.ogg` (`track 16`, `16.00s`)
