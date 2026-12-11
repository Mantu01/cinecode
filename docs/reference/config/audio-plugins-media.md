---
id: reference-config-audio-plugins-media
title: "Audio, Plugins & Media Config"
description: Audio loudness, plugin loading, binary overrides, and media limits.
kind: reference
contract:
  type: config
  target: audio-plugins-media
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/config/index.md
---

# Audio, Plugins & Media Config

Audio loudness, plugin loading, binary overrides, and media limits.

<!-- GENERATED:START id="fields" -->
| Key | Type | Default | Consumers |
| --- | --- | --- | --- |
| `binaries` | object (ffmpegPath, ffprobePath, ... | `{}` | `src/binary/resolver.ts`, `src/cli/gate/validation-sys-gates.ts` |
| `binaries.ffmpegPath` | string | — | `src/binary/resolver.ts`, `src/config/schema.ts` |
| `binaries.ffprobePath` | string | — | `src/binary/resolver.ts`, `src/config/schema.ts` |
| `binaries.allowSystemBinaries` | boolean | — | `src/binary/resolver.ts`, `src/config/envsubst.ts` |
| `binaries.strictIsolation` | boolean | — | `src/binary/resolver.ts`, `src/config/envsubst.ts` |
| `mediaLimits` | object (maxImagePixels, maxSvgByt... | `{"maxImagePixels":100000... | `src/config/normalize.ts`, `src/media/limits.ts` |
| `mediaLimits.maxImagePixels` | integer | `100000000` | `src/config/envsubst.ts`, `src/config/normalize.ts` |
| `mediaLimits.maxSvgBytes` | integer | `2097152` | `src/config/envsubst.ts`, `src/config/validator.ts` |
| `mediaLimits.maxSvgNodes` | integer | `10000` | `src/config/envsubst.ts`, `src/config/validator.ts` |
| `mediaLimits.decodeTimeoutMs` | integer | `30000` | `src/config/envsubst.ts`, `src/config/normalize.ts` |
| `allowCoLocatedMedia` | boolean | — | `src/cli/resolve/project-resolver.ts`, `src/config/normalize.ts` |
| `allowNetwork` | boolean | `false` | `src/cli/commands/media.ts`, `src/cli/pipeline/media-download.ts` |
| `cloudMedia` | array<object (url, name, sha256)> | — | `src/cli/commands/media.ts`, `src/cli/pipeline/media-download.ts` |
| `cloudMedia[]` | object (url, name, sha256) | — | `src/cli/commands/media.ts`, `src/cli/pipeline/media-download.ts` |
| `cloudMedia[].url` | string | — | `src/cli/commands/media.ts`, `src/cli/pipeline/media-download.ts` |
| `cloudMedia[].name` | string | — | `src/cli/commands/media.ts`, `src/cli/pipeline/media-download.ts` |
| `cloudMedia[].sha256` | string | — | `src/cli/commands/media.ts`, `src/cli/pipeline/media-download.ts` |
| `audio` | object (sampleRate, channels, mas... | `{"sampleRate":48000,"cha... | `src/audio/beat/renderer.ts`, `src/authoring/compose.ts` |
| `audio.sampleRate` | 22050 or 44100 or 48000 or 96000 | `48000` | `src/audio/beat/renderer.ts`, `src/cli/commands/inspect-inventory.ts` |
| `audio.channels` | 1 or 2 or 6 | `2` | `src/cli/commands/inspect-inventory.ts`, `src/cli/pipeline/render-run.ts` |
| `audio.masterVolume` | number | `1` | `src/cli/resolve/air-project.ts`, `src/config/envsubst.ts` |
| `audio.dither` | boolean | `true` | `src/audio/muxer.ts`, `src/config/envsubst.ts` |
| `audio.loudness` | "off" \| "web" \| "broadcast" or ob... | `"off"` | `src/audio/loudness-normalize.ts`, `src/audio/prepare.ts` |
| `audio.loudness.targetLufs` | number | — | `src/audio/loudness-normalize.ts`, `src/audio/prepare.ts` |
| `audio.loudness.maxTruePeakDb` | number | — | `src/audio/loudness-normalize.ts`, `src/audio/prepare.ts` |
| `plugins` | array<string or object (source, o... | — | `src/cli/commands/plugin.ts`, `src/config/normalize.ts` |
| `plugins[]` | string or object (source, options... | — | `src/cli/commands/plugin.ts`, `src/config/normalize.ts` |
| `plugins[].source` | string | — | `src/plugin/descriptor.ts`, `src/plugin/discover.ts` |
| `plugins[].options` | object | — | `src/plugin/descriptor.ts`, `src/plugin/loader.ts` |
| `plugins[].enabled` | boolean | — | `src/plugin/discover.ts`, `src/plugin/loader.ts` |
| `pluginAllowlist` | array<string> | — | `src/config/normalize.ts`, `src/plugin/loader.ts` |
| `pluginPrecedence` | array<string> | — | `src/config/normalize.ts`, `src/plugin/loader.ts` |
| `autoDiscoverPlugins` | boolean | `true` | `src/config/normalize.ts`, `src/plugin/loader.ts` |
| `ignorePatterns` | array<string> | `[]` | `src/cli/shared/shared.ts`, `src/config/normalize.ts` |
<!-- GENERATED:END -->
