---
id: reference-api-audio-5
title: cinecode/audio (5/6)
description: API exports shard 5 for cinecode/audio.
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

# `cinecode/audio` (Part 5/6)

Shard 5 of 6 for `cinecode/audio`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `MUX_AUDIO_CODECS` | const | `Readonly<Record<"flac" \| "aac" \| "ac3" \| "eac3" \| "opus" ...` |
| `MuxAudioFormat` | interface | `MuxAudioFormat` |
| `MuxAudioPlan` | interface | `MuxAudioPlan` |
| `muxAudioVideo` | function | `(options: MuxerOptions): Promise<MuxResult>` |
| `muxAudioVideoWithFfmpeg` | function | `(videoPath: string, audioBuffer: AudioBuffer, outputPath:...` |
| `MuxContainer` | type | `MuxContainer` |
| `MuxerOptions` | interface | `MuxerOptions` |
| `MuxResult` | interface | `MuxResult` |
| `NoiseGateOptions` | interface | `NoiseGateOptions` |
| `normalizeBands` | function | `(bands: ArrayLike<number>): number[]` |
| `normalizeLoudness` | function | `(buffer: AudioBuffer, options?: LoudnessNormalizationOpti...` |
| `normalizeLoudnessToPreset` | function | `(buffer: AudioBuffer, preset: LoudnessPresetName, options...` |
| `NormalizeOptions` | interface | `NormalizeOptions` |
| `normalizePeak` | function | `(buffer: AudioBuffer, options?: NormalizeOptions): AudioB...` |
| `normalizeRms` | function | `(buffer: AudioBuffer, options?: NormalizeOptions): AudioB...` |
| `NoteEvent` | interface | `NoteEvent` |
| `noteToFrequency` | function | `(note: string): number` |
| `onePoleCoefficient` | function | `(cutoffHz: number, sampleRate: number): number` |
| `onsetEnergyEnvelope` | function | `(buffer: AudioBuffer, hopSize?: number): Float32Array` |
| `OnsetEvent` | interface | `OnsetEvent` |
| `OnsetOptions` | interface | `OnsetOptions` |
| `OscillatorOptions` | interface | `OscillatorOptions` |
| `ParametricEq` | class | `typeof ParametricEq` |
| `parseFrequency` | function | `(value: number \| string): number` |
| `PcmBitDepth` | type | `PcmBitDepth` |
| `PeakMeasurement` | interface | `PeakMeasurement` |
| `perceptualAttenuation` | function | `(distance: number, maxDistance?: number, rolloffFactor?: ...` |
| `planMuxAudio` | function | `(options: MuxAudioFormat): MuxAudioPlan` |
| `prepareAudioTracks` | function | `(clips: readonly (AudioClip \| SoundClip \| TtsClip)[], opt...` |
| `processReverb` | function | `(buffer: AudioBuffer, params: Readonly<Record<string, unk...` |
| `ReactiveAnalysisFrame` | interface | `ReactiveAnalysisFrame` |
| `removeSilence` | function | `(buffer: AudioBuffer, options?: SilenceRemovalOptions): {...` |
| `renderBeatInfo` | function | `(clips: readonly (AudioClip \| SoundClip)[], composition: ...` |
| `renderSound` | function | `(definition: SoundDefinition, context: SoundRenderContext...` |
| `renderSynthVoice` | function | `(voice: SynthVoice, context: SoundRenderContext, note: No...` |
| `requiredGainForTarget` | function | `(measuredLufs: number, targetLufs: number): number` |
| `resolveAudioReactiveProperties` | function | `(bindings: Readonly<Record<string, AudioReactiveBinding>>...` |
| `resolveAudioTrack` | function | `(ref: string, timeline: Timeline): AudioTrack \| undefined` |
| `resolveContainer` | function | `(options: MuxAudioFormat): MuxContainer` |
| `resolveLoudnessPreset` | function | `(preset: LoudnessPresetName \| LoudnessPreset \| undefined,...` |
| `resolveStemSource` | function | `(audioPath: string, stem: StemName, options?: StemOptions...` |
| `reverbEffect` | function | `(buffer: AudioBuffer, params?: ReverbParams): AudioBuffer` |
| `ReverbParams` | interface | `ReverbParams` |
| `reverbProcessor` | const | `AudioProcessorExtension` |
| `ReverbSynthesisOptions` | interface | `ReverbSynthesisOptions` |
| `reverseAudio` | function | `(buffer: AudioBuffer): AudioBuffer` |
| `RmsMeasurement` | interface | `RmsMeasurement` |
| `roleIndex` | function | `(layout: ChannelLayout, role: ChannelRole): number` |
| `roomDecaySeconds` | function | `(roomType: RoomType): number` |
| `RoomType` | type | `RoomType` |
| `rotateFirstOrder` | function | `(foa: FirstOrderAmbisonics, yawDegrees: number, pitchDegr...` |
| `sampleAnalysisFrame` | function | `(analysis: AudioReactiveAnalysis, timeSeconds: number): R...` |
| `scaleBuffer` | function | `(buffer: AudioBuffer, gain: number): AudioBuffer` |
| `separateStems` | function | `(audioPath: string, options?: StemOptions): Promise<StemR...` |
| `setVisualizerMediaCache` | function | `(cache: MediaCache): void` |
| `sidechainCompress` | function | `(input: Float32Array, sidechainEnvelope: Float32Array, pa...` |
<!-- GENERATED:END -->
