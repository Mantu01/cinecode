---
id: reference-api-core-2
title: cinecode/core (2/7)
description: API exports shard 2 for cinecode/core.
kind: reference
contract:
  type: api
  target: ./core
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/core.md
---

# `cinecode/core` (Part 2/7)

Shard 2 of 7 for `cinecode/core`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `clipAt` | function | `(clip: VisualClip, conversion: FrameConversion): { start:...` |
| `clipName` | function | `(clip: Clip): string` |
| `clipSize` | function | `(clip: VisualClip): Size \| undefined` |
| `ClipSpan` | interface | `ClipSpan` |
| `CloudMediaEntry` | type | `{ url: string; name?: string; sha256?: string; }` |
| `collectEntries` | function | `(manifest: MainManifest, kind: ManifestKind): readonly Ma...` |
| `colorAt` | function | `(from: string, to: string, t: number): string` |
| `ColorSpec` | type | `ColorSpec` |
| `ColorValue` | type | `ColorValue` |
| `component` | function | `(refOrDef: string \| ComponentDef<Record<string, unknown>>...` |
| `ComponentClip` | interface | `ComponentClip` |
| `ComponentDef` | interface | `ComponentDef<P>` |
| `ComponentDefOptions` | interface | `ComponentDefOptions` |
| `ComponentRegistry` | class | `typeof ComponentRegistry` |
| `composition` | function | `(props: CompositionProps): Composition` |
| `Composition` | interface | `Composition` |
| `CompositionAudio` | interface | `CompositionAudio` |
| `compositionConversion` | function | `(composition: Composition): FrameConversion` |
| `CompositionDiffEntry` | interface | `CompositionDiffEntry` |
| `compositionDuration` | function | `(composition: Composition, conversion: FrameConversion): ...` |
| `CompositionProps` | interface | `CompositionProps` |
| `CompositionSemanticDiff` | interface | `CompositionSemanticDiff` |
| `compositionTotalFrames` | function | `(composition: Composition): number` |
| `CompositionValidation` | interface | `CompositionValidation` |
| `compositionValidationError` | function | `(result: CompositionValidation, file?: string): CinecodeE...` |
| `CompositionValidationOptions` | interface | `CompositionValidationOptions` |
| `computeClipSpan` | function | `(clip: Clip, conversion: FrameConversion): ClipSpan` |
| `configureSeedManager` | function | `(rootSeed: number): SeedManager` |
| `ConicGradientPaint` | interface | `ConicGradientPaint` |
| `containerCompatibilityWarning` | function | `(format: string \| undefined, codec: VideoCodec): string \|...` |
| `contoursToPathSegments` | function | `(contours: readonly BezierContour[]): PathSegment[]` |
| `createComponentRegistry` | function | `(initialDefs?: readonly ComponentDef<Record<string, unkno...` |
| `createCompositionConversion` | function | `(composition: Composition): FrameConversion` |
| `createConversion` | function | `(fps: Fps): FrameConversion` |
| `createEngineKeyframe` | function | `(atFrames: number, value: AnimatableValue, easing?: Easin...` |
| `createMotionRegistry` | function | `(initial?: readonly MotionSource[]): MotionRegistry` |
| `createSampleConversion` | function | `(sampleRate: number): SampleConversion` |
| `createSeedManager` | function | `(rootSeed?: number): SeedManager` |
| `createTempoMap` | function | `(regions: readonly TempoRegion[], defaultFps: number): Te...` |
| `createVfrConversion` | function | `(regions: readonly TempoRegion[], defaultFps: number): Fr...` |
| `CropProps` | interface | `CropProps` |
| `cubicBezier` | function | `(x1: number, y1: number, x2: number, y2: number): Progress` |
| `cubicBezierProgress` | function | `(x1: number, y1: number, x2: number, y2: number): Progress` |
| `CubicBezierSegment` | interface | `CubicBezierSegment` |
| `curveProgress` | function | `(descriptor: EasingDescriptor, fps: number): Progress` |
| `customEasing` | function | `(fn: (t: number) => number): Progress` |
| `cycle` | function | `(time: number, duration: number): number` |
| `dataVizClip` | function | `(props: Omit<DataVizClip, "type">): DataVizClip` |
| `DataVizClip` | interface | `DataVizClip` |
| `DEFAULT_CAMERA_TRANSITION_SECONDS` | const | `0.5` |
| `DEFAULT_ROOT_SEED` | const | `42` |
| `DEFAULT_SPRING` | const | `SpringParameters` |
| `defaultCameraIdFor` | function | `(clip: Pick<MultiCameraClip, "cameras" \| "defaultCameraId...` |
| `defineAudio` | function | `(def: AudioDefInput): AudioDef` |
| `defineCharacter` | function | `<P = Record<string, unknown>>(def: Omit<CharacterDef<P>, ...` |
| `defineComponent` | function | `<P = Record<string, unknown>>(name: string, build: (props...` |
| `defineConfig` | function | `(config: InferredCinecodeConfig): InferredCinecodeConfig` |
<!-- GENERATED:END -->
