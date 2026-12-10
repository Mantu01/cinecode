---
id: reference-schemas-manifest
title: Manifest Schema (main.ts)
description: Multi-file manifest fields for images, audio, scenes, and timelines.
kind: reference
contract:
  type: schema
  target: MainManifest
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - getting-started/project-layout.md
  - reference/schemas/air-schema.md
---

# Manifest Schema (`main.ts`)

Single-file projects export `compose(...)`; multi-file manifests export `defineMain({ images, audio, scenes, timelines })` referencing files in `src/`.

<!-- GENERATED:START id="manifest" -->
| Section | Required Key | Purpose |
| --- | --- | --- |
| `images[]` | `id`, `file` | Standalone still image generators (`png`, `jpg`, `webp`) |
| `audio[]` | `id`, `file` or `src` | Audio beds and procedural sound tracks |
| `scenes[]` | `id`, `file` | Reusable multi-track visual scenes |
| `timelines[]` | `id`, `file` or `sceneRefs` | Top-level renderable timelines (never both `file` and `sceneRefs`) |
<!-- GENERATED:END -->
