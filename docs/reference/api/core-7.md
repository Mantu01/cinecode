---
id: reference-api-core-7
title: cinecode/core (7/7)
description: API exports shard 7 for cinecode/core.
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

# `cinecode/core` (Part 7/7)

Shard 7 of 7 for `cinecode/core`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `RoundingPolicy` | type | `RoundingPolicy` |
| `SampleConversion` | interface | `SampleConversion` |
| `sampleHexString` | function | `(hex: string): { r: number; g: number; b: number; }` |
| `samplesToSeconds` | function | `(sampleCount: number, samples: SampleConversion): number` |
| `sanitizeClipTiming` | function | `(clip: Clip, conversion: FrameConversion): { readonly cli...` |
| `SanitizedTimeline` | interface | `SanitizedTimeline` |
| `saw` | function | `(from: number, to: number, hz: number, time: number, phas...` |
| `scanSourceForNonDeterminism` | function | `(source: string, file: string): ValidationIssue[]` |
| `scene` | function | `(ref: string, props?: Record<string, unknown>, options?: ...` |
| `SceneClip` | interface | `SceneClip` |
| `SceneDef` | interface | `SceneDef<P>` |
| `SceneDefOptions` | interface | `SceneDefOptions<P>` |
| `SceneEntry` | interface | `SceneEntry` |
| `seconds` | function | `(value: number): number` |
| `secondsToFrame` | function | `(seconds: number, conversion: FrameConversion, policy?: R...` |
| `secondsToFrames` | function | `(secondsValue: number, conversion: FrameConversion): number` |
| `secondsToSamples` | function | `(secondsValue: number, conversion: SampleConversion): number` |
| `SeedComponent` | type | `SeedComponent` |
| `SeededRandom` | type | `SeededRandom` |
| `SeedManager` | class | `typeof SeedManager` |
| `SemanticDiffEntry` | interface | `SemanticDiffEntry` |
| `sequence` | function | `(clips: readonly VisualClip[], options?: SequenceOptions)...` |
| `SequenceClip` | type | `CelClip` |
| `SequenceItem` | type | `SequenceItem` |
| `SequenceOptions` | interface | `SequenceOptions` |
| `serializeClip` | function | `(clip: VisualClip): string` |
| `serializeComposition` | function | `(composition: Composition, pretty?: boolean): string` |
| `serializeStable` | function | `(value: unknown): string` |
| `Severity` | type | `Severity` |
| `Shadow` | interface | `Shadow` |
| `shape` | function | `(shapeType: ShapeType, options?: ShapeOptions): ShapeClip` |
| `ShapeClip` | interface | `ShapeClip` |
| `ShapeMorphKeyframe` | interface | `ShapeMorphKeyframe` |
| `ShapeOptions` | interface | `ShapeOptions` |
| `ShapeType` | type | `ShapeType` |
| `Size` | interface | `Size` |
| `SkyboxConfig` | interface | `SkyboxConfig` |
| `solid` | function | `(color: ColorValue, options?: SolidOptions): SolidClip` |
| `SolidClip` | interface | `SolidClip` |
| `SolidOptions` | interface | `SolidOptions` |
| `SolidPaint` | interface | `SolidPaint` |
| `sortKeyframes` | function | `(keyframes: readonly EngineKeyframe[]): readonly EngineKe...` |
| `sound` | function | `(ref: string, options?: SoundOptions): SoundClip` |
| `SoundClip` | interface | `SoundClip` |
| `SoundContext` | interface | `SoundContext` |
| `SoundDef` | interface | `SoundDef<P>` |
| `SoundOptions` | interface | `SoundOptions` |
| `SourcePosition` | interface | `SourcePosition` |
| `SpatialAudioPosition` | interface | `SpatialAudioPosition` |
| `spin` | function | `(revolutionsPerSecond: number, time: number, startAngle?:...` |
| `SplitScreenConfig` | interface | `SplitScreenConfig` |
| `springInterpolationProgress` | function | `(parameters?: Partial<SpringParameters>): Progress` |
| `SpringParameters` | interface | `SpringParameters` |
| `springProgress` | function | `(stiffness: number \| undefined, damping: number \| undefin...` |
| `springSamples` | function | `(stiffness: number \| undefined, damping: number \| undefin...` |
| `SpringSegment` | interface | `SpringSegment` |
| `springSettleDuration` | function | `(parameters?: Partial<SpringParameters>): number` |
| `springTo` | function | `(from: number, to: number, time: number, stiffness?: numb...` |
| `srgbToLinear` | function | `(channel: number): number` |
| `StepsPosition` | type | `StepsPosition` |
| `stepsProgress` | function | `(count: number, position: StepsPosition): Progress` |
| `stickerClip` | function | `(emoji: string, size: number, overrides?: Partial<Sticker...` |
| `StickerClip` | interface | `StickerClip` |
| `Stroke` | interface | `Stroke` |
| `subdividePathPair` | function | `(fromInput: MorphShapeInput, toInput: MorphShapeInput): {...` |
| `subtitleClip` | function | `(src: string, props?: Omit<SubtitleClip, "type" \| "src">)...` |
<!-- GENERATED:END -->
