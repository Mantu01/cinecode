---
id: reference-schemas-air-clips
title: AIR Clip Types
description: All 23 AIR v1 discriminated leaf clip schemas.
kind: reference
contract:
  type: schema
  target: AirLeafNodeSchema
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/schemas/air-schema.md
---

# AIR Clip Types

<!-- GENERATED:START id="clips" -->
| Clip Type | Required | Key Properties |
| --- | --- | --- |
| `adjustment` | — | id, at, for, after, during, start, duration, loop |
| `audio` | src | id, at, for, after, during, start, duration, loop |
| `audioVisualizer` | trackRef, vizType | id, at, for, after, during, start, duration, loop |
| `canvas` | — | id, at, for, after, during, start, duration, loop |
| `chromakey` | src | id, at, for, after, during, start, duration, loop |
| `component` | ref | id, at, for, after, during, start, duration, loop |
| `dataViz` | data, chartType | id, at, for, after, during, start, duration, loop |
| `gradient-mesh` | gridCols, gridRows, anchors | id, at, for, after, during, start, duration, loop |
| `image` | src | id, at, for, after, during, start, duration, loop |
| `meshwarp` | src, cols, rows | id, at, for, after, during, start, duration, loop |
| `model3d` | src | id, at, for, after, during, start, duration, loop |
| `multiCamera` | src, cameras | id, at, for, after, during, start, duration, loop |
| `noise` | params | id, at, for, after, during, start, duration, loop |
| `particle` | params | id, at, for, after, during, start, duration, loop |
| `shape` | shape | id, at, for, after, during, start, duration, loop |
| `solid` | color | id, at, for, after, during, start, duration, loop |
| `sound` | ref | id, at, for, after, during, start, duration, loop |
| `sticker` | emoji, size | id, at, for, after, during, start, duration, loop |
| `subtitle` | — | id, at, for, after, during, start, duration, loop |
| `svg` | — | id, at, for, after, during, start, duration, loop |
| `text` | text | id, at, for, after, during, start, duration, loop |
| `text3d` | — | id, at, for, after, during, start, duration, loop |
| `tts` | text | id, at, for, after, during, start, duration, loop |
| `video` | src | id, at, for, after, during, start, duration, loop |
<!-- GENERATED:END -->
