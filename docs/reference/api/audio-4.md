---
id: reference-api-audio-4
title: cinecode/audio (4/6)
description: API exports shard 4 for cinecode/audio.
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

# `cinecode/audio` (Part 4/6)

Shard 4 of 6 for `cinecode/audio`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `Fades` | interface | `Fades` |
| `FadeShape` | type | `FadeShape` |
| `featureValue` | function | `(frame: ReactiveAnalysisFrame, binding: AudioReactiveBind...` |
| `ffmpegLayoutForChannelCount` | function | `(channels: number): string \| undefined` |
| `fft` | function | `(buffer: Float32Array): ComplexArray` |
| `FilterOptions` | interface | `FilterOptions` |
| `FilterState` | interface | `FilterState` |
| `FirstOrderAmbisonics` | interface | `FirstOrderAmbisonics` |
| `FrequencySelectiveDuckingOptions` | interface | `FrequencySelectiveDuckingOptions` |
| `fromDb` | function | `(db: number): number` |
| `gateGainCurve` | function | `(envelope: Float32Array, sampleRate: number, options?: No...` |
| `getAnalysisBuffer` | function | `(src: string): Promise<AudioBuffer \| undefined>` |
| `getAudioInfo` | function | `(filePath: string): Promise<{ duration: number; sampleRat...` |
| `getChannelLayout` | function | `(name: ChannelLayoutName): ChannelLayout` |
| `hashAudioFile` | function | `(audioPath: string): Promise<string>` |
| `insertSilence` | function | `(buffer: AudioBuffer, before: number, after: number): Aud...` |
| `interauralLevelDifference` | function | `(azimuthDegrees: number): number` |
| `interauralTimeDifference` | function | `(azimuthDegrees: number, options?: Pick<BinauralOptions, ...` |
| `KWeightingBiquad` | interface | `KWeightingBiquad` |
| `kWeightingCoefficients` | function | `(sampleRate: number): KWeightingCoefficients` |
| `KWeightingCoefficients` | interface | `KWeightingCoefficients` |
| `layoutBars` | function | `(bands: ArrayLike<number>, width: number, height: number,...` |
| `layoutNameForChannelCount` | function | `(channels: number): ChannelLayoutName \| null` |
| `layoutRadial` | function | `(bands: ArrayLike<number>, width: number, height: number,...` |
| `layoutWaveform` | function | `(samples: ArrayLike<number>, width: number, height: numbe...` |
| `LevelingPolicy` | interface | `LevelingPolicy` |
| `LFOOptions` | interface | `LFOOptions` |
| `LimiterOptions` | interface | `LimiterOptions` |
| `LimiterResult` | interface | `LimiterResult` |
| `LoadImpulseOptions` | interface | `LoadImpulseOptions` |
| `loadImpulseResponse` | function | `(path: string, options?: LoadImpulseOptions): Promise<Flo...` |
| `LOUDNESS_PRESETS` | const | `Readonly<Record<string, LoudnessPreset>>` |
| `LoudnessBlock` | interface | `LoudnessBlock` |
| `LoudnessMeasurement` | interface | `LoudnessMeasurement` |
| `LoudnessNormalizationOptions` | interface | `LoudnessNormalizationOptions` |
| `LoudnessNormalizationResult` | interface | `LoudnessNormalizationResult` |
| `LoudnessOptions` | interface | `LoudnessOptions` |
| `LoudnessPreset` | interface | `LoudnessPreset` |
| `LoudnessPresetName` | type | `string` |
| `magnitude` | function | `(result: ComplexArray): Float32Array` |
| `MAX_EQ_BANDS` | const | `8` |
| `measureIntegratedLoudness` | function | `(buffer: AudioBuffer, options?: LoudnessOptions): number` |
| `measureLoudness` | function | `(buffer: AudioBuffer, options?: LoudnessOptions): Loudnes...` |
| `measureMomentaryLoudness` | function | `(buffer: AudioBuffer, options?: LoudnessOptions): readonl...` |
| `measurePeaks` | function | `(buffer: AudioBuffer): PeakMeasurement` |
| `measureRms` | function | `(buffer: AudioBuffer): RmsMeasurement` |
| `measureShortTermLoudness` | function | `(buffer: AudioBuffer, options?: LoudnessOptions): readonl...` |
| `measureTruePeak` | function | `(buffer: AudioBuffer): { readonly peak: number; readonly ...` |
| `measureTruePeakDb` | function | `(buffer: AudioBuffer): number` |
| `MixAllocation` | interface | `MixAllocation` |
| `mixAudioTracks` | function | `(tracks: AudioTrackState[], options: MixerOptions): MixRe...` |
| `mixBuffers` | function | `(buffers: AudioBuffer[], masterVolume?: number): AudioBuffer` |
| `MixerOptions` | interface | `MixerOptions` |
| `MixReport` | interface | `MixReport` |
| `MixResult` | interface | `MixResult` |
| `mixTrackBlock` | function | `(track: AudioTrackState, block: Float32Array, blockStart:...` |
| `monoToStereo` | function | `(buffer: AudioBuffer): AudioBuffer` |
| `MUX_AUDIO_CODECS` | const | `Readonly<Record<"flac" \| "aac" \| "ac3" \| "eac3" \| "opus" ...` |
| `MuxAudioFormat` | interface | `MuxAudioFormat` |
<!-- GENERATED:END -->
