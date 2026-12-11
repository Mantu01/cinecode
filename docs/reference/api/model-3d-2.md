---
id: reference-api-model-3d-2
title: cinecode/model-3d (2/4)
description: API exports shard 2 for cinecode/model-3d.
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

# `cinecode/model-3d` (Part 2/4)

Shard 2 of 4 for `cinecode/model-3d`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `DepthBuffer` | interface | `DepthBuffer` |
| `depthBufferToCanvas` | function | `(buffer: DepthBuffer): Canvas` |
| `displaceCanvas` | function | `(sourceCtx: SKRSContext2D, targetCtx: SKRSContext2D, widt...` |
| `DisplacementOptions` | interface | `DisplacementOptions` |
| `displaceMesh` | function | `(geometry: MeshGeometry, sampler: HeightmapSampler, optio...` |
| `encodeRgbaToPng` | function | `(texture: Scene3dTexture): Buffer` |
| `eulerToQuat` | function | `(rx: number, ry: number, rz: number): Quat` |
| `evalSH` | const | `(sh: SphericalHarmonics3, normal: Vec3): RgbColor` |
| `exportSceneToGlb` | function | `(scene: Scene3dDescriptor): Buffer` |
| `exportSceneToGltf` | function | `(scene: Scene3dDescriptor, options?: GltfExportOptions): ...` |
| `exportSceneToObj` | function | `(scene: Scene3dDescriptor, options?: ObjExportOptions): O...` |
| `extractCompositionScene3d` | function | `(composition: Composition, rootDir: string, mediaDir?: st...` |
| `extrude3d` | function | `(points2d: ReadonlyArray<readonly [number, number]>, dept...` |
| `GeneratedGeometry` | interface | `GeneratedGeometry` |
| `getAccessorData` | function | `(api: GLTFAPI, accessorIndex: number): Float32Array \| Uin...` |
| `GLBScene` | interface | `GLBScene` |
| `glbToScene3d` | function | `(api: GLTFAPI, name?: string, decodedImages?: ReadonlyMap...` |
| `GLTFAccessor` | interface | `GLTFAccessor` |
| `GLTFAnimation` | interface | `GLTFAnimation` |
| `GLTFAnimationChannel` | interface | `GLTFAnimationChannel` |
| `GLTFAnimationSampler` | interface | `GLTFAnimationSampler` |
| `GLTFAPI` | interface | `GLTFAPI` |
| `GLTFBuffer` | interface | `GLTFBuffer` |
| `GLTFBufferView` | interface | `GLTFBufferView` |
| `GLTFCamera` | interface | `GLTFCamera` |
| `GltfDocumentResult` | interface | `GltfDocumentResult` |
| `GltfExportOptions` | interface | `GltfExportOptions` |
| `GltfExportResult` | interface | `GltfExportResult` |
| `GltfExportStats` | interface | `GltfExportStats` |
| `GLTFMaterial` | interface | `GLTFMaterial` |
| `GLTFMesh` | interface | `GLTFMesh` |
| `GLTFMeshPrimitive` | interface | `GLTFMeshPrimitive` |
| `GLTFNode` | interface | `GLTFNode` |
| `GLTFSampler` | interface | `GLTFSampler` |
| `GLTFScene` | interface | `GLTFScene` |
| `GLTFTexture` | interface | `GLTFTexture` |
| `HeightmapSampler` | type | `HeightmapSampler` |
| `identityMat4` | function | `(): Mat4` |
| `identityMatrix4` | function | `(): Mat4` |
| `InterpolationMode` | type | `InterpolationMode` |
| `LightingConfig` | interface | `LightingConfig` |
| `linearizeDepth` | function | `(ndcZ: number, near: number, far: number): number` |
| `lookAtMatrix4` | function | `(eye: readonly number[], center: readonly number[], up?: ...` |
| `Mat4` | type | `Mat4` |
| `mat4FromQuat` | function | `(rotation: Quat): Mat4` |
| `mat4FromTrs` | function | `(translation: Vec3, rotation: Quat, scale: Vec3): Mat4` |
| `MaterialSlotOverride` | interface | `MaterialSlotOverride` |
| `MeshGeometry` | interface | `MeshGeometry` |
| `Model3dOptions` | interface | `Model3dOptions` |
| `Model3dRenderer` | class | `typeof Model3dRenderer` |
| `Model3dResult` | interface | `Model3dResult` |
| `multiplyMat4` | function | `(a: Mat4, b: Mat4): Mat4` |
| `multiplyMatrices4` | function | `(a: Mat4, b: Mat4): Mat4` |
| `ObjExportOptions` | interface | `ObjExportOptions` |
| `ObjExportResult` | interface | `ObjExportResult` |
| `ObjExportStats` | interface | `ObjExportStats` |
| `opIntersection` | function | `(d1: number, d2: number): number` |
| `opLimitedRepetition` | function | `(p: Vec3, s: number, l: Vec3): Vec3` |
| `opRepetition` | function | `(p: Vec3, c: Vec3): Vec3` |
| `opSmoothIntersection` | function | `(d1: number, d2: number, k?: number): number` |
| `opSmoothSubtraction` | function | `(d1: number, d2: number, k?: number): number` |
| `opSmoothUnion` | function | `(d1: number, d2: number, k?: number): number` |
| `opSubtraction` | function | `(d1: number, d2: number): number` |
| `opUnion` | function | `(d1: number, d2: number): number` |
| `parseAnimationClips` | function | `(api: GLTFAPI): AnimationClip[]` |
| `parseCsvPointCloud` | function | `(data: string, options?: CsvParseOptions): PointCloudData` |
| `parseGLB` | function | `(buffer: Uint8Array): Promise<GLTFAPI>` |
<!-- GENERATED:END -->
