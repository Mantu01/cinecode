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
| `isFrames` | function | `(value: TimeInput): value is FramesMarker` |
| `isSubtitleTrack` | function | `(track: AnyTrack): track is SubtitleTrack` |
| `Keyframe` | interface | `Keyframe<T>` |
| `KeyframeInterpolation` | type | `KeyframeInterpolation` |
| `KeyframeInterpolationInput` | type | `KeyframeInterpolationInput` |
| `KeyframeInterpolationName` | type | `KeyframeInterpolationName` |
| `KeyframeMap` | type | `Readonly<Record<string, readonly (readonly [time: number,...` |
| `keyframeProgress` | function | `(interpolation: KeyframeInterpolationInput \| undefined, e...` |
| `KeyframeProp` | type | `KeyframeProp` |
| `Keyframes` | interface | `Keyframes` |
| `KeyframeTarget` | type | `KeyframeTarget` |
| `KeyframeTuple` | type | `KeyframeTuple` |
| `Lab` | type | `Lab` |
| `LegacyQuality` | type | `LegacyQuality` |
| `LinearGradientPaint` | interface | `LinearGradientPaint` |
| `linearProgress` | function | `(t: number): number` |
| `linearToSrgb` | function | `(channel: number): number` |
| `MainManifest` | interface | `MainManifest` |
| `ManifestEntryBase` | interface | `ManifestEntryBase` |
| `ManifestKind` | type | `ManifestKind` |
| `MaskProps` | interface | `MaskProps` |
| `MaskShape` | type | `MaskShape` |
| `MatteProps` | interface | `MatteProps` |
| `media` | function | `(name: string): string` |
| `MediaProps` | interface | `MediaProps` |
| `meshWarpClip` | function | `(src: string, params: { cols: number; rows: number; }, ov...` |
| `MeshWarpClip` | interface | `MeshWarpClip` |
| `minimumDurationFrames` | function | `(_conversion: FrameConversion): number` |
| `mixColors` | function | `(from: string, to: string, t: number): string` |
| `model3d` | function | `(src: string, options?: Model3dOptions): Model3dClip` |
| `Model3dClip` | interface | `Model3dClip` |
| `Model3dLighting` | interface | `Model3dLighting` |
| `Model3dOptions` | interface | `Model3dOptions` |
| `MotionBlurSetting` | type | `"auto" \| "off" \| { shutter?: number; samples?: number \| "...` |
| `MotionEntry` | interface | `MotionEntry` |
| `multiCamera` | function | `(src: string, cameras: Record<string, Camera>, options?: ...` |
| `multiCameraClip` | function | `(props: Omit<MultiCameraClip, "type">): MultiCameraClip` |
| `MultiCameraClip` | interface | `MultiCameraClip` |
| `MultiCameraEvaluationOptions` | interface | `MultiCameraEvaluationOptions` |
| `MultiCameraFrameState` | interface | `MultiCameraFrameState` |
| `namedEasingDescriptor` | function | `(name: string): EasingDescriptor \| null` |
| `noise1d` | function | `(seed: number, t: number): number` |
| `noise2d` | function | `(seed: number, x: number, y: number): number` |
| `noiseClip` | function | `(params: NoiseClip["params"], overrides?: Partial<NoiseCl...` |
| `NoiseClip` | interface | `NoiseClip` |
<!-- GENERATED:END -->
