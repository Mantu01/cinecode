---
id: getting-started-conceptual-model
title: Conceptual Model
description: How Cinecode evaluates declarative compositions, tracks, and keyframes into deterministic frames.
kind: guide
contract:
  type: guide
  target: conceptual-model
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1000
related:
  - getting-started/project-layout.md
  - guides/authoring-timelines.md
  - reference/schemas/air-schema.md
---

# Conceptual Model

Cinecode models every video, graphic, 3D scene, audio mix, and document as a pure deterministic function of time (`frame` and `fps`) and an explicit integer `seed`. Instead of mutating imperative state between frames or spawning hundreds of per-frame clip objects, authors declare persistent clips and animate their properties with keyframes or easing curves.

## Compositions, Tracks, and Clips

Every entry resolves into an Authoring Intermediate Representation (AIR v1) tree:

- **Composition:** Top-level canvas geometry (`width`, `height`, `fps`, `duration`) plus audio defaults and optional multi-output targets.
- **Tracks:** Ordered layers (`visual`, `audio`, `subtitle`) evaluated bottom-to-top per frame. Opacity is applied once at the compositor boundary (`clip.opacity * track.opacity`).
- **Clips:** Declarative nodes (`text`, `shape`, `solid`, `image`, `video`, `audio`, `svg`, `model3d`, `text3d`, `particle`, `dataViz`, and more) timed via `.at(...)`, `.for(...)`, `.after(...)`, or `.during(...)`.

```ts
import { compose, solid, text, track } from "cinecode";

export default compose({ name: "hello", size: "1080p", fps: 30, duration: "4s" }, [
  track("backdrop", [solid("#0f172a").for("4s")]),
  track("headline", [
    text("CINECODE", {
      fontSize: 88,
      color: "#f8fafc",
      keyframes: {
        opacity: [[0, 0], [0.6, 1, "easeOutCubic"]],
      },
    }).at("0.25s").for("3.75s"),
  ]),
]);
```

## Determinism and Pure Evaluation

Every frame render can execute concurrently across isolated worker threads in any order. Because workers must reproduce bit-identical pixels for frame `N` regardless of prior frames, authored code never calls `Math.random()` and never writes outside `output/` or `.cinecode/cache/`. Use `random(seed)` from `cinecode/random` whenever procedural randomness is needed.

## Preview vs Final Render

During interactive development (`cinecode dev`), the server runs a two-pass progressive pipeline: an immediate low-scale draft frame followed by full-resolution refinement and bidirectional inspection over WebSocket. Production commands (`cinecode render`, `cinecode still`, `cinecode export`) always share the same canonical validation and output plan resolver so preview and final renders stay aligned.
