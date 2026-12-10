---
id: reference-api-model-3d-3
title: cinecode/model-3d (3/4)
description: API exports shard 3 for cinecode/model-3d.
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

# `cinecode/model-3d` (Part 3/4)

Shard 3 of 4 for `cinecode/model-3d`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `parseGLTF` | function | `(json: Record<string, unknown>, binary?: Uint8Array): GLT...` |
| `parseHexColorRgb` | function | `(value: string): RgbColor` |
| `parseJsonPointCloud` | function | `(data: string \| unknown): PointCloudData` |
| `parsePcdPointCloud` | function | `(data: string \| ArrayBuffer \| Uint8Array): PointCloudData` |
| `parsePointCloud` | function | `(data: string \| ArrayBuffer \| Uint8Array, format?: "csv" ...` |
| `parseXyzPointCloud` | function | `(data: string): PointCloudData` |
| `PbrContext` | interface | `PbrContext` |
| `PbrEnvironment` | interface | `PbrEnvironment` |
| `PbrLight` | interface | `PbrLight` |
| `PBRMaterial` | interface | `PBRMaterial` |
| `pbrShade` | function | `(normal: Vec3, viewDirection: Vec3, light: PbrLight, mate...` |
| `pbrShadeContext` | function | `(normal: Vec3, context: PbrContext): RgbColor` |
| `PCSSOptions` | type | `PcssConfig` |
| `PCSSResult` | type | `PCSSResult` |
| `pcssShadowFactor` | const | `(map: DepthShadowMap, uv: Vec2, receiverDepth: number, co...` |
| `perspectiveMatrix4` | function | `(fov: number, aspect: number, near: number, far: number):...` |
| `plane3d` | function | `(width?: number, depth?: number): GeneratedGeometry` |
| `Point3d` | interface | `Point3d` |
| `PointCloudBounds` | interface | `PointCloudBounds` |
| `PointCloudData` | interface | `PointCloudData` |
| `PointCloudOctree` | class | `typeof PointCloudOctree` |
| `PointCloudPoint` | interface | `PointCloudPoint` |
| `PointCloudRenderer` | class | `typeof PointCloudRenderer` |
| `PointCloudRenderOptions` | interface | `PointCloudRenderOptions` |
| `POISSON_DISK_32` | const | `readonly Vec2[]` |
| `PoissonDiskSample` | type | `Vec2` |
| `PrimitiveMeshOptions` | type | `PrimitiveMeshOptions` |
| `PrimitiveType` | type | `PrimitiveShape` |
| `projectToSH` | const | `(cubeTex: CubeTexture, sampleSteps?: number): SphericalHa...` |
| `Quat` | type | `Quat` |
| `quatMultiply` | function | `(a: Quat, b: Quat): Quat` |
| `quatNormalize` | function | `(q: Quat): Quat` |
| `quatSlerp` | function | `(a: Quat, b: Quat, t: number): Quat` |
| `rasterizeTriangles` | function | `(triangles: readonly SoftwareTriangle[], context: RasterP...` |
| `RasterPassContext` | interface | `RasterPassContext` |
| `RaymarchEngine` | class | `typeof RaymarchEngine` |
| `RaymarchHit` | interface | `RaymarchHit` |
| `RaymarchOptions` | interface | `RaymarchOptions` |
| `Render3dBackend` | type | `Render3dBackend` |
| `renderScene3dSoftware` | function | `(scene: Scene3dDescriptor, frame: number, fps: number, op...` |
| `renderShadowDepthPass` | function | `(worldTris: ReadonlyArray<{ readonly positions: readonly ...` |
| `resolveCameraEye` | function | `(time: number, camera?: CameraViewParams, animation?: Cam...` |
| `resolveLight` | function | `(direction: readonly [number, number, number], color: Rgb...` |
| `resolveMaterialOverrides` | function | `(material: PBRMaterial, index: number \| undefined, overri...` |
| `RgbaColor` | type | `RgbaColor` |
| `RgbColor` | type | `RgbColor` |
| `rotateSH` | function | `(sh: SphericalHarmonics3, rotX: number, rotY: number, rot...` |
| `rotateVectorByEuler` | const | `(v: Vec3, rotX: number, rotY: number, rotZ: number): Vec3` |
| `sampleChannel` | function | `(channel: AnimationChannel, time: number): number[]` |
| `sampleChannelAt` | function | `(channel: Float32Array, width: number, height: number, u:...` |
| `sampleNormalAt` | function | `(decoded: DecodedNormalMap, u: number, v: number, scale?:...` |
| `samplePalette` | function | `(palette: ColorPaletteName, t: number): Rgb` |
| `sampleTextureAt` | function | `(texture: { readonly width: number; readonly height: numb...` |
| `scaleSH` | function | `(sh: SphericalHarmonics3, exposureEV: number, tint?: RgbC...` |
| `Scene3dBuilder` | class | `typeof Scene3dBuilder` |
| `Scene3dCamera` | interface | `Scene3dCamera` |
| `Scene3dDescriptor` | interface | `Scene3dDescriptor` |
| `Scene3dLight` | interface | `Scene3dLight` |
| `Scene3dMaterial` | interface | `Scene3dMaterial` |
| `Scene3dMesh` | interface | `Scene3dMesh` |
| `Scene3dNode` | interface | `Scene3dNode` |
| `Scene3dTexture` | interface | `Scene3dTexture` |
| `SceneNode` | interface | `SceneNode` |
| `sdBox` | function | `(p: Vec3, b: Vec3): number` |
<!-- GENERATED:END -->
