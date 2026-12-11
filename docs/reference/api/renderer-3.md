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
| `releaseSessionCaches` | function | `(sessionId: string): void` |
| `renderMultiCameraFrame` | function | `(clip: MultiCameraClip, timeSeconds: number, options: Mul...` |
| `renderMultiCameraPreview` | function | `(clip: MultiCameraClip, timeSeconds: number, options: Mul...` |
| `renderMultiCameraView` | function | `(clip: MultiCameraClip, view: CameraViewState, options: M...` |
| `RenderSession` | interface | `RenderSession` |
| `resetBoundsMissCounts` | function | `(): void` |
| `resetLiveSessionCount` | function | `(): void` |
| `resolveColorManagementConfig` | function | `(config?: ColorManagementConfig): ResolvedColorManagement` |
| `ResolvedColorManagement` | interface | `ResolvedColorManagement` |
| `Rgba` | interface | `Rgba` |
| `RgbTriplet` | type | `RgbTriplet` |
| `rotateQuaternion` | function | `(orientation: Quat, axis: Vec3, degrees: number): Quat` |
| `SessionEntryRecord` | interface | `SessionEntryRecord` |
| `setUseSystemFonts` | function | `(enabled: boolean): void` |
| `Skeleton` | type | `Skeleton` |
| `SkeletonAnchor` | interface | `SkeletonAnchor` |
| `slerpQuaternion` | function | `(from: Quat, to: Quat, t: number): Quat` |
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
| `toHexString` | function | `(rgba: Rgba): string` |
| `TransferFunction` | type | `TransferFunction` |
| `transformBox` | function | `(box: ContentBox, transform: Transform): Bounds` |
| `unionBounds` | function | `(rects: readonly Bounds[]): Bounds \| null` |
| `Vec3` | type | `Vec3` |
| `words` | function | `(text: string, locale?: string): string[]` |
| `WorkingColorSpace` | type | `WorkingColorSpace` |
<!-- GENERATED:END -->
