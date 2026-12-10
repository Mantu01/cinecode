---
id: reference-api-model-3d-4
title: cinecode/model-3d (4/4)
description: API exports shard 4 for cinecode/model-3d.
kind: reference
contract:
  type: api
  target: ./model-3d
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/model-3d.md
---

# `cinecode/model-3d` (Part 4/4)

Shard 4 of 4 for `cinecode/model-3d`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `sdCone` | function | `(p: Vec3, c: [number, number], h: number): number` |
| `SDFEvaluator` | type | `SDFEvaluator` |
| `sdJulia3D` | function | `(p: Vec3, c?: [number, number, number, number], iteration...` |
| `sdMandelbulb` | function | `(p: Vec3, power?: number, maxIterations?: number): number` |
| `sdMengerSponge` | function | `(p: Vec3, iterations?: number): number` |
| `sdMetaballs` | function | `(p: Vec3, balls: MetaballSpec[], k?: number): number` |
| `sdPlane` | function | `(p: Vec3, n: Vec3, h: number): number` |
| `sdRoundCylinder` | function | `(p: Vec3, ra: number, rb: number, h: number): number` |
| `sdSphere` | function | `(p: Vec3, radius: number): number` |
| `sdTorus` | function | `(p: Vec3, t: [number, number]): number` |
| `SH9` | type | `SphericalHarmonics3` |
| `shadeSurfacePixel` | function | `(input: SurfaceShadingInput): readonly [number, number, n...` |
| `SkeletalAnimationConfig` | interface | `SkeletalAnimationConfig` |
| `SkeletonState` | interface | `SkeletonState` |
| `SkinBinding` | interface | `SkinBinding` |
| `SkinnedMeshResult` | interface | `SkinnedMeshResult` |
| `SkinnedVertexData` | interface | `SkinnedVertexData` |
| `SoftwareTriangle` | interface | `SoftwareTriangle` |
| `SoftwareVertex` | interface | `SoftwareVertex` |
| `sphere3d` | function | `(radius?: number, segments?: number, rings?: number): Gen...` |
| `sphereTrace` | function | `(ro: Vec3, rd: Vec3, sdf: SDFEvaluator, options?: Raymarc...` |
| `SurfaceShadingInput` | interface | `SurfaceShadingInput` |
| `TessellatedGridOptions` | interface | `TessellatedGridOptions` |
| `TessellatedSphereOptions` | interface | `TessellatedSphereOptions` |
| `toGLBScene` | function | `(api: GLTFAPI): GLBScene` |
| `toneMapAces` | function | `(linear: RgbColor): RgbColor` |
| `torus3d` | function | `(majorRadius?: number, minorRadius?: number, radialSegs?:...` |
| `transformDirectionMat4` | function | `(m: Mat4, x: number, y: number, z: number): readonly [num...` |
| `transformPointMat4` | function | `(m: Mat4, x: number, y: number, z: number): readonly [num...` |
| `trsMatrix4` | function | `(translation: Vec3, rotation: Quat, scale: Vec3): Mat4` |
| `tryAcquireWebGl2` | function | `(width: number, height: number, canvas: Canvas): GlContex...` |
| `Vec3` | type | `Vec3` |
| `WaveOctave` | interface | `WaveOctave` |
| `WebGl2Backend` | class | `typeof WebGl2Backend` |
<!-- GENERATED:END -->
