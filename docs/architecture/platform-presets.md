---
id: architecture-platform-presets
title: Platform Delivery Presets
description: Platform preset definitions shared across config, CLI, and encoder.
kind: architecture
contract:
  type: presets
  target: PLATFORM_PRESETS
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - architecture/output-formats.md
  - reference/cli/render.md
---

# Platform Delivery Presets

All 15 presets from `PLATFORM_PRESET_MAP`.

<!-- GENERATED:START id="presets" -->
| Preset | Format | Size | FPS | Video |
| --- | --- | --- | --- | --- |
| `youtube-1080p` | `mp4` | 1920x1080 | 30 | `h264` (CRF 18) |
| `youtube-4k` | `mp4` | 3840x2160 | 30 | `h265` (CRF 15) |
| `youtube-shorts` | `mp4` | 1080x1920 | 30 | `h264` (CRF 20) |
| `tiktok` | `mp4` | 1080x1920 | 30 | `h264` (CRF 20) |
| `instagram-reels` | `mp4` | 1080x1920 | 30 | `h264` (CRF 20) |
| `instagram-feed-square` | `mp4` | 1080x1080 | 30 | `h264` (CRF 20) |
| `instagram-feed-portrait` | `mp4` | 1080x1350 | 30 | `h264` (CRF 20) |
| `instagram-post` | `mp4` | 1080x1080 | 30 | `h264` (CRF 20) |
| `linkedin` | `mp4` | 1920x1080 | 30 | `h264` (CRF 20) |
| `twitter` | `mp4` | 1920x1080 | 30 | `h264` (CRF 20) |
| `vimeo-pro` | `mp4` | 1920x1080 | 24 | `h264` (CRF 15) |
| `broadcast-sdi` | `prores` | 1920x1080 | 25 | `prores` (CRF 0) |
| `archival-master` | `prores-alpha` | 1920x1080 | 24 | `prores` (CRF 0) |
| `web-gif` | `gif` | 500x500 | 15 | `h264` (CRF 0) |
| `web-webp` | `webp` | 1080x1080 | 30 | `h264` (CRF 0) |
<!-- GENERATED:END -->
