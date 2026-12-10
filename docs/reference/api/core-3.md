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
| `findTimelineOvershoots` | function | `(timeline: Timeline, conversion: FrameConversion, duratio...` |
| `FitMode` | type | `FitMode` |
| `FontEntry` | type | `{ family: string; src: string; weight?: string \| number; ...` |
| `formatDiffMarkdown` | function | `(diff: CompositionSemanticDiff): string` |
| `formatSeconds` | function | `(duration: number): string` |
| `formatTimecode` | function | `(frameCount: number, conversion: FrameConversion): string` |
| `Fps` | type | `Fps` |
| `FrameConversion` | interface | `FrameConversion` |
| `frames` | function | `(count: number): FramesMarker` |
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
| `GroupClip` | interface | `GroupClip` |
| `GroupOptions` | interface | `GroupOptions` |
| `halfUp` | function | `(value: number): number` |
| `HardwareAcceleration` | type | `"auto" \| "off" \| "nvenc" \| "amf" \| "qsv" \| "videotoolbox"...` |
| `HardwareProberFn` | type | `HardwareProberFn` |
| `hashSeedComponent` | function | `(component: SeedComponent): number` |
| `image` | function | `(src: string, options?: ImageOptions): ImageClip` |
| `ImageBuildContext` | interface | `ImageBuildContext` |
| `ImageClip` | interface | `ImageClip` |
| `ImageConfig` | type | `{ defaultFormat: "png" \| "jpg" \| "webp" \| "avif"; quality...` |
| `ImageDef` | interface | `ImageDef<C>` |
| `ImageDefOptions` | interface | `ImageDefOptions<C>` |
<!-- GENERATED:END -->
