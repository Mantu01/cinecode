---
id: reference-config-render-pipeline-1
title: "Render Pipeline & Cache Config (1/1)"
description: Concurrency, chunk size, memory budget, color, motion blur, and cache.
kind: reference
contract:
  type: config
  target: render-pipeline
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/config/render-pipeline.md
---

# Render Pipeline & Cache Config (1/1)

<!-- GENERATED:START id="fields" -->
| Key | Type | Default | Consumers |
| --- | --- | --- | --- |
| `render` | object (fps, resolution, format, ... | `{"fps":30,"resolution":"... | `src/api/render.ts`, `src/cli/pipeline/render-run.ts` |
| `render.content` | "auto" \| "graphics" \| "footage" | `"auto"` | `src/api/render.ts`, `src/cli/pipeline/render-run.ts` |
| `render.concurrency` | integer or "auto" | `"auto"` | `src/cli/resolve/precedence.ts`, `src/cli/shared/shared.ts` |
| `render.chunkSize` | integer | `50` | `src/cli/resolve/precedence.ts`, `src/cli/shared/shared.ts` |
| `render.memoryBudget` | number or string | — | `src/cli/resolve/precedence.ts`, `src/config/defaults.ts` |
| `render.memoryBudgetMb` | integer | `1024` | `src/cli/shared/shared.ts`, `src/config/validator.ts` |
| `render.overwrite` | boolean | `false` | `src/cli/pipeline/render-run.ts`, `src/cli/resolve/precedence.ts` |
| `render.colorManagement` | object (workingColorSpace, output... | `{"enabled":false,"workin... | `src/cli/resolve/precedence.ts`, `src/cli/shared/health/color.ts` |
| `render.colorManagement.workingColorSpace` | "srgb" \| "linear-srgb" \| "rec709"... | `"srgb"` | `src/cli/shared/health/color.ts`, `src/pipeline/pipeline-prep.ts` |
| `render.colorManagement.outputColorSpace` | "srgb" \| "rec709" \| "display-p3" ... | `"srgb"` | `src/cli/shared/health/color.ts`, `src/encoder/color-args.ts` |
| `render.colorManagement.enabled` | boolean | `false` | `src/cli/shared/health/color.ts`, `src/encoder/color-args.ts` |
| `render.audioCodec` | "aac" \| "ac3" \| "eac3" \| "flac" \|... | — | `src/cli/resolve/precedence-aux.ts`, `src/config/validator.ts` |
| `render.audioBitrate` | integer | — | `src/cli/resolve/precedence-aux.ts`, `src/config/validator.ts` |
| `render.gifQuality` | integer | — | `src/cli/resolve/precedence-aux.ts`, `src/config/validator.ts` |
| `render.gifDither` | "floyd-steinberg" \| "sierra-2" \| ... | — | `src/cli/resolve/precedence-aux.ts`, `src/config/validator.ts` |
| `render.gifMaxFrames` | integer | — | `src/cli/resolve/precedence-aux.ts`, `src/config/validator.ts` |
| `render.seed` | integer | — | `src/cli/resolve/precedence-aux.ts`, `src/config/validator.ts` |
| `render.effects` | array<string> | — | `src/cli/resolve/precedence-aux.ts`, `src/config/validator.ts` |
| `render.noEffects` | boolean | `false` | `src/cli/resolve/precedence-aux.ts`, `src/config/validator.ts` |
| `render.fonts` | "auto" \| "strict" \| "permissive" | `"auto"` | `src/cli/resolve/precedence.ts` |
| `render.strictFonts` | boolean | `false` | `src/cli/resolve/precedence-aux.ts`, `src/config/validator.ts` |
| `render.useSystemFonts` | boolean | — | `src/config/schema.ts`, `src/config/validator.ts` |
| `render.frameErrorPolicy` | "auto" \| "placeholder" \| "repeat-... | `"auto"` | `src/cli/resolve/precedence-aux.ts`, `src/cli/shared/shared.ts` |
| `render.planner` | "direct" \| "legacy" | `"direct"` | `src/config/normalize.ts`, `src/renderer/engine.ts` |
| `render.motionBlur` | "off" \| "auto" or object (shutter... | `"off"` | `src/cli/shared/shared.ts` |
| `render.motionBlur.shutter` | number | — | `src/renderer/motion-blur.ts` |
| `render.motionBlur.samples` | "auto" or integer | — | `src/pipeline/progress.ts`, `src/renderer/motion-blur.ts` |
| `render.motionBlur.maxSamples` | integer | — | `src/renderer/motion-blur.ts` |
| `render.motionBlur.phase` | "centered" \| "forward" | — | `src/audio/synth/lfo.ts`, `src/audio/synth/oscillators.ts` |
| `render.precision` | "standard" \| "high" | `"standard"` | `src/cli/shared/shared.ts` |
| `render.dither` | "auto" \| "off" \| "tpdf" \| "blue-n... | `"auto"` | `src/cli/shared/shared.ts` |
| `render.bitDepth` | 8 or 10 | `8` | `src/cli/shared/shared.ts` |
| `render.cache` | object (boundedLayers, staticLaye... | `{"boundedLayers":true,"s... | `src/api/render.ts`, `src/audio/decode.ts` |
| `render.cache.boundedLayers` | boolean | `true` | `src/config/normalize.ts`, `src/renderer/render-plan.ts` |
| `render.cache.staticLayers` | boolean | `true` | `src/config/normalize.ts`, `src/renderer/render-plan.ts` |
| `render.cache.frameReuse` | boolean | `true` | `src/config/normalize.ts`, `src/renderer/engine.ts` |
| `render.cache.frames` | boolean | — | `src/audio/reactive.ts`, `src/cli/commands/compare.ts` |
<!-- GENERATED:END -->
