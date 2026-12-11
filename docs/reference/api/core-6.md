---
id: reference-api-core-6
title: cinecode/core (6/7)
description: API exports shard 6 for cinecode/core.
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

# `cinecode/core` (Part 6/7)

Shard 6 of 7 for `cinecode/core`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `resolveVideoEncoding` | function | `(options?: ResolveEncodingOptions): VideoEncoding` |
| `Rgba` | interface | `Rgba` |
| `RgbaLike` | interface | `RgbaLike` |
| `rgbToOklab` | function | `(rgba: Rgba): Lab` |
| `RoundingPolicy` | type | `RoundingPolicy` |
| `SampleConversion` | interface | `SampleConversion` |
| `sampleHexString` | function | `(hex: string): { r: number; g: number; b: number; }` |
| `samplesToSeconds` | function | `(sampleCount: number, samples: SampleConversion): number` |
| `sanitizeClipTiming` | function | `(clip: Clip, conversion: FrameConversion): { readonly cli...` |
| `SanitizedTimeline` | interface | `SanitizedTimeline` |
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
| `SequenceOptions` | interface | `SequenceOptions` |
| `serializeClip` | function | `(clip: VisualClip): string` |
| `serializeComposition` | function | `(composition: Composition, pretty?: boolean): string` |
| `serializeStable` | function | `(value: unknown): string` |
| `Severity` | type | `Severity` |
| `Shadow` | interface | `Shadow` |
| `shape` | function | `(shapeType: ShapeType, options?: ShapeOptions): ShapeClip` |
| `ShapeClip` | interface | `ShapeClip` |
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
| `SplitScreenConfig` | interface | `SplitScreenConfig` |
| `springInterpolationProgress` | function | `(parameters?: Partial<SpringParameters>): Progress` |
| `SpringParameters` | interface | `SpringParameters` |
| `springProgress` | function | `(stiffness: number \| undefined, damping: number \| undefin...` |
| `springSamples` | function | `(stiffness: number \| undefined, damping: number \| undefin...` |
| `SpringSegment` | interface | `SpringSegment` |
| `springSettleDuration` | function | `(parameters?: Partial<SpringParameters>): number` |
| `srgbToLinear` | function | `(channel: number): number` |
| `StepsPosition` | type | `StepsPosition` |
| `stepsProgress` | function | `(count: number, position: StepsPosition): Progress` |
| `stickerClip` | function | `(emoji: string, size: number, overrides?: Partial<Sticker...` |
| `StickerClip` | interface | `StickerClip` |
| `Stroke` | interface | `Stroke` |
| `subtitleClip` | function | `(src: string, props?: Omit<SubtitleClip, "type" \| "src">)...` |
| `SubtitleClip` | interface | `SubtitleClip` |
| `subtitleTrack` | function | `(name: string, clips: readonly SubtitleClip[], options?: ...` |
| `SubtitleTrack` | interface | `SubtitleTrack` |
| `SubtitleTrackKind` | type | `"subtitle"` |
| `svgClip` | function | `(props?: Partial<SvgClip> & { src?: string; content?: str...` |
<!-- GENERATED:END -->
