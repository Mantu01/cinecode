---
id: reference-api-audio-6
title: cinecode/audio (6/6)
description: API exports shard 6 for cinecode/audio.
kind: reference
contract:
  type: api
  target: ./audio
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/audio.md
---

# `cinecode/audio` (Part 6/6)

Shard 6 of 6 for `cinecode/audio`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `SidechainCompressParams` | interface | `SidechainCompressParams` |
| `SidechainConfig` | interface | `SidechainConfig` |
| `SidechainEnvelopeOptions` | interface | `SidechainEnvelopeOptions` |
| `sidechainGainCurve` | function | `(envelope: Float32Array, params?: SidechainCompressParams...` |
| `SilenceDetectionOptions` | interface | `SilenceDetectionOptions` |
| `SilencePolicy` | interface | `SilencePolicy` |
| `SilenceRegion` | interface | `SilenceRegion` |
| `SilenceRemovalOptions` | interface | `SilenceRemovalOptions` |
| `smoothBands` | function | `(current: ArrayLike<number>, previous: ArrayLike<number> ...` |
| `SoundDefinition` | interface | `SoundDefinition` |
| `SoundNotePattern` | interface | `SoundNotePattern` |
| `SoundParameter` | interface | `SoundParameter` |
| `SoundRenderContext` | interface | `SoundRenderContext` |
| `sourceDistance` | function | `(position: SpatialPosition): number` |
| `spatialAttenuation` | function | `(position: SpatialPosition): AttenuationResult` |
| `spatialPanBuffer` | function | `(buffer: AudioBuffer, position: SpatialPosition, channelC...` |
| `SpatialPosition` | interface | `SpatialPosition` |
| `SPEECH_BAND` | const | `DuckingBand` |
| `SphericalPosition` | interface | `SphericalPosition` |
| `sphericalToUnitVector` | function | `(position: SphericalPosition): readonly [number, number, ...` |
| `STEM_NAMES` | const | `readonly ["vocals", "drums", "bass", "other"]` |
| `StemAvailability` | interface | `StemAvailability` |
| `stemCacheDirectory` | function | `(cacheDir: string \| undefined, sourceHash: string): string` |
| `StemName` | type | `"vocals" \| "drums" \| "bass" \| "other"` |
| `StemOptions` | interface | `StemOptions` |
| `StemResult` | interface | `StemResult` |
| `StereoGains` | interface | `StereoGains` |
| `stereoToMono` | function | `(buffer: AudioBuffer): AudioBuffer` |
| `StereoToSurroundOptions` | interface | `StereoToSurroundOptions` |
| `SurroundDownmixOptions` | interface | `SurroundDownmixOptions` |
| `surroundGainsForAzimuth` | function | `(layout: ChannelLayout, azimuthDegrees: number, lfeSend?:...` |
| `SurroundPosition` | interface | `SurroundPosition` |
| `synthesizeReverbIr` | function | `(roomType: RoomType, options?: ReverbSynthesisOptions): F...` |
| `SynthVoice` | interface | `SynthVoice` |
| `tapTempo` | function | `(timestamps: readonly number[]): number` |
| `TempoOptions` | interface | `TempoOptions` |
| `TempoResult` | interface | `TempoResult` |
| `toDb` | function | `(linear: number): number` |
| `trackKey` | function | `(track: AudioTrackState): string` |
| `TRUE_PEAK_OVERSAMPLING` | const | `4` |
| `TruePeakLimiterOptions` | interface | `TruePeakLimiterOptions` |
| `TruePeakLimiterResult` | interface | `TruePeakLimiterResult` |
| `UnisonOptions` | interface | `UnisonOptions` |
| `upmixBuffer` | function | `(buffer: AudioBuffer, target: Exclude<ChannelLayoutName, ...` |
| `validateAudioEncoding` | function | `(format: AudioEncodeFormat, container: AudioContainer, op...` |
| `VisualizerBar` | interface | `VisualizerBar` |
| `VisualizerFrequencyScale` | type | `VisualizerFrequencyScale` |
| `VisualizerLayout` | interface | `VisualizerLayout` |
| `VisualizerLayoutOptions` | interface | `VisualizerLayoutOptions` |
| `VisualizerPoint` | interface | `VisualizerPoint` |
| `VisualizerRadialPoint` | interface | `VisualizerRadialPoint` |
| `VisualizerType` | type | `"radial" \| "bars" \| "waveform" \| "circular"` |
<!-- GENERATED:END -->
