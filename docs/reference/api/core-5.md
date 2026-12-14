---
id: reference-api-core-5
title: cinecode/core (5/7)
description: API exports shard 5 for cinecode/core.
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

# `cinecode/core` (Part 5/7)

Shard 5 of 7 for `cinecode/core`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `KeyframeProp` | type | `KeyframeProp` |
| `Keyframes` | interface | `Keyframes` |
| `KeyframeTarget` | type | `KeyframeTarget` |
| `KeyframeTrack` | type | `KeyframeTrack<T>` |
| `KeyframeTrackEntry` | type | `KeyframeTrackEntry<T>` |
| `KeyframeTuple` | type | `KeyframeTuple` |
| `Lab` | type | `Lab` |
| `LegacyQuality` | type | `LegacyQuality` |
| `LinearGradientPaint` | interface | `LinearGradientPaint` |
| `linearProgress` | function | `(t: number): number` |
| `linearToSrgb` | function | `(channel: number): number` |
| `lissajous` | function | `(ax: number, ay: number, fx: number, fy: number, time: nu...` |
| `listComponentDefs` | function | `(registry?: ComponentRegistry): readonly string[]` |
| `loopScope` | function | `<T>(fn: (localTime: number) => T, options: TimeScopeOptio...` |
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
| `MorphKeyframe` | interface | `MorphKeyframe` |
| `MorphShapeInput` | type | `MorphShapeInput` |
| `MotionBlurSetting` | type | `"auto" \| "off" \| { shutter?: number; samples?: number \| "...` |
| `MotionDef` | interface | `MotionDef` |
| `MotionEntry` | interface | `MotionEntry` |
| `MotionPresetName` | type | `MotionPresetName` |
| `MotionRegistry` | class | `typeof MotionRegistry` |
| `MotionSource` | type | `MotionSource` |
| `multiCamera` | function | `(src: string, cameras: Record<string, Camera>, options?: ...` |
| `multiCameraClip` | function | `(props: Omit<MultiCameraClip, "type">): MultiCameraClip` |
| `MultiCameraClip` | interface | `MultiCameraClip` |
| `MultiCameraEvaluationOptions` | interface | `MultiCameraEvaluationOptions` |
| `MultiCameraFrameState` | interface | `MultiCameraFrameState` |
| `namedEasingDescriptor` | function | `(name: string): EasingDescriptor \| null` |
| `nestedScope` | function | `(innerTime: number, inner: TimeScopeOptions): number` |
| `noise1d` | function | `(seed: number, t: number): number` |
| `noise2d` | function | `(seed: number, x: number, y: number): number` |
| `noiseClip` | function | `(params: NoiseClip["params"], overrides?: Partial<NoiseCl...` |
| `NoiseClip` | interface | `NoiseClip` |
| `noiseDrift` | function | `(seed: number, from: number, to: number, hz: number, time...` |
| `noiseWander` | function | `(seed: number, radius: number, hz: number, time: number):...` |
| `normalizeCameraSwitches` | function | `(switches: readonly CameraSwitchEvent[]): CameraSwitchEve...` |
| `normalizeInterpolation` | function | `(input: KeyframeInterpolationInput \| undefined): Keyframe...` |
| `normalizePathInputToContours` | function | `(input: MorphShapeInput): BezierContour[]` |
| `normalizeQuality` | function | `(setting: QualitySetting \| undefined): QualityPreset` |
| `normalizeSource` | function | `(source: string): string` |
| `normalizeTempoRegions` | function | `(regions: readonly TempoRegion[], defaultFps: number): Te...` |
| `oklabToRgb` | function | `(lab: Lab, alpha: number): Rgba` |
| `oscillate` | function | `(from: number, to: number, hz: number, time: number, phas...` |
| `OutputDescriptor` | interface | `OutputDescriptor` |
| `Paint` | type | `Paint` |
| `parseColor` | function | `(input: string): Rgba` |
| `parseCompositionDurationSeconds` | function | `(duration: number \| string \| undefined, fps: number): num...` |
| `ParsedTimecode` | interface | `ParsedTimecode` |
| `parseSvgPathToContours` | function | `(d: string): BezierContour[]` |
| `parseTimecode` | function | `(value: string): ParsedTimecode` |
<!-- GENERATED:END -->
