---
id: guides-authoring-timelines
title: "Authoring Timelines & Animation"
description: Authoring declarative tracks, sequences, layout containers, and keyframed animations.
kind: guide
contract:
  type: guide
  target: authoring-timelines
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1000
related:
  - getting-started/conceptual-model.md
  - reference/api/authoring.md
  - reference/schemas/air-clips.md
---

# Authoring Timelines & Animation

Cinecode compiles declarative builders into AIR v1 documents. Rather than allocating hundreds of per-frame clips inside loops, define persistent visual clips and animate properties smoothly with `keyframes`.

## Three Authoring Levels

1. **Level 1 (Sequential Scenes):** `compose`, `sequence`, `parallel`, and built-in transitions (`crossfade`, `wipe`, `slide`, `dissolve`).
2. **Level 2 (Layered Tracks & Keyframes):** `track`, `text`, `shape`, `solid`, `image`, `svg`, `model3d`, `text3d`, and keyframe maps (`opacity`, `transform.x`, `transform.y`, `transform.scale`, `transform.rotation`).
3. **Level 3 (Layout & Multi-Target):** `stack`, `row`, `column`, `grid`, `adjustment`, and multi-file manifests via `defineMain` + `defineScene` + `defineTimeline`.

```ts
import { compose, track, shape, text, subtitles, crossfade, sequence, defineComponent, component, timeline } from "cinecode";
import { track as coreTrack, text as coreText } from "cinecode/core";

const Badge = defineComponent<{ label: string }>("badge", ({ label }) =>
  timeline([coreTrack("badge-layer", [coreText(label, 28, { start: 0, duration: 2, fill: "#38bdf8" })])]),
);

export default compose(
  {
    name: "showcase",
    size: "1080p",
    fps: 30,
    duration: "6s",
    outputs: [{ path: "output/master.mp4", format: "mp4", quality: "final" }],
  },
  [
    track("bg", [shape("rectangle", { width: 1920, height: 1080, fill: "#09090b" }).for("6s")]),
    track("titles", [
      sequence([
        text("Act I", { fontSize: 80, color: "#f8fafc", anchor: "center" }).for("3s"),
        crossfade("0.5s"),
        text("Act II", { fontSize: 80, color: "#38bdf8", anchor: "center" })
          .animate("opacity", [{ at: 0, value: 0 }, { at: 0.5, value: 1, easing: "easeOutCubic" }])
          .for("3.5s"),
      ]),
    ]),
    track("captions", [
      component(Badge, { label: "v1" }).for("2s"),
      subtitles("Declarative deterministic rendering", { placement: "bottom" }).at("2s").for("3s"),
    ]),
  ],
);
```

## Timing & Duration Rules

- `.at(time)` sets explicit composition start time (`"1.5s"` or frame count).
- `.for(duration)` sets clip duration; when both `duration` and `end` appear, `duration` wins.
- `.after(id)` chains relative to a prior clip ID without manual arithmetic.
- Keyframe times are clip-relative seconds sorted ascending; unsorted keyframes raise [`CC3004`](../messages/cc3004.md).
