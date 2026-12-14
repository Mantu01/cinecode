---
id: reference-api-core-3
title: cinecode/core (3/7)
description: API exports shard 3 for cinecode/core.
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

# `cinecode/core` (Part 3/7)

Shard 3 of 7 for `cinecode/core`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `defineImage` | function | `<C = ImageBuildContext>(buildOrDef: ((context: C) => Clip...` |
| `defineMain` | function | `<T extends MainManifest>(manifest: T): Readonly<T>` |
| `defineMotion` | function | `(def: Omit<MotionDef, "kind">): MotionDef` |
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
| `easeInCubic` | const | `(t: number): number` |
| `easeInElastic` | const | `(t: number): number` |
| `easeInExpo` | const | `(t: number): number` |
| `easeInOutBack` | const | `(t: number): number` |
| `easeInOutBounce` | const | `(t: number): number` |
| `easeInOutCubic` | const | `(t: number): number` |
| `easeInOutElastic` | const | `(t: number): number` |
| `easeInOutExpo` | const | `(t: number): number` |
| `easeInOutQuad` | const | `(t: number): number` |
| `easeInOutQuart` | const | `(t: number): number` |
| `easeInOutSine` | const | `(t: number): number` |
| `easeInQuad` | const | `(t: number): number` |
| `easeInQuart` | const | `(t: number): number` |
| `easeInSine` | const | `(t: number): number` |
| `easeLinear` | const | `(t: number): number` |
| `EaseMode` | type | `EaseMode` |
| `easeOutBack` | const | `(t: number): number` |
| `easeOutBounce` | const | `(t: number): number` |
| `easeOutCubic` | const | `(t: number): number` |
| `easeOutElastic` | const | `(t: number): number` |
| `easeOutExpo` | const | `(t: number): number` |
| `easeOutQuad` | const | `(t: number): number` |
| `easeOutQuart` | const | `(t: number): number` |
| `easeOutSine` | const | `(t: number): number` |
| `easeProgress` | function | `(family: EaseFamily, mode: EaseMode): Progress` |
| `EasingDescriptor` | type | `EasingDescriptor` |
| `EffectRef` | interface | `EffectRef` |
| `EncoderBackend` | type | `EncoderBackend` |
| `EncoderPreset` | type | `"medium" \| "slow" \| "ultrafast" \| "superfast" \| "veryfast...` |
| `encodingCacheKey` | function | `(encoding: VideoEncoding): string` |
| `EngineKeyframe` | interface | `EngineKeyframe` |
| `evaluateMultiCamera` | function | `(clip: Pick<MultiCameraClip, "cameras" \| "switches" \| "de...` |
| `expandComponentClip` | function | `(clip: ComponentClip, depth?: number, options?: ExpandCom...` |
| `ExpandComponentOptions` | interface | `ExpandComponentOptions` |
| `ExpandedComponent` | interface | `ExpandedComponent` |
| `findTimelineOvershoots` | function | `(timeline: Timeline, conversion: FrameConversion, duratio...` |
| `FitMode` | type | `FitMode` |
| `FolderCompositingMode` | type | `FolderCompositingMode` |
| `folderTrack` | function | `(idOrName: string, options?: Omit<VisualTrackOptions, "ki...` |
| `FolderTrack` | interface | `FolderTrack` |
| `FontEntry` | type | `{ family: string; src: string; weight?: string \| number; ...` |
| `formatDiffMarkdown` | function | `(diff: CompositionSemanticDiff): string` |
| `formatSeconds` | function | `(duration: number): string` |
| `formatTimecode` | function | `(frameCount: number, conversion: FrameConversion): string` |
| `Fps` | type | `Fps` |
| `FrameConversion` | interface | `FrameConversion` |
| `frames` | function | `(count: number): FramesMarker` |
<!-- GENERATED:END -->
