---
id: reference-api-core-1
title: cinecode/core (1/7)
description: API exports shard 1 for cinecode/core.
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

# `cinecode/core` (Part 1/7)

Shard 1 of 7 for `cinecode/core`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `activeCameraAt` | function | `(clip: Pick<MultiCameraClip, "cameras" \| "switches" \| "de...` |
| `adjustment` | function | `(options?: VisualProps & { readonly width?: number; reado...` |
| `AdjustmentClip` | interface | `AdjustmentClip` |
| `allClips` | function | `(timeline: Timeline): readonly TimelineClip[]` |
| `AlphaRenderFormat` | type | `AlphaRenderFormat` |
| `Anchor` | type | `Anchor` |
| `AnimatablePropertyMap` | type | `Readonly<Record<string, readonly EngineKeyframe[]>>` |
| `AnimatableValue` | type | `AnimatableValue` |
| `AnyTrack` | type | `AnyTrack` |
| `applyBoundaryBehavior` | function | `(timeline: Timeline, options: TimelineBoundaryOptions): S...` |
| `AspectRatio` | type | `"16:9" \| "9:16" \| "1:1" \| "4:3" \| "21:9"` |
| `attachTempo` | function | `(conversion: FrameConversion, tempo: TempoMap): FrameConv...` |
| `audio` | function | `(src: string, options?: AudioOptions): AudioClip` |
| `AudioBuildContext` | interface | `AudioBuildContext` |
| `AudioBus` | interface | `AudioBus` |
| `AudioBusEffect` | interface | `AudioBusEffect` |
| `AudioChannels` | type | `2 \| 1 \| 6` |
| `AudioClip` | interface | `AudioClip` |
| `AudioConfig` | type | `{ sampleRate?: 22050 \| 44100 \| 48000 \| 96000; channels?: ...` |
| `AudioDef` | interface | `AudioDef` |
| `AudioDefInput` | type | `AudioDefInput` |
| `AudioEntry` | interface | `AudioEntry` |
| `AudioLikeProps` | interface | `AudioLikeProps` |
| `AudioOptions` | interface | `AudioOptions` |
| `AudioPlacement` | interface | `AudioPlacement` |
| `AudioStemName` | type | `AudioStemName` |
| `audioTrack` | function | `(name: string, clips: readonly (AudioClip \| SoundClip)[],...` |
| `AudioTrack` | interface | `AudioTrack` |
| `audioVisualizerClip` | function | `(props: Omit<AudioVisualizerClip, "type">): AudioVisualiz...` |
| `AudioVisualizerClip` | interface | `AudioVisualizerClip` |
| `AUTHORING_CODES` | const | `{ readonly overlappingClips: "CC3001"; readonly invalidDu...` |
| `AuthoringCode` | type | `AuthoringCode` |
| `authoringIssue` | function | `(code: AuthoringCode, message: string, extra?: Partial<Om...` |
| `AV1_QUALITY_PROFILES` | const | `Readonly<Record<QualityPreset, { readonly crf: number; re...` |
| `beat` | function | `(time: number, bpm: number): { readonly index: number; re...` |
| `BezierContour` | interface | `BezierContour` |
| `BlendMode` | type | `BlendMode` |
| `bounce` | function | `(from: number, to: number, time: number, duration: number...` |
| `BoundaryBehavior` | type | `BoundaryBehavior` |
| `buildPropertyMap` | function | `(entries: readonly (readonly [property: string, keyframes...` |
| `camera2d` | function | `(props?: Omit<Camera2DClip, "type">): Camera2DClip` |
| `Camera2DClip` | interface | `Camera2DClip` |
| `CameraDofParams` | interface | `CameraDofParams` |
| `CameraShakeParams` | interface | `CameraShakeParams` |
| `CameraSwitchEvent` | interface | `CameraSwitchEvent` |
| `CameraTransitionType` | type | `CameraTransitionType` |
| `cameraViewFromPose` | function | `(pose: CameraPose, projectionMatrix: Float32Array, camera...` |
| `CameraViewState` | interface | `CameraViewState` |
| `canvasClip` | function | `(props: Omit<CanvasClip, "type">): CanvasClip` |
| `CanvasClip` | interface | `CanvasClip` |
| `CanvasDrawContext` | interface | `CanvasDrawContext` |
| `celClip` | function | `(props: Omit<CelClip, "type">): CelClip` |
| `CelClip` | interface | `CelClip` |
| `CelCue` | interface | `CelCue` |
| `CelPlayMode` | type | `CelPlayMode` |
| `ChapterMarker` | interface | `ChapterMarker` |
| `CharacterDef` | interface | `CharacterDef<P>` |
| `CharacterEntry` | interface | `CharacterEntry` |
| `checkPropType` | function | `(props: Record<string, unknown>, key: string, expected: "...` |
| `chromaKeyClip` | function | `(src: string, props?: Omit<ChromaKeyClip, "type" \| "src">...` |
| `ChromaKeyClip` | interface | `ChromaKeyClip` |
| `CinecodeConfig` | type | `{ project: { entry: string; sourceDir: string; mediaDir: ...` |
| `CinecodeError` | class | `typeof CinecodeError` |
| `clampCrf` | function | `(value: number, codec: VideoCodec): number` |
| `ClampedClipNotice` | interface | `ClampedClipNotice` |
| `Clip` | type | `Clip` |
| `CLIP_TYPES` | const | `Set<string>` |
| `clipAnchorOffset` | function | `(clip: VisualClip, anchor: Anchor): Point` |
<!-- GENERATED:END -->
