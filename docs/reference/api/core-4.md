---
id: reference-api-core-4
title: cinecode/core (4/7)
description: API exports shard 4 for cinecode/core.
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

# `cinecode/core` (Part 4/7)

Shard 4 of 7 for `cinecode/core`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `FramesMarker` | interface | `FramesMarker` |
| `framesMarkerToFrames` | function | `(value: FramesMarker, _conversion: FrameConversion): number` |
| `framesPerSample` | function | `(fps: Fps, samples: SampleConversion): Rational` |
| `framesPerSecond` | function | `(fps: Fps): number` |
| `framesToSamples` | function | `(frameCount: number, conversion: FrameConversion, samples...` |
| `framesToSeconds` | const | `(frame: number, conversion: FrameConversion): number` |
| `framesToTime` | function | `(regions: readonly TempoRegion[], frameNumber: number, fa...` |
| `frameToSeconds` | function | `(frame: number, conversion: FrameConversion): number` |
| `FrameWindow` | interface | `FrameWindow` |
| `gcd` | function | `(a: number, b: number): number` |
| `getDefaultSeedManager` | function | `(): SeedManager` |
| `getTempoAt` | function | `(regions: readonly TempoRegion[], timeSeconds: number, fa...` |
| `gradientMeshClip` | function | `(props: { gridCols: number; gridRows: number; anchors: Gr...` |
| `GradientMeshClip` | interface | `GradientMeshClip` |
| `GradientStop` | interface | `GradientStop` |
| `group` | function | `(children: readonly Clip[], options?: GroupOptions): Grou...` |
| `GroupBoneSpec` | interface | `GroupBoneSpec` |
| `GroupClip` | interface | `GroupClip` |
| `GroupOptions` | interface | `GroupOptions` |
| `halfUp` | function | `(value: number): number` |
| `HardwareAcceleration` | type | `"auto" \| "off" \| "nvenc" \| "amf" \| "qsv" \| "videotoolbox"...` |
| `HardwareProberFn` | type | `HardwareProberFn` |
| `hashSeedComponent` | function | `(component: SeedComponent): number` |
| `hold` | function | `(time: number, duration: number): number` |
| `image` | function | `(src: string, options?: ImageOptions): ImageClip` |
| `ImageBuildContext` | interface | `ImageBuildContext` |
| `ImageClip` | interface | `ImageClip` |
| `ImageConfig` | type | `{ defaultFormat: "png" \| "jpg" \| "webp" \| "avif"; quality...` |
| `ImageDef` | interface | `ImageDef<C>` |
| `ImageDefOptions` | interface | `ImageDefOptions<C>` |
| `ImageEncoding` | interface | `ImageEncoding` |
| `ImageEntry` | interface | `ImageEntry` |
| `ImageFormat` | type | `"png" \| "jpg" \| "webp" \| "avif"` |
| `ImageOptions` | interface | `ImageOptions` |
| `ImagePaint` | interface | `ImagePaint` |
| `interpolateArray` | function | `(from: readonly number[], to: readonly number[], t: numbe...` |
| `interpolateCameraPoses` | function | `(from: CameraPose, to: CameraPose, progress: number): Cam...` |
| `interpolateColor` | function | `(from: string, to: string, t: number): string` |
| `interpolateKeyframeValue` | function | `(from: unknown, to: unknown, t: number): unknown` |
| `interpolateKeyframeValueAs` | function | `<T>(from: T, to: T, t: number): T` |
| `interpolateNumber` | function | `(from: number, to: number, t: number): number` |
| `interpolateProperty` | function | `(keyframes: readonly EngineKeyframe[], clipFrame: number,...` |
| `interpolateRgba` | function | `(from: RgbaLike, to: RgbaLike, t: number): RgbaLike` |
| `interpolateValues` | function | `(from: AnimatableValue, to: AnimatableValue, t: number): ...` |
| `interpolateVector` | function | `(from: VectorLike, to: VectorLike, t: number): VectorLike` |
| `InterpolationContext` | interface | `InterpolationContext` |
| `interpolationProgress` | function | `(input: KeyframeInterpolationInput, _fps: number): Progress` |
| `isAudioClip` | function | `(clip: Clip): clip is AudioClip \| SoundClip \| TtsClip` |
| `isAudioTrack` | function | `(track: AnyTrack): track is AudioTrack` |
| `isFolderTrack` | function | `(track: AnyTrack): track is FolderTrack` |
| `isFrames` | function | `(value: TimeInput): value is FramesMarker` |
| `isSubtitleTrack` | function | `(track: AnyTrack): track is SubtitleTrack` |
| `isVisualTrack` | function | `(track: AnyTrack): track is VisualTrack` |
| `Keyframe` | interface | `Keyframe<T>` |
| `KeyframeInterpolation` | type | `KeyframeInterpolation` |
| `KeyframeInterpolationInput` | type | `KeyframeInterpolationInput` |
| `KeyframeInterpolationName` | type | `KeyframeInterpolationName` |
| `KeyframeMap` | type | `Readonly<Record<string, KeyframeTrack<unknown>>>` |
| `keyframeProgress` | function | `(interpolation: KeyframeInterpolationInput \| undefined, e...` |
<!-- GENERATED:END -->
