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
| `adjustment` | — | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `audio` | src | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `audioVisualizer` | trackRef, vizType | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `camera2d` | — | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `canvas` | — | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `cel` | — | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `chromakey` | src | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `component` | ref | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `dataViz` | data, chartType | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `gradient-mesh` | gridCols, gridRows, anchors | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `image` | src | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `meshwarp` | src, cols, rows | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `model3d` | src | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `multiCamera` | src, cameras | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `noise` | params | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `particle` | params | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `shape` | shape | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `solid` | color | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `sound` | ref | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `sticker` | emoji, size | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `subtitle` | — | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `svg` | — | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `text` | text | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `text3d` | — | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `tts` | text | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
| `video` | src | id, parentId, attachBone, zIndex, staticCache, cacheStrategy,... |
<!-- GENERATED:END -->
