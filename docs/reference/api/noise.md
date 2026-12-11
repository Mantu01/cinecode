---
id: reference-api-noise
title: cinecode/noise
description: API exports for cinecode/noise.
kind: reference
contract:
  type: api
  target: ./noise
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/noise`

Import from `cinecode/noise` (17 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `createPerlin3` | function | `(seed: number): (x: number, y: number, z: number) => number` |
| `createSimplex3` | function | `(seed: number): (x: number, y: number, z: number) => number` |
| `createValue3` | function | `(seed: number): (x: number, y: number, z: number) => number` |
| `generateNoiseTexture` | function | `(width: number, height: number, params: NoiseTextureParam...` |
| `makeNoiseFill` | function | `(params: NoiseFillParams, width: number, height: number, ...` |
| `NoiseFillParams` | type | `NoiseFillParams` |
| `noiseFunction` | function | `(kind: NoiseKind, seed: number): NoiseFunction` |
| `NoiseKind` | type | `"value" \| "simplex" \| "perlin"` |
| `NoiseOutputType` | type | `NoiseOutputType` |
| `NoiseTextureParams` | interface | `NoiseTextureParams` |
| `perlin2` | function | `(x: number, y: number): number` |
| `perlin3` | function | `(x: number, y: number, z: number): number` |
| `sampleNoiseAt` | function | `(nx: number, ny: number, nz: number, kind: NoiseKind, see...` |
| `simplex2` | function | `(x: number, y: number): number` |
| `simplex3` | function | `(x: number, y: number, z: number): number` |
| `value2` | function | `(x: number, y: number): number` |
| `value3` | function | `(x: number, y: number, z: number): number` |
<!-- GENERATED:END -->
