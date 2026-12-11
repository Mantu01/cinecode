---
id: reference-config-render-pipeline-2
title: "Render Pipeline & Cache Config (2/2)"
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

# Render Pipeline & Cache Config (2/2)

<!-- GENERATED:START id="fields" -->
| Key | Type | Default | Consumers |
| --- | --- | --- | --- |
| `render.cache.frameReuse` | boolean | `true` | `src/config/envsubst.ts`, `src/config/normalize.ts` |
| `render.cache.frames` | boolean | — | `src/cli/shared/shared.ts`, `src/config/envsubst.ts` |
<!-- GENERATED:END -->
