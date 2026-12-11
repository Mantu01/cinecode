---
id: reference-config-index
title: Configuration Reference
description: Sharded schema reference for cinecode.config.ts and runtime consumers.
kind: index
contract:
  type: config-index
  target: cinecode.schema.json
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 800
related:
  - reference/schemas/config-schema.md
  - guides/upgrading/v1-to-v2.md
---

# Configuration Reference

All keys validated by `CinecodeConfigInputSchema` (`schemaVersion: 2`).

<!-- GENERATED:START id="sections" -->
| Section | Keys | Scope |
| --- | --- | --- |
| [Project & Roots Config](./project.md) | 14 | Entry, Four Roots, inheritance, and agent bootloader settings. |
| [Video, Images, Fonts & Dev Config](./video-dev.md) | 24 | Composition defaults, still settings, fonts, and HMR dev server. |
| [Render Encoding Config](./render-encoding.md) | 12 | Format, codec, CRF, bitrate, alpha, two-pass, and platform presets. |
| [Render Pipeline & Cache Config](./render-pipeline.md) | 37 (2 shards) | Concurrency, chunk size, memory budget, color, motion blur, and cache. |
| [Audio, Plugins & Media Config](./audio-plugins-media.md) | 34 | Audio loudness, plugin loading, binary overrides, and media limits. |
<!-- GENERATED:END -->
