---
id: reference-api-audio-2
title: cinecode/audio (2/6)
description: API exports shard 2 for cinecode/audio.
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

# `cinecode/audio` (Part 2/6)

Shard 2 of 6 for `cinecode/audio`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `BeatMarkerStyle` | interface | `BeatMarkerStyle` |
| `BeatTracker` | class | `typeof BeatTracker` |
| `bFormatChannels` | function | `(foa: FirstOrderAmbisonics): readonly Float32Array[]` |
| `BinauralImpulseResponse` | interface | `BinauralImpulseResponse` |
| `BinauralOptions` | interface | `BinauralOptions` |
| `binauralRender` | function | `(buffer: AudioBuffer, position: SphericalPosition, option...` |
| `BiquadCoefficients` | interface | `BiquadCoefficients` |
| `biquadMagnitude` | function | `(coefficients: EqCoefficients, frequency: number, sampleR...` |
| `CHANNEL_LAYOUTS` | const | `Readonly<Record<ChannelLayoutName, ChannelLayout>>` |
| `ChannelConversion` | interface | `ChannelConversion` |
| `channelCountForLayout` | function | `(name: ChannelLayoutName): number` |
| `ChannelLayout` | interface | `ChannelLayout` |
| `ChannelLayoutName` | type | `ChannelLayoutName` |
| `ChannelRole` | type | `ChannelRole` |
| `clearBeatCache` | function | `(): void` |
| `clearImpulseCache` | function | `(): void` |
| `ComplexArray` | interface | `ComplexArray` |
| `compressAudio` | function | `(buffer: AudioBuffer, options?: CompressorOptions): Compr...` |
| `CompressorOptions` | interface | `CompressorOptions` |
| `CompressorResult` | interface | `CompressorResult` |
| `computeBandEnvelope` | function | `(signal: Float32Array, sampleRate: number, band?: Ducking...` |
| `computeDistanceAttenuation` | function | `(distance: number, maxDistance?: number, rolloffFactor?: ...` |
| `computeFrequencySelectiveDucking` | function | `(controller: AudioBuffer, startSample: number, totalSampl...` |
| `computeGateEnvelope` | function | `(buffer: AudioBuffer, windowMs?: number): Float32Array` |
| `computeRmsEnvelope` | function | `(signal: Float32Array, sampleRate: number, options?: Side...` |
| `computeSidechainEnvelope` | function | `(signal: Float32Array, sampleRate: number, attackMs?: num...` |
| `computeSidechainGain` | function | `(envelopeValue: number, params?: SidechainCompressParams)...` |
| `computeStereoSpan` | function | `(position: SpatialPosition): StereoGains` |
| `computeTimelineEnvelope` | function | `(controller: AudioBuffer, startSample: number, totalSampl...` |
| `CONTAINER_EXTENSIONS` | const | `Readonly<Record<string, MuxContainer>>` |
| `convertChannelLayout` | function | `(buffer: AudioBuffer, target: ChannelLayoutName): AudioBu...` |
| `convolveOverlapAdd` | function | `(input: Float32Array, ir: Float32Array, blockSize?: numbe...` |
| `convolveStereo` | function | `(left: Float32Array, right: Float32Array, ir: Float32Arra...` |
| `createADSREnvelope` | function | `(attack: number, decay: number, sustain: number, release:...` |
| `createAudioBufferFromData` | function | `(data: Float32Array, sampleRate: number, channels: number...` |
| `createAudioStreamMixer` | function | `(tracks: readonly AudioTrackState[], options: MixerOption...` |
| `createBandPassFilter` | function | `(cutoff: number, resonance: number, sampleRate: number): ...` |
| `createBlockLimiter` | function | `(sampleRate: number, channels: number, totalFrames: numbe...` |
| `createDelayEffect` | function | `(delayTime: number, feedback: number, wetDryMix: number, ...` |
| `createEnvelope` | function | `(options: EnvelopeOptions): { process: (samples: number, ...` |
| `createExponentialEnvelope` | function | `(attack: number, decay: number, sustain: number, release:...` |
| `createFadeEffect` | function | `(fadeIn: number, fadeOut: number, sampleRate: number): (b...` |
| `createFilter` | function | `(options: FilterOptions, sampleRate: number): { process: ...` |
| `createGainEffect` | function | `(gainDb: number): (buffer: AudioBuffer) => AudioBuffer` |
| `createHighPassFilter` | function | `(cutoff: number, resonance: number, sampleRate: number): ...` |
| `createLFO` | function | `(options: LFOOptions, sampleRate: number, _rng: SeededRan...` |
| `createLimiter` | function | `(options?: Partial<LimiterOptions>): { process: (buffer: ...` |
| `createLowPassFilter` | function | `(cutoff: number, resonance: number, sampleRate: number): ...` |
| `createMixer` | function | `(options: MixerOptions): { addTrack: (track: AudioTrackSt...` |
| `createMonoBuffer` | function | `(sampleRate: number, duration: number): AudioBuffer` |
<!-- GENERATED:END -->
