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
| `video` | object (width, height, fps, defau... | `{"width":1920,"height":1... | `src/cli/commands/render.ts`, `src/cli/registry/commands-product-author.ts` |
| `video.width` | integer | `1920` | `src/cli/resolve/air-project.ts`, `src/cli/resolve/precedence.ts` |
| `video.height` | integer | `1080` | `src/cli/resolve/air-project.ts`, `src/cli/resolve/precedence.ts` |
| `video.fps` | number | `30` | `src/cli/registry/commands-product-author.ts`, `src/cli/resolve/air-project.ts` |
| `video.defaultDuration` | number or string | — | `src/cli/resolve/precedence.ts`, `src/config/migration/rules.ts` |
| `video.background` | string (pattern) | `"#000000"` | `src/cli/resolve/air-project.ts`, `src/config/migration/rules.ts` |
| `video.lang` | string | `"en"` | `src/config/validator.ts`, `src/manifest/assembly.ts` |
| `images` | object (defaultFormat, quality, s... | `{"defaultFormat":"png","... | `src/cli/gate/validation-gates.ts`, `src/cli/resolve/explain.ts` |
| `images.defaultFormat` | "png" \| "jpg" \| "webp" \| "avif" | `"png"` | `src/config/validator.ts`, `src/core/quality.ts` |
| `images.quality` | integer | `90` | `src/config/validator.ts`, `src/core/quality.ts` |
| `images.scaleFactor` | number | `1` | `src/config/validator.ts`, `src/core/quality.ts` |
| `dev` | object (port, host, open, hmr, ma... | `{"port":3000,"host":"127... | `src/cli/pipeline/preview-host.ts`, `src/cli/registry/render-options.ts` |
| `dev.port` | integer | `3000` | `src/cli/pipeline/preview-host.ts`, `src/cli/registry/render-options.ts` |
| `dev.host` | string | `"127.0.0.1"` | `src/cli/pipeline/preview-host.ts`, `src/cli/registry/render-options.ts` |
| `dev.open` | boolean | `false` | `src/cli/pipeline/preview-host.ts`, `src/cli/registry/render-options.ts` |
| `dev.hmr` | boolean | `true` | `src/cli/pipeline/preview-host.ts`, `src/config/validator.ts` |
| `dev.maxHmrRevisions` | integer | — | `src/cli/pipeline/preview-host.ts`, `src/dev/hmr/engine.ts` |
| `fonts` | array<object (family, src, weight... | — | `src/api/render.ts`, `src/cli/commands/still.ts` |
| `fonts[]` | object (family, src, weight, style) | — | `src/api/render.ts`, `src/cli/commands/still.ts` |
| `fonts[].family` | string | — | `src/cli/commands/still.ts`, `src/cli/shared/health/fonts.ts` |
| `fonts[].src` | string | — | `src/audio/beat/renderer.ts`, `src/audio/prepare.ts` |
| `fonts[].weight` | number or string | — | `src/effects/typography/kinetic.ts`, `src/pipeline/cache-identity.ts` |
| `fonts[].style` | string | — | `src/effects/typography/kinetic.ts`, `src/encoder/subtitle-burn.ts` |
<!-- GENERATED:END -->
