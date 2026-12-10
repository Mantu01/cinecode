---
id: reference-api-renderer-2
title: cinecode/renderer (2/3)
description: API exports shard 2 for cinecode/renderer.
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

# `cinecode/renderer` (Part 2/3)

Shard 2 of 3 for `cinecode/renderer`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `getReferenceProfileMetadata` | function | `(space: ColorSpace): { readonly label: string; readonly w...` |
| `getRegisteredBundledFonts` | function | `(): readonly BundledFontRecord[]` |
| `getTextLayoutCacheStats` | function | `(): { size: number; hits: number; misses: number; }` |
| `getUseSystemFonts` | function | `(): boolean` |
| `GlyphPosition` | interface | `GlyphPosition` |
| `Gradient` | type | `Gradient` |
| `GradientStop` | interface | `GradientStop` |
| `GradientType` | type | `GradientType` |
| `graphemes` | function | `(text: string, locale?: string): string[]` |
| `hasCursiveScript` | function | `(text: string): boolean` |
| `Hsla` | interface | `Hsla` |
| `IccProfileInfo` | interface | `IccProfileInfo` |
| `inspectIccProfile` | function | `(input: Buffer \| string): IccProfileInfo` |
| `interpolateGradient` | function | `(from: Gradient, to: Gradient, t: number): Gradient` |
| `intersectBounds` | function | `(a: Bounds, b: Bounds): Bounds \| null` |
| `isBundledFontFamily` | function | `(family: string): boolean` |
| `isLinearSpace` | function | `(space: WorkingColorSpace \| ColorSpace): boolean` |
| `layoutTextLetters` | function | `(word: string, style: TextMeasureStyle): TextLetterLayout` |
| `lighten` | function | `(color: string \| Rgba, amount: number): Rgba` |
| `LinearGradient` | interface | `LinearGradient` |
| `LineMetrics` | interface | `LineMetrics` |
| `listColorSpaces` | function | `(): readonly ColorSpace[]` |
| `lookAtQuaternion` | function | `(position: Vec3, target: Vec3, up?: Vec3): Quat` |
| `Margin` | interface | `Margin` |
| `measureClipBounds` | function | `(clip: VisualClip, context: BoundsContext): BoundsResult` |
| `measureClipCorners` | function | `(clip: VisualClip, context: BoundsContext): readonly { re...` |
| `measureClipDrawBounds` | function | `(clip: VisualClip, context: BoundsContext): Bounds` |
| `measureGroupLocalBounds` | function | `(clip: GroupClip, context: BoundsContext): BoundsResult` |
| `measureText` | function | `(ctx: CanvasRenderingContext2D, text: string, style: Text...` |
| `measureTextWidth` | function | `(text: string, style: TextMeasureStyle): number` |
| `mixColors` | function | `(from: string \| Rgba, to: string \| Rgba, t: number): Rgba` |
| `MultiCameraPreviewOptions` | interface | `MultiCameraPreviewOptions` |
| `MultiCameraRenderOptions` | interface | `MultiCameraRenderOptions` |
| `OrbitCamera` | class | `typeof OrbitCamera` |
| `OrbitCameraOptions` | interface | `OrbitCameraOptions` |
| `OrbitState` | interface | `OrbitState` |
| `OrthographicProjection` | interface | `OrthographicProjection` |
| `OutputColorSpace` | type | `OutputColorSpace` |
| `Paint` | type | `Paint` |
| `parseColor` | function | `(input: string): Rgba` |
| `PerspectiveProjection` | interface | `PerspectiveProjection` |
| `preflightText` | function | `(composition: Composition, options?: TextPreflightOptions...` |
| `PreparedText` | interface | `PreparedText` |
| `prepareText` | function | `(options: TextLayoutOptions): PreparedText` |
| `ProcessCacheRegistry` | class | `typeof ProcessCacheRegistry` |
| `ProjectionKind` | type | `ProjectionKind` |
| `Quat` | type | `Quat` |
| `quaternionFromAxisAngle` | function | `(axis: Vec3, degrees: number): Quat` |
| `quaternionFromEuler` | function | `(pitchDegrees: number, yawDegrees: number, rollDegrees: n...` |
| `quaternionToEuler` | function | `(orientation: Quat): { readonly pitch: number; readonly y...` |
| `RadialGradient` | interface | `RadialGradient` |
| `registerBundledFonts` | function | `(): readonly BundledFontRecord[]` |
| `registerFont` | function | `(face: FontFace): void` |
| `releaseSessionCaches` | function | `(sessionId: string): void` |
| `renderMultiCameraFrame` | function | `(clip: MultiCameraClip, timeSeconds: number, options: Mul...` |
| `renderMultiCameraPreview` | function | `(clip: MultiCameraClip, timeSeconds: number, options: Mul...` |
| `renderMultiCameraView` | function | `(clip: MultiCameraClip, view: CameraViewState, options: M...` |
| `RenderSession` | interface | `RenderSession` |
| `resetBoundsMissCounts` | function | `(): void` |
| `resetLiveSessionCount` | function | `(): void` |
| `resolveColorManagementConfig` | function | `(config?: ColorManagementConfig): ResolvedColorManagement` |
<!-- GENERATED:END -->
