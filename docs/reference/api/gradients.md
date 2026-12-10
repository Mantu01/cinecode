---
id: reference-api-gradients
title: cinecode/gradients
description: API exports for cinecode/gradients.
kind: reference
contract:
  type: api
  target: ./gradients
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/gradients`

Import from `cinecode/gradients` (8 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `drawMeshGradient` | function | `(ctx: SKRSContext2D, width: number, height: number, ancho...` |
| `generateMeshGradient` | function | `(width: number, height: number, anchors: readonly MeshAnc...` |
| `generateRegularAnchors` | function | `(cols: number, rows: number, baseColors: readonly string[...` |
| `getCachedMeshCanvas` | function | `(width: number, height: number, anchors: readonly MeshAnc...` |
| `hashAnchors` | function | `(anchors: readonly MeshAnchor[], width: number, height: n...` |
| `MeshAnchor` | interface | `MeshAnchor` |
| `MeshSample` | interface | `MeshSample` |
| `sampleMeshGradient` | function | `(x: number, y: number, anchors: readonly MeshAnchor[], wi...` |
<!-- GENERATED:END -->
