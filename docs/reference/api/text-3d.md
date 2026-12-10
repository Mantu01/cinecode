---
id: reference-api-text-3d
title: cinecode/text-3d
description: API exports for cinecode/text-3d.
kind: reference
contract:
  type: api
  target: ./text-3d
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/text-3d`

Import from `cinecode/text-3d` (15 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `ChamferProfile` | type | `ChamferProfile` |
| `chamferProfileOffset` | function | `(t: number, profile: ChamferProfile): number` |
| `clearText3dMeshCache` | function | `(): void` |
| `createTextStyle3d` | function | `(frontColor?: string, sideColor?: string, backColor?: str...` |
| `ExtrudeOptions` | interface | `ExtrudeOptions` |
| `extrudeTextGeometry` | function | `(text: string, style: Text3dStyle, options?: ExtrudeOptio...` |
| `extrudeVectorText` | function | `(text: string, options?: TextExtrusionOptions): Promise<M...` |
| `MeshData` | interface | `MeshData` |
| `projectMeshBounds` | function | `(mesh: MeshData, options?: Text3dRenderOptions): { readon...` |
| `renderTextMesh` | function | `(ctx: SKRSContext2D, mesh: MeshData, material: Text3DMate...` |
| `shadeColor` | function | `(color: string, factor: number): string` |
| `Text3DMaterial` | interface | `Text3DMaterial` |
| `Text3dRenderOptions` | interface | `Text3dRenderOptions` |
| `Text3dStyle` | interface | `Text3dStyle` |
| `TextExtrusionOptions` | interface | `TextExtrusionOptions` |
<!-- GENERATED:END -->
