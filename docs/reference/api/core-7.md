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
| `SvgClip` | interface | `SvgClip` |
| `syncDriftFrames` | function | `(totalFrames: number, conversion: FrameConversion, sample...` |
| `tempoDuration` | function | `(regions: readonly TempoRegion[], fallbackDuration: numbe...` |
| `TempoMap` | interface | `TempoMap` |
| `TempoRegion` | interface | `TempoRegion` |
| `text` | function | `(content: string, fontSize: number, options?: TextOptions...` |
| `text3dClip` | function | `(props: Omit<Text3dClip, "type">): Text3dClip` |
| `Text3dClip` | interface | `Text3dClip` |
| `TextClip` | interface | `TextClip` |
| `TextOptions` | interface | `TextOptions` |
| `TIMECODE_PATTERN` | const | `RegExp` |
| `timecodeToFrames` | function | `(value: string, conversion: FrameConversion): number` |
| `TimeInput` | type | `TimeInput` |
| `timeInputToFrames` | function | `(value: number \| string \| FramesMarker, conversion: Frame...` |
| `timeline` | function | `(...inputs: Array<readonly AnyTrack[] \| AnyTrack \| Timeli...` |
| `Timeline` | interface | `Timeline` |
| `TimelineBoundaryOptions` | interface | `TimelineBoundaryOptions` |
| `TimelineClip` | type | `TimelineClip` |
| `TimelineClipSource` | interface | `TimelineClipSource` |
| `TimelineDefInput` | interface | `TimelineDefInput` |
| `TimelineEntry` | interface | `TimelineEntry` |
| `TimelineOptions` | interface | `TimelineOptions` |
| `TimelineValidationContext` | interface | `TimelineValidationContext` |
| `TimeRange` | interface | `TimeRange` |
| `timeToFrames` | function | `(regions: readonly TempoRegion[], timeSeconds: number, fa...` |
| `toHexString` | function | `(rgba: Rgba): string` |
| `track` | function | `(name: string, clips: readonly VisualClip[], options?: { ...` |
| `trackKind` | function | `(value: "visual" \| "audio"): TrackKind` |
| `TrackKind` | type | `TrackKind` |
| `trackKindOf` | function | `(track: AnyTrack): TrackKind` |
| `TrackProps` | interface | `TrackProps` |
| `Transform` | interface | `Transform` |
| `TransitionRef` | interface | `TransitionRef` |
| `ttsClip` | function | `(text: string, props?: Omit<TtsClip, "type" \| "text">): T...` |
| `TtsClip` | interface | `TtsClip` |
| `validateComposition` | function | `(composition: Composition, options?: CompositionValidatio...` |
| `validateKeyframes` | function | `(property: string, keyframes: readonly EngineKeyframe[], ...` |
| `validateSerializableProps` | function | `(props: Record<string, unknown>, owner: string): PropIssue[]` |
| `validateTimeline` | function | `(timeline: Timeline, context: TimelineValidationContext, ...` |
| `ValidationIssue` | interface | `ValidationIssue` |
| `VectorLike` | interface | `VectorLike` |
| `video` | function | `(src: string, options?: VideoOptions): VideoClip` |
| `VIDEO_QUALITY_PROFILES` | const | `Readonly<Record<QualityPreset, ProfileDefaults>>` |
| `VideoClip` | interface | `VideoClip` |
| `VideoCodec` | type | `"prores" \| "h264" \| "h265" \| "av1" \| "vp9" \| "ffv1" \| "ut...` |
| `VideoConfig` | type | `{ width: number; height: number; fps: number; background:...` |
| `VideoEditOptions` | interface | `VideoEditOptions` |
| `VideoEncoding` | interface | `VideoEncoding` |
| `VideoOptions` | interface | `VideoOptions` |
| `VisualClip` | type | `VisualClip` |
| `VisualProps` | interface | `VisualProps` |
| `VisualTrack` | interface | `VisualTrack` |
<!-- GENERATED:END -->
