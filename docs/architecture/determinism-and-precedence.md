---
id: architecture-determinism-precedence
title: "Determinism & Parameter Precedence"
description: Parameter resolution order, seeded randomness, and reproducible multi-worker rendering.
kind: architecture
contract:
  type: architecture
  target: determinism-and-precedence
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1000
related:
  - getting-started/conceptual-model.md
  - reference/cli/render.md
  - messages/cc3005.md
---

# Determinism & Parameter Precedence

Two runs with identical inputs, configuration, seed, and Cinecode version always produce byte-identical frames and deterministic output filenames.

## Five-Layer Precedence Hierarchy

Every render, still, and export command resolves configuration parameters through one shared resolver in strict order (highest priority first):

1. **CLI Flags:** Explicit `--format`, `--codec`, `--fps`, `--width`, `--height`, `--quality`, `--crf`, `--seed`, `--out`.
2. **Project Config + `--set`:** Authored `cinecode.config.ts` / `cinecode.json` keys with repeatable `--set <path=value>` CLI overrides applied on top (clearing conflicting aliases).
3. **Selection / Composition:** Dimensions, `fps`, duration, and `compose({ outputs })` targets declared on the selected entry.
4. **Platform Preset:** Preset defaults applied when `--preset` or `render.platformPreset` is set.
5. **Framework Defaults:** Fallback values from `DEFAULTS` (`1920x1080`, `30` fps, `mp4`, `h264`, `medium`, `slow`).

Run `cinecode render --explain --json` to inspect every resolved value and its exact origin layer without launching FFmpeg.

## Reproducible Randomness

Calling `Math.random()` inside composition modules fails validation with [`CC3005`](../messages/cc3005.md). Derive deterministic sequences from `random(seed)` or `SeedManager`:

```ts
import { random } from "cinecode/random";
import { compose, shape } from "cinecode";

const rng = random(42);
const radius = Math.round(rng.range(40, 120));

export default compose({ name: "seeded", size: "1080p", fps: 30, duration: "2s" }, [
  shape("ellipse", { width: radius * 2, height: radius * 2, fill: "#38bdf8", anchor: "center" }).for("2s"),
]);
```

## Cache Identity, Closures & Zero-Copy Transport

Chunk and layer cache keys (`render.cache.{frames,staticLayers,boundedLayers,frameReuse}`) hash normalized config, source file digests, asset hashes, seed, and framework version. Custom `canvas({ module, exportName })` nodes fingerprint cleanly across workers and HMR, whereas opaque inline closure callbacks bypass cross-module static caching. Rendered RGBA frames travel via pooled zero-copy `ArrayBuffer` transfers bounded by `render.memoryBudget` (`1GB` default).
