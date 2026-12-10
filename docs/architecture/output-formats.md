---
id: architecture-output-formats
title: "Output Formats & Containers"
description: Authoritative OUTPUT_PLANS matrix for video, still, vector, PDF, audio, and story targets.
kind: architecture
contract:
  type: output-plans
  target: OUTPUT_PLANS
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - architecture/platform-presets.md
  - reference/cli/render.md
---

# Output Formats & Containers

All 20 render formats derived from `OUTPUT_PLANS`.

<!-- GENERATED:START id="plans" -->
| Format | Strategy | Codecs | Alpha | Ext |
| --- | --- | --- | --- | --- |
| `mp4` | stream | h264, h265, av1 | no | `.mp4` |
| `webm` | stream | vp9, av1 | no | `.webm` |
| `prores` | stream | prores | no | `.mov` |
| `mkv` | stream | h264, h265, av1, vp9, ffv1, utvideo | no | `.mkv` |
| `avi` | stream | h264, utvideo | no | `.avi` |
| `gif` | animation | — | no | `.gif` |
| `apng` | animation | — | yes (rgba) | `.apng` |
| `png` | still | — | yes (rgba) | `.png` |
| `png-sequence` | sequence | — | yes (rgba) | `dir` |
| `jpg` | still | — | no | `.jpg` |
| `webp` | still | — | yes (yuva420p) | `.webp` |
| `avif` | still | — | yes (rgba) | `.avif` |
| `svg` | svg-vector | — | yes (rgba) | `.svg` |
| `pdf` | document | — | no | `.pdf` |
| `wav` | audio | — | no | `.wav` |
| `mp3` | audio | — | no | `.mp3` |
| `flac` | audio | — | no | `.flac` |
| `html` | story | — | no | `.html` |
| `webm-alpha` | stream | vp9 | yes (yuva420p) | `.webm` |
| `prores-alpha` | stream | prores | yes (yuva444p10le) | `.mov` |
<!-- GENERATED:END -->
