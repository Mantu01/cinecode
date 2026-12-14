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
| `beat` | function | `(time: number, bpm: number): { readonly index: number; re...` |
| `Bone` | interface | `Bone` |
| `bounce` | function | `(from: number, to: number, time: number, duration: number...` |
| `Bounds` | interface | `Bounds` |
| `BoundsContext` | interface | `BoundsContext` |
| `BoundsResult` | type | `Bounds` |
| `buildScopedRasterComposition` | function | `(composition: Composition, leafClip: VisualClip, ancestor...` |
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
| `concatAncestorMatrix` | function | `(parent: Matrix2D, local: Matrix2D): Matrix2D` |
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
| `cycle` | function | `(time: number, duration: number): number` |
| `darken` | function | `(color: string \| Rgba, amount: number): Rgba` |
| `decomposeMatrix2d` | function | `(m: Matrix2D): { readonly x: number; readonly y: number; ...` |
| `DEFAULT_ORTHOGRAPHIC` | const | `OrthographicProjection` |
| `DEFAULT_PERSPECTIVE` | const | `PerspectiveProjection` |
| `drawSkeleton` | function | `(ctx: SKRSContext2D, skeleton: Skeleton, pose?: Pose, par...` |
| `DrawSkeletonParams` | interface | `DrawSkeletonParams` |
| `effectiveClipTransform` | function | `(clip: VisualClip): Transform \| undefined` |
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
<!-- GENERATED:END -->
