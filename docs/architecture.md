# Architecture, Precedence & Output Formats

## Parameter Precedence Hierarchy

Every `render`, `still`, and `export` command resolves effective parameters through one ordered hierarchy (highest to lowest):

1. **CLI Flags** (`--format`, `--codec`, `--fps`, `--width`, `--height`, `--quality`, `--crf`, `--seed`, `--out`)
2. **Project Config + `--set`** (`cinecode.config.ts` / `.json` with `--set path=value` overrides)
3. **Selection / Composition** (`main.ts` or `compose(...)` options)
4. **Framework Defaults** (`DEFAULTS`: `1920x1080`, `30` fps, `mp4`, `h264`, `medium`, preset `slow`, `48000` Hz stereo)

Inspect exact origins anytime via `cinecode render --explain --json`.

## All 20 `OUTPUT_PLANS` Formats (`cinecode/formats`)

| Format | Strategy | Codecs | Alpha | Ext | Notes |
| --- | --- | --- | --- | --- | --- |
| `mp4` | stream | `h264`, `h265`, `av1` | no | `.mp4` | Muxed AAC/AC3/EAC3/FLAC |
| `webm` | stream | `vp9`, `av1` | no | `.webm` | Muxed Opus |
| `prores` | stream | `prores` | no | `.mov` | ProRes 422 HQ, `yuv422p10le` |
| `mkv` | stream | `h264`, `h265`, `av1`, `vp9`, `ffv1`, `utvideo` | no | `.mkv` | Matroska archival/lossless |
| `avi` | stream | `h264`, `utvideo` | no | `.avi` | AVI with PCM/AC3 |
| `webm-alpha` | stream | `vp9` | yes (`yuva420p`) | `.webm` | Transparent WebM |
| `prores-alpha` | stream | `prores` | yes (`yuva444p10le`) | `.mov` | ProRes 4444 alpha |
| `gif` | animation | — | no | `.gif` | 256-color palette GIF |
| `apng` | animation | — | yes (`rgba`) | `.apng` | Animated PNG |
| `png-sequence` | sequence | — | yes (`rgba`) | `dir` | Frame image sequence |
| `png`, `jpg`, `webp`, `avif` | still | — | `png`/`webp`/`avif` | `.ext` | Single-frame raster export (`STILL_FORMATS`) |
| `svg`, `pdf` | svg-vector / document | — | `svg` | `.svg` / `.pdf` | Vector SVG & multi-page PDF (`FRAME_FORMATS`) |
| `wav`, `mp3`, `flac` | audio | — | no | `.wav`/`.mp3`/`.flac` | Audio-only strategy |
| `html` | story | — | no | `.html` | Self-contained interactive story |

## Zero Built-in Content Policy

Cinecode ships zero bundled fonts, zero social delivery presets, and zero prebuilt visual/audio components. Register fonts explicitly under `fonts` in `cinecode.config.ts` or place `.ttf`/`.otf`/`.ttc` files in `media/fonts/`. Specify resolution, fps, format, codec, and CRF directly in config or CLI flags.

## Support Limits & Upgrade Notes

- **Platforms:** Windows x64/arm64, macOS arm64/x64, Linux x64/arm64 with FFmpeg `>=6.0` (`--strict` enforces exact hardware/font compliance).
- **Color Spaces:** Working `srgb` / `linear` (and internal HDR/LUT pipelines); alpha validation rejects unsupported containers (`CC1008`).
- **Default Media Limits:** `maxImagePixels: 100_000_000`, `maxSvgBytes: 2_097_152`, `maxSvgNodes: 10_000`, `decodeTimeoutMs: 30_000`, minimum `memoryBudget`: 16 MB (`1GB` default).
- **Config Migration (`v1` -> `v2`):** Run `cinecode upgrade --dry-run` then `cinecode upgrade --write` to move legacy top-level keys into `project`, `video`, `render`, `audio`, and `dev` blocks atomically.
- **Breaking Changes (`1.0` -> `1.1`):** Removed `render.platformPreset` / `--preset` / social presets and bundled fonts (`assets/fonts`). Add `theme: "./cinecode.theme.ts"` (optional; falls back to `DEFAULT_THEME`) and register project fonts under `fonts`.
