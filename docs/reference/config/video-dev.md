---
id: reference-config-video-dev
title: "Video, Images, Fonts & Dev Config"
description: Composition defaults, still settings, fonts, and HMR dev server.
kind: reference
contract:
  type: config
  target: video-dev
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/config/index.md
---

# Video, Images, Fonts & Dev Config

Composition defaults, still settings, fonts, and HMR dev server.

<!-- GENERATED:START id="fields" -->
| Key | Type | Default | Consumers |
| --- | --- | --- | --- |
| `video` | object (width, height, fps, defau... | `{"width":1920,"height":1... | `src/cli/commands/render.ts`, `src/cli/pipeline/preview-host.ts` |
| `video.width` | integer | `1920` | `src/cli/parse/set-overrides.ts`, `src/cli/pipeline/preview-host.ts` |
| `video.height` | integer | `1080` | `src/cli/parse/set-overrides.ts`, `src/cli/pipeline/preview-host.ts` |
| `video.fps` | number | `30` | `src/cli/parse/set-overrides.ts`, `src/cli/pipeline/preview-host.ts` |
| `video.defaultDuration` | number or string | — | `src/cli/parse/set-overrides.ts`, `src/cli/resolve/precedence-aux.ts` |
| `video.background` | string (pattern) | `"#000000"` | `src/cli/parse/set-overrides.ts`, `src/cli/resolve/air-project.ts` |
| `video.lang` | string | `"en"` | `src/config/normalize.ts`, `src/config/validator.ts` |
| `images` | object (defaultFormat, quality, s... | `{"defaultFormat":"png","... | `src/cli/gate/validation-project-gates.ts`, `src/cli/resolve/explain.ts` |
| `images.defaultFormat` | "png" \| "jpg" \| "webp" \| "avif" | `"png"` | `src/config/normalize.ts`, `src/config/validator.ts` |
| `images.quality` | integer | `90` | `src/config/envsubst.ts`, `src/config/normalize.ts` |
| `images.scaleFactor` | number | `1` | `src/config/envsubst.ts`, `src/config/validator.ts` |
| `dev` | object (port, host, open, hmr, ma... | `{"port":3000,"host":"127... | `src/cli/pipeline/preview-host.ts`, `src/cli/registry/render-options.ts` |
| `dev.port` | integer | `3000` | `src/cli/pipeline/preview-host.ts`, `src/cli/registry/render-options.ts` |
| `dev.host` | string | `"127.0.0.1"` | `src/cli/pipeline/preview-host.ts`, `src/cli/registry/render-options.ts` |
| `dev.open` | boolean | `false` | `src/cli/pipeline/preview-host.ts`, `src/cli/registry/render-options.ts` |
| `dev.hmr` | boolean | `true` | `src/cli/pipeline/preview-host.ts`, `src/config/envsubst.ts` |
| `dev.maxHmrRevisions` | integer | — | `src/cli/pipeline/preview-host.ts`, `src/config/envsubst.ts` |
| `dev.memoryBudgetMb` | integer | — | `src/cli/pipeline/preview-host.ts`, `src/cli/resolve/project-resolver.ts` |
| `fonts` | array<object (family, src, weight... | — | `src/api/render.ts`, `src/cli/commands/compare.ts` |
| `fonts[]` | object (family, src, weight, style) | — | `src/api/render.ts`, `src/cli/commands/compare.ts` |
| `fonts[].family` | string | — | `src/renderer/text/bundled-fonts.ts`, `src/renderer/text/fonts.ts` |
| `fonts[].src` | string | — | `src/pipeline/dependency-fingerprint.ts`, `src/renderer/text/fonts.ts` |
| `fonts[].weight` | number or string | — | `src/renderer/text/bundled-fonts.ts`, `src/renderer/text/engine.ts` |
| `fonts[].style` | string | — | `src/renderer/text/bundled-fonts.ts`, `src/renderer/text/engine.ts` |
<!-- GENERATED:END -->
