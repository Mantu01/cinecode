---
id: reference-config-render-encoding
title: Render Encoding Config
description: Format, codec, CRF, bitrate, alpha, two-pass, and platform presets.
kind: reference
contract:
  type: config
  target: render-encoding
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/config/index.md
---

# Render Encoding Config

Format, codec, CRF, bitrate, alpha, two-pass, and platform presets.

<!-- GENERATED:START id="fields" -->
| Key | Type | Default | Consumers |
| --- | --- | --- | --- |
| `render.fps` | number | `30` | `src/cli/parse/set-overrides.ts`, `src/cli/resolve/precedence.ts` |
| `render.resolution` | string (pattern) | `"1920x1080"` | `src/cli/registry/commands-product-author.ts`, `src/cli/resolve/precedence.ts` |
| `render.format` | "mp4" \| "webm" \| "prores" \| "mkv"... | `"mp4"` | `src/cli/resolve/precedence.ts`, `src/cli/shared/shared.ts` |
| `render.quality` | "draft" \| "preview" \| "medium" \| ... | `"medium"` | `src/cli/resolve/precedence.ts`, `src/config/migration/rules.ts` |
| `render.codec` | "h264" \| "h265" \| "av1" \| "vp9" \|... | `"h264"` | `src/cli/resolve/precedence.ts`, `src/cli/shared/health/encoders.ts` |
| `render.crf` | integer | — | `src/cli/resolve/precedence.ts`, `src/cli/shared/shared.ts` |
| `render.preset` | "ultrafast" \| "superfast" \| "very... | `"slow"` | `src/cli/shared/shared.ts`, `src/config/validator.ts` |
| `render.hardwareAcceleration` | "auto" \| "nvenc" \| "amf" \| "qsv" ... | `"off"` | `src/cli/resolve/precedence.ts`, `src/config/validator.ts` |
| `render.alpha` | boolean | `false` | `src/cli/resolve/precedence.ts`, `src/cli/shared/shared.ts` |
| `render.twoPass` | boolean | `false` | `src/cli/resolve/precedence.ts`, `src/cli/shared/shared.ts` |
| `render.platformPreset` | "youtube-1080p" \| "youtube-4k" \| ... | — | `src/cli/resolve/precedence.ts`, `src/cli/shared/shared.ts` |
| `render.bitrate` | integer | — | `src/cli/resolve/precedence.ts`, `src/cli/shared/shared.ts` |
<!-- GENERATED:END -->
