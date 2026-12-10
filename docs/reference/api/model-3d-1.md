---
id: reference-api-model-3d-1
title: cinecode/model-3d (1/4)
description: API exports shard 1 for cinecode/model-3d.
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

# `cinecode/model-3d` (Part 1/4)

Shard 1 of 4 for `cinecode/model-3d`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `AlphaMode` | type | `AlphaMode` |
| `AnimationChannel` | interface | `AnimationChannel` |
| `AnimationClip` | interface | `AnimationClip` |
| `AnimationConfig` | interface | `AnimationConfig` |
| `AnimationPlayback` | interface | `AnimationPlayback` |
| `applyMaterialOverride` | function | `(material: PBRMaterial, override: MaterialSlotOverride): ...` |
| `applyScreenSpaceAO` | function | `(colorBuffer: Uint8ClampedArray, depthBuffer: Float32Arra...` |
| `applySkinning` | function | `(vertices: Float32Array, normals: Float32Array \| undefine...` |
| `Bone` | interface | `Bone` |
| `BoneTargetType` | type | `BoneTargetType` |
| `box3d` | function | `(width?: number, height?: number, depth?: number): Genera...` |
| `buildGltfDocument` | function | `(scene: Scene3dDescriptor): GltfDocumentResult` |
| `buildMesh` | function | `(positions: Float32Array, normals: Float32Array, uvs: Flo...` |
| `buildSceneGraph` | function | `(api: GLTFAPI): readonly SceneNode[]` |
| `buildSkeletonState` | function | `(api: GLTFAPI, skinIndex?: number): SkeletonState \| null` |
| `buildSkinBindings` | function | `(api: GLTFAPI): SkinBinding[]` |
| `calculateCoC` | function | `(depth: number, focusDistance: number, focalLength?: numb...` |
| `calculatePCSS` | const | `(map: DepthShadowMap, uv: Vec2, receiverDepth: number, co...` |
| `CameraConfig` | interface | `CameraConfig` |
| `ClippingPlane` | interface | `ClippingPlane` |
| `ColorPaletteName` | type | `ColorPaletteName` |
| `computeAO` | function | `(p: Vec3, normal: Vec3, sdf: SDFEvaluator, steps?: number...` |
| `computeBoneWorldMatrices` | function | `(skeleton: SkeletonState, playback: AnimationPlayback): M...` |
| `computeBoneWorldMatrix` | function | `(boneIndex: number, playback: AnimationPlayback, skeleton...` |
| `computeNormal` | function | `(p: Vec3, sdf: SDFEvaluator, eps?: number): Vec3` |
| `computeSHFromCubeMap` | function | `(cubeTex: CubeTexture, sampleSteps?: number): SphericalHa...` |
| `computeSkinMatrices` | function | `(skeleton: SkeletonState, playback: AnimationPlayback): M...` |
| `computeTangents` | function | `(positions: Float32Array, normals: Float32Array, uvs: Flo...` |
| `computeVertexColors` | function | `(normals: Float32Array \| undefined, vertexCount: number, ...` |
| `cone3d` | function | `(radius?: number, height?: number, segments?: number): Ge...` |
| `createHyperboloid` | function | `(options?: HyperboloidOptions): MeshGeometry` |
| `createIcosahedron` | function | `(options?: IcosahedronOptions): MeshGeometry` |
| `createImageHeightmapSampler` | function | `(image: { width: number; height: number; data: Uint8Clamp...` |
| `createMaterial3d` | function | `(options?: Partial<Scene3dMaterial>): Scene3dMaterial` |
| `createMobiusStrip` | function | `(options?: MobiusStripOptions): MeshGeometry` |
| `createPerlinHeightmapSampler` | function | `(options?: { scale?: number; octaves?: number; persistenc...` |
| `createPrimitiveMesh` | function | `(shape: PrimitiveShape \| string, options?: Record<string,...` |
| `createScene3d` | function | `(name?: string, options?: { readonly background?: string;...` |
| `createSpirographRibbon` | function | `(options?: SpirographOptions): MeshGeometry` |
| `createTessellatedGrid` | function | `(options?: TessellatedGridOptions): MeshGeometry` |
| `createTessellatedSphere` | function | `(options?: TessellatedSphereOptions): MeshGeometry` |
| `createTorusKnot` | function | `(options?: TorusKnotOptions): MeshGeometry` |
| `createVoronoiMesh` | function | `(options?: VoronoiMeshOptions): MeshGeometry` |
| `createWaterWaveSampler` | function | `(octaves: WaveOctave[]): HeightmapSampler` |
| `cylinder3d` | function | `(radiusTop?: number, radiusBottom?: number, height?: numb...` |
| `decodeCanvasMetallicRoughness` | function | `(canvas: Canvas): DecodedMetallicRoughness` |
| `decodeCanvasNormalMap` | function | `(canvas: Canvas): DecodedNormalMap` |
| `DecodedMetallicRoughness` | interface | `DecodedMetallicRoughness` |
| `DecodedNormalMap` | interface | `DecodedNormalMap` |
| `decodeMetallicRoughnessTexture` | function | `(imageData: ImageData): DecodedMetallicRoughness` |
| `decodeNormalMap` | function | `(imageData: ImageData): DecodedNormalMap` |
| `DEFAULT_MATERIAL` | const | `PBRMaterial` |
<!-- GENERATED:END -->
