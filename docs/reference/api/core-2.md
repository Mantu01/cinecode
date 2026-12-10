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
| `createCompositionConversion` | function | `(composition: Composition): FrameConversion` |
| `createConversion` | function | `(fps: Fps): FrameConversion` |
| `createEngineKeyframe` | function | `(atFrames: number, value: AnimatableValue, easing?: Easin...` |
| `createSampleConversion` | function | `(sampleRate: number): SampleConversion` |
| `createSeedManager` | function | `(rootSeed?: number): SeedManager` |
| `createTempoMap` | function | `(regions: readonly TempoRegion[], defaultFps: number): Te...` |
| `createVfrConversion` | function | `(regions: readonly TempoRegion[], defaultFps: number): Fr...` |
| `CropProps` | interface | `CropProps` |
| `cubicBezier` | function | `(x1: number, y1: number, x2: number, y2: number): Progress` |
| `cubicBezierProgress` | function | `(x1: number, y1: number, x2: number, y2: number): Progress` |
| `curveProgress` | function | `(descriptor: EasingDescriptor, fps: number): Progress` |
| `customEasing` | function | `(fn: (t: number) => number): Progress` |
| `dataVizClip` | function | `(props: Omit<DataVizClip, "type">): DataVizClip` |
| `DataVizClip` | interface | `DataVizClip` |
| `DEFAULT_CAMERA_TRANSITION_SECONDS` | const | `0.5` |
| `DEFAULT_ROOT_SEED` | const | `42` |
| `DEFAULT_SPRING` | const | `SpringParameters` |
| `defaultCameraIdFor` | function | `(clip: Pick<MultiCameraClip, "cameras" \| "defaultCameraId...` |
| `defineAudio` | function | `(def: AudioDefInput): AudioDef` |
| `defineComponent` | function | `<P = Record<string, unknown>>(name: string, build: (props...` |
| `defineConfig` | function | `(config: InferredCinecodeConfig): InferredCinecodeConfig` |
| `defineImage` | function | `<C = ImageBuildContext>(buildOrDef: ((context: C) => Clip...` |
| `defineMain` | function | `<T extends MainManifest>(manifest: T): Readonly<T>` |
| `defineScene` | function | `<P = Record<string, unknown>>(nameOrDef: string \| SceneDe...` |
| `defineSound` | function | `<P = Record<string, unknown>>(name: string, generate: (co...` |
| `defineTimeline` | function | `<T extends Timeline \| TimelineDefInput \| ((props?: Record...` |
| `deriveSeed` | function | `(rootSeed: number, parts: readonly SeedComponent[]): number` |
| `deserializeComposition` | function | `(json: string): Composition` |
| `detectHardwareAcceleration` | function | `(options?: { readonly cacheDir?: string; readonly codec?:...` |
| `DevConfig` | type | `{ port: number; hmr: boolean; host?: string; open?: boole...` |
| `DiffChangeType` | type | `DiffChangeType` |
| `diffCompositions` | function | `(from: Composition, to: Composition): readonly Compositio...` |
| `diffCompositionSemantics` | function | `(compA: Composition, compB: Composition, nameA?: string, ...` |
| `diffSemanticTree` | function | `(compA: Composition, compB: Composition, nameA?: string, ...` |
| `DitherMode` | type | `DitherMode` |
| `durationToFrames` | function | `(durationSeconds: number, conversion: FrameConversion): n...` |
| `EaseFamily` | type | `EaseFamily` |
| `easeInBack` | const | `(t: number): number` |
| `easeInBounce` | const | `(t: number): number` |
<!-- GENERATED:END -->
