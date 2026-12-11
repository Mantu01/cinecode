---
id: reference-api-renderer-1
title: cinecode/renderer (1/3)
description: API exports shard 1 for cinecode/renderer.
kind: reference
contract:
  type: api
  target: ./renderer
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/renderer.md
---

# `cinecode/renderer` (Part 1/3)

Shard 1 of 3 for `cinecode/renderer`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `alpha` | function | `(color: string \| Rgba, a: number): Rgba` |
| `applyCameraPose` | function | `(camera: Camera, pose: CameraPose): void` |
| `Bone` | interface | `Bone` |
| `Bounds` | interface | `Bounds` |
| `BoundsContext` | interface | `BoundsContext` |
| `BoundsResult` | type | `Bounds` |
| `BUNDLED_FONT_FAMILIES` | const | `readonly string[]` |
| `BundledFontRecord` | interface | `BundledFontRecord` |
| `CacheCategory` | type | `CacheCategory` |
| `Camera` | class | `typeof Camera` |
| `CameraKeyframe` | interface | `CameraKeyframe` |
| `CameraPose` | interface | `CameraPose` |
| `CameraProjection` | type | `CameraProjection` |
| `CameraRigKind` | type | `CameraRigKind` |
| `CameraRigOptions` | type | `CameraRigOptions` |
| `cameraRigRegistry` | const | `CameraRigRegistry` |
| `CameraRigRegistry` | class | `typeof CameraRigRegistry` |
| `CameraState` | interface | `CameraState` |
| `CameraTrack` | interface | `CameraTrack` |
| `canvasBytes` | function | `(canvas: Canvas): number` |
| `canvasPairBytes` | function | `(pair: [Canvas, Canvas]): number` |
| `CATEGORY_QUOTA_RATIOS` | const | `Record<CacheCategory, number>` |
| `checkMissingGlyphs` | function | `(text: string, style: TextStyle): string[]` |
| `clearMultiCameraCache` | function | `(session?: RenderSession): void` |
| `clearTextLayoutCache` | function | `(): void` |
| `clipTransform` | function | `(clip: VisualClip): Transform` |
| `COLOR_SPACES` | const | `Readonly<Record<ColorSpace, ColorSpaceDefinition>>` |
| `ColorManagementConfig` | interface | `ColorManagementConfig` |
| `ColorSpace` | type | `ColorSpace` |
| `ColorSpaceDefinition` | interface | `ColorSpaceDefinition` |
| `ColorTransform` | interface | `ColorTransform` |
| `compositeCameraTransition` | function | `(state: MultiCameraFrameState, fromCanvas: Canvas, toCanv...` |
| `configureProcessCacheRegistry` | function | `(budgetBytes: number): void` |
| `ConicGradient` | interface | `ConicGradient` |
| `ContentBox` | interface | `ContentBox` |
| `convertPixelBuffer` | function | `(data: Uint8ClampedArray, from: ColorSpace, to: ColorSpac...` |
| `createCamera` | function | `(options?: { projection?: CameraProjection; aspect?: numb...` |
| `createCameraRig` | function | `(kind: CameraRigKind, options?: CameraRigOptions): Camera` |
| `createColorTransform` | function | `(from: ColorSpace, to: ColorSpace): ColorTransform` |
| `createFollowCamera` | function | `(options?: FollowCameraOptions): FollowCamera` |
| `createOrbitCamera` | function | `(options?: OrbitCameraOptions): OrbitCamera` |
| `createRenderSession` | function | `(idOrOptions?: string \| CreateRenderSessionOptions): Rend...` |
| `CreateRenderSessionOptions` | interface | `CreateRenderSessionOptions` |
| `darken` | function | `(color: string \| Rgba, amount: number): Rgba` |
| `DEFAULT_ORTHOGRAPHIC` | const | `OrthographicProjection` |
| `DEFAULT_PERSPECTIVE` | const | `PerspectiveProjection` |
| `drawSkeleton` | function | `(ctx: SKRSContext2D, skeleton: Skeleton, pose?: Pose, par...` |
| `DrawSkeletonParams` | interface | `DrawSkeletonParams` |
| `evaluateCameraTrack` | function | `(track: CameraTrack, timeSeconds: number): CameraPose \| null` |
| `flushFontFallbackWarnings` | function | `(): string \| null` |
| `focalLengthToFov` | function | `(focalLengthMm: number, sensorHeightMm?: number): number` |
| `FollowCamera` | class | `typeof FollowCamera` |
| `FollowCameraOptions` | interface | `FollowCameraOptions` |
| `FollowCameraState` | interface | `FollowCameraState` |
| `FollowTarget2D` | interface | `FollowTarget2D` |
| `FollowTargetResolver` | type | `FollowTargetResolver` |
| `FontFace` | interface | `FontFace` |
| `FontFallbackEvent` | interface | `FontFallbackEvent` |
| `FontFallbackResolver` | class | `typeof FontFallbackResolver` |
| `FontRun` | interface | `FontRun` |
| `forwardVector` | function | `(orientation: Quat): Vec3` |
| `fovToFocalLength` | function | `(fovDegrees: number, sensorHeightMm?: number): number` |
| `FrameSurfaceState` | interface | `FrameSurfaceState` |
| `getBoundsMissCounts` | function | `(): Readonly<Record<string, number>>` |
| `getBundledFontPath` | function | `(family: string): string \| undefined` |
| `getDefaultFontFallbackResolver` | function | `(): FontFallbackResolver` |
<!-- GENERATED:END -->
