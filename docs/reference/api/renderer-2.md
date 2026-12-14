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
| `FontRun` | interface | `FontRun` |
| `forwardVector` | function | `(orientation: Quat): Vec3` |
| `fovToFocalLength` | function | `(fovDegrees: number, sensorHeightMm?: number): number` |
| `FrameSurfaceState` | interface | `FrameSurfaceState` |
| `getBoundsMissCounts` | function | `(): Readonly<Record<string, number>>` |
| `getBundledFontPath` | function | `(family: string): string \| undefined` |
| `getDefaultFontFallbackResolver` | function | `(): FontFallbackResolver` |
| `getFallbackSession` | function | `(): RenderSession` |
| `getFontKey` | function | `(style: TextStyle): string` |
| `getIncrementalBounds` | function | `(clip: VisualClip, context: BoundsContext): BoundsResult` |
| `getLiveSessionCount` | function | `(): number` |
| `getProcessCacheRegistry` | function | `(totalBudget?: number): ProcessCacheRegistry` |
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
| `hold` | function | `(time: number, duration: number): number` |
| `Hsla` | interface | `Hsla` |
| `humanoidSkeleton` | function | `(scale?: number): Skeleton` |
| `IccProfileInfo` | interface | `IccProfileInfo` |
| `inspectIccProfile` | function | `(input: Buffer \| string): IccProfileInfo` |
| `interpolateGradient` | function | `(from: Gradient, to: Gradient, t: number): Gradient` |
| `intersectBounds` | function | `(a: Bounds, b: Bounds): Bounds \| null` |
| `invertMatrix2d` | function | `(m: Matrix2D): Matrix2D` |
| `isBundledFontFamily` | function | `(family: string): boolean` |
| `isLinearSpace` | function | `(space: WorkingColorSpace \| ColorSpace): boolean` |
| `JointPositions` | type | `Readonly<Record<string, Point>>` |
| `layoutTextLetters` | function | `(word: string, style: TextMeasureStyle): TextLetterLayout` |
| `lighten` | function | `(color: string \| Rgba, amount: number): Rgba` |
| `LinearGradient` | interface | `LinearGradient` |
| `LineMetrics` | interface | `LineMetrics` |
| `lissajous` | function | `(ax: number, ay: number, fx: number, fy: number, time: nu...` |
| `listColorSpaces` | function | `(): readonly ColorSpace[]` |
| `lookAtQuaternion` | function | `(position: Vec3, target: Vec3, up?: Vec3): Quat` |
| `loopScope` | function | `<T>(fn: (localTime: number) => T, options: TimeScopeOptio...` |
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
| `nestedScope` | function | `(innerTime: number, inner: TimeScopeOptions): number` |
| `noiseDrift` | function | `(seed: number, from: number, to: number, hz: number, time...` |
| `noiseWander` | function | `(seed: number, radius: number, hz: number, time: number):...` |
| `OrbitCamera` | class | `typeof OrbitCamera` |
| `OrbitCameraOptions` | interface | `OrbitCameraOptions` |
| `OrbitState` | interface | `OrbitState` |
| `OrthographicProjection` | interface | `OrthographicProjection` |
| `oscillate` | function | `(from: number, to: number, hz: number, time: number, phas...` |
<!-- GENERATED:END -->
