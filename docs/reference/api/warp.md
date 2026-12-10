---
id: reference-api-warp
title: cinecode/warp
description: API exports for cinecode/warp.
kind: reference
contract:
  type: api
  target: ./warp
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/warp`

Import from `cinecode/warp` (12 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `applyHomography` | function | `(px: number, py: number, h: Homography): Point` |
| `applyWarp` | function | `(sourceCanvas: Canvas, grid: WarpGrid, outWidth: number, ...` |
| `applyWarpDisplacements` | function | `(grid: WarpGrid, warpPoints: readonly { col: number; row:...` |
| `computeAnimatedWarp` | function | `(time: number, cols: number, rows: number, srcWidth: numb...` |
| `createWarpGrid` | function | `(cols: number, rows: number, srcWidth: number, srcHeight:...` |
| `Homography` | type | `Homography` |
| `invertHomography` | function | `(h: Homography): Homography` |
| `isIdentityWarp` | function | `(grid: WarpGrid): boolean` |
| `Point` | interface | `Point` |
| `projectiveTransform` | function | `(srcPts: readonly Point[], dstPts: readonly Point[]): Hom...` |
| `WarpCell` | interface | `WarpCell` |
| `WarpGrid` | interface | `WarpGrid` |
<!-- GENERATED:END -->
