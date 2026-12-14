---
id: reference-api-renderer-3
title: cinecode/renderer (3/3)
description: API exports shard 3 for cinecode/renderer.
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

# `cinecode/renderer` (Part 3/3)

Shard 3 of 3 for `cinecode/renderer`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `OutputColorSpace` | type | `OutputColorSpace` |
| `Paint` | type | `Paint` |
| `parseColor` | function | `(input: string): Rgba` |
| `PerspectiveProjection` | interface | `PerspectiveProjection` |
| `pingPong` | function | `(time: number, duration: number): number` |
| `Pose` | type | `Readonly<Record<string, number>>` |
| `poseSkeleton` | function | `(skeleton: Skeleton, pose?: Pose, anchor?: SkeletonAnchor...` |
| `poseSkeletonTransforms` | function | `(skeleton: Skeleton, pose?: Pose, anchor?: SkeletonAnchor...` |
| `preflightText` | function | `(composition: Composition, options?: TextPreflightOptions...` |
| `PreparedText` | interface | `PreparedText` |
| `prepareText` | function | `(options: TextLayoutOptions): PreparedText` |
| `ProcessCacheRegistry` | class | `typeof ProcessCacheRegistry` |
| `progress` | function | `(time: number, duration: number): number` |
| `ProjectionKind` | type | `ProjectionKind` |
| `pulse` | function | `(hz: number, time: number, sharpness?: number): number` |
| `Quat` | type | `Quat` |
| `quaternionFromAxisAngle` | function | `(axis: Vec3, degrees: number): Quat` |
| `quaternionFromEuler` | function | `(pitchDegrees: number, yawDegrees: number, rollDegrees: n...` |
| `quaternionToEuler` | function | `(orientation: Quat): { readonly pitch: number; readonly y...` |
| `RadialGradient` | interface | `RadialGradient` |
| `registerBundledFonts` | function | `(): readonly BundledFontRecord[]` |
| `registerFont` | function | `(face: FontFace): void` |
| `releaseSessionCaches` | function | `(sessionId: string): void` |
| `remap` | function | `(value: number, inMin: number, inMax: number, outMin: num...` |
| `renderMultiCameraFrame` | function | `(clip: MultiCameraClip, timeSeconds: number, options: Mul...` |
| `renderMultiCameraPreview` | function | `(clip: MultiCameraClip, timeSeconds: number, options: Mul...` |
| `renderMultiCameraView` | function | `(clip: MultiCameraClip, view: CameraViewState, options: M...` |
| `RenderSession` | interface | `RenderSession` |
| `resetBoundsMissCounts` | function | `(): void` |
| `resetLiveSessionCount` | function | `(): void` |
| `resolveColorManagementConfig` | function | `(config?: ColorManagementConfig): ResolvedColorManagement` |
| `ResolvedColorManagement` | interface | `ResolvedColorManagement` |
| `ResolvedFrameClip` | interface | `ResolvedFrameClip` |
| `resolveRenderableFrameClips` | function | `(composition: Composition, frame: number, viewportWidth?:...` |
| `Rgba` | interface | `Rgba` |
| `RgbTriplet` | type | `RgbTriplet` |
| `rotateQuaternion` | function | `(orientation: Quat, axis: Vec3, degrees: number): Quat` |
| `saw` | function | `(from: number, to: number, hz: number, time: number, phas...` |
| `SessionEntryRecord` | interface | `SessionEntryRecord` |
| `setUseSystemFonts` | function | `(enabled: boolean): void` |
| `Skeleton` | type | `Skeleton` |
| `SkeletonAnchor` | interface | `SkeletonAnchor` |
| `SkeletonPoseResolution` | interface | `SkeletonPoseResolution` |
| `slerpQuaternion` | function | `(from: Quat, to: Quat, t: number): Quat` |
| `SolvedBoneTransform` | interface | `SolvedBoneTransform` |
| `spin` | function | `(revolutionsPerSecond: number, time: number, startAngle?:...` |
| `springTo` | function | `(from: number, to: number, time: number, stiffness?: numb...` |
| `targetFrom2d` | function | `(target: FollowTarget2D, planeDepth?: number): Vec3` |
| `TextLayoutOptions` | interface | `TextLayoutOptions` |
| `TextLetter` | interface | `TextLetter` |
| `TextLetterLayout` | interface | `TextLetterLayout` |
| `TextMeasureStyle` | interface | `TextMeasureStyle` |
| `TextMetricsResult` | interface | `TextMetricsResult` |
| `TextPreflightFinding` | interface | `TextPreflightFinding` |
| `TextPreflightOptions` | interface | `TextPreflightOptions` |
| `TextPreflightReport` | interface | `TextPreflightReport` |
| `TextStyle` | interface | `TextStyle` |
| `timeScope` | function | `(globalTime: number, options: TimeScopeOptions): number` |
| `TimeScopeOptions` | interface | `TimeScopeOptions` |
| `toHexString` | function | `(rgba: Rgba): string` |
| `TransferFunction` | type | `TransferFunction` |
| `transformBox` | function | `(box: ContentBox, transform: Transform): Bounds` |
<!-- GENERATED:END -->
