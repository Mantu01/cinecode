---
id: reference-cli-render-options-1
title: cinecode render options (1/2)
description: Render timelines or a composition to a video
kind: reference
contract:
  type: cli
  target: render
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/render.md
---

# `cinecode render` Options (1/2)

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--file <path>` | Target | unset | Standalone composition file (file mode) |
| `-c, --composition <name>` | Target | unset | Composition name (requires --file) |
| `--timeline <id>` | Target | unset | Timeline id from main.ts |
| `--scene <id>` | Target | unset | Scene id from main.ts |
| `--all` | Target | `false` | Render all timelines declared in main.ts |
| `-o, --out <path>` | Target | unset | Output file or directory path |
| `--frames <range>` | Target | unset | Frame range to render (e.g. 0-100) |
| `--range <range>` | Target | unset | Alias for --frames |
| `--from <frame\|time>` | Target | unset | Start frame or time override |
| `--time <time>` | Target | unset | Alias for --from |
| `--to <frame\|time>` | Target | unset | End frame or time override |
| `--format <format>` | Format & Encoding | unset | Output container format: mp4, webm, prores, mkv, avi, gif, apng, png, png-seq... |
| `--preset <id>` | Format & Encoding | unset | Platform delivery preset: youtube-1080p, youtube-4k, youtube-shorts, tiktok, ... |
| `-q, --quality <level>` | Format & Encoding | unset | Output quality level: draft, preview, medium, final, lossless, low, high |
| `--preview` | Format & Encoding | `false` | Render preview quality with .preview suffix |
| `--fps <number>` | Format & Encoding | unset | Framerate override |
| `--resolution <WxH>` | Format & Encoding | unset | Resolution override (e.g. 1920x1080) |
| `--width <number>` | Format & Encoding | unset | Output width in pixels |
| `--height <number>` | Format & Encoding | unset | Output height in pixels |
| `--codec <codec>` | Format & Encoding | unset | Video codec: h264, h265, av1, vp9, prores, ffv1, utvideo |
| `--crf <number>` | Format & Encoding | unset | Constant rate factor (0-63) |
| `--bitrate <rate>` | Format & Encoding | unset | Target video bitrate (e.g. 5000k) |
| `--alpha` | Format & Encoding | unset | Preserve alpha channel on supported formats |
| `--two-pass` | Format & Encoding | unset | Use two-pass encoding for streamed video |
| `--encoder-preset <preset>` | Format & Encoding | unset | FFmpeg encoder preset: ultrafast, superfast, veryfast, faster, fast, medium, ... |
| `--gif-quality <n>` | Format & Encoding | unset | GIF palette quality (1-8) |
| `--gif-dither <mode>` | Format & Encoding | unset | GIF dithering mode: floyd-steinberg, sierra-2, atkinson, none |
| `--gif-max-frames <n>` | Format & Encoding | unset | Maximum frames for GIF output |
| `--list` | Format & Encoding | `false` | List supported output formats and platform presets |
| `--concurrency <n\|auto>` | Execution & Cache | unset | Worker thread concurrency |
| `--chunk-size <n>` | Execution & Cache | unset | Frames per worker chunk |
| `--hardware-acceleration <backend>` | Execution & Cache | unset | Encoder backend: auto, nvenc, videotoolbox, qsv, vaapi, amf, off |
| `--memory-budget <size>` | Execution & Cache | unset | Render memory budget (e.g. 512MB, 2GB) |
| `--no-cache` | Execution & Cache | `false` | Disable frame cache read/write |
| `--fresh` | Execution & Cache | `false` | Ignore existing cache and checkpoints |
| `--resume` | Execution & Cache | `false` | Resume an interrupted render from checkpoint |
| `--overwrite` | Execution & Cache | unset | Overwrite existing output file |
| `--seed <number>` | Execution & Cache | unset | Deterministic seed |
| `--strict` | Execution & Cache | unset | Fail when text glyphs fall back or warnings occur |
| `--allow-invalid` | Execution & Cache | `false` | Proceed despite timeline validation errors |
| `--dry-run` | Execution & Cache | `false` | Print render plan without rendering |
| `--explain` | Execution & Cache | `false` | Print resolved parameters and their origins without rendering |
| `--with-audio` | Audio & Color | `false` | Include audio stream even when mix is silent |
| `--audio-codec <codec>` | Audio & Color | unset | Audio mux codec: aac, ac3, eac3, flac, opus, pcm_s24le |
| `--audio-bitrate <kbps>` | Audio & Color | unset | Audio bitrate in kbps |
| `--color-management <space>` | Audio & Color | unset | Color pipeline space: srgb, linear |
| `--lut <path>` | Audio & Color | unset | Path to a .cube LUT file for color grading |
| `--no-effects` | Audio & Color | unset | Disable all post-processing effects |
<!-- GENERATED:END -->
