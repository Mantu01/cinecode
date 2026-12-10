---
id: reference-api-audio-3
title: cinecode/audio (3/6)
description: API exports shard 3 for cinecode/audio.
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

# `cinecode/audio` (Part 3/6)

Shard 3 of 6 for `cinecode/audio`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `createNotchFilter` | function | `(cutoff: number, resonance: number, sampleRate: number): ...` |
| `createOscillator` | function | `(options: OscillatorOptions, rng: SeededRandom): (samples...` |
| `createPanEffect` | function | `(pan: number): (buffer: AudioBuffer) => AudioBuffer` |
| `createReverbEffect` | function | `(roomSize: number, damping: number, wetDryMix: number, sa...` |
| `createSaturationEffect` | function | `(drive: number): (buffer: AudioBuffer) => AudioBuffer` |
| `createSilentBuffer` | function | `(sampleRate: number, duration: number, channels?: number)...` |
| `createSynthVoice` | function | `(context: SoundRenderContext, oscillators: OscillatorOpti...` |
| `crossfadeBuffers` | function | `(outgoing: AudioBuffer, incoming: AudioBuffer, options?: ...` |
| `CrossfadeCurve` | type | `CrossfadeCurve` |
| `crossfadeCurveTable` | function | `(curve: CrossfadeCurve, steps: number): readonly Crossfad...` |
| `crossfadeGains` | function | `(curve: CrossfadeCurve, progress: number): CrossfadeGains` |
| `CrossfadeGains` | interface | `CrossfadeGains` |
| `CrossfadeOptions` | interface | `CrossfadeOptions` |
| `dbToGain` | function | `(db: number): number` |
| `decodeAudioFile` | function | `(filePath: string, options: AudioDecodeOptions): Promise<...` |
| `DecodedAudio` | interface | `DecodedAudio` |
| `decodeFirstOrderToStereo` | function | `(foa: FirstOrderAmbisonics, options?: { readonly headYawD...` |
| `decodeVideoAudioTrack` | function | `(filePath: string, options: AudioDecodeOptions): Promise<...` |
| `DeEsserMode` | type | `DeEsserMode` |
| `DeEsserOptions` | interface | `DeEsserOptions` |
| `DEFAULT_BITRATE_KBPS` | const | `Readonly<Record<"flac" \| "aac" \| "ac3" \| "eac3" \| "opus" ...` |
| `defaultChannelWeights` | function | `(channels: number): readonly number[]` |
| `demucsModelCacheDir` | function | `(): string` |
| `demucsSetupGuidance` | function | `(): string` |
| `designBinauralImpulseResponse` | function | `(position: SphericalPosition, options?: BinauralOptions):...` |
| `detectOnsets` | function | `(buffer: AudioBuffer, options?: OnsetOptions): OnsetEvent[]` |
| `detectSilence` | function | `(buffer: AudioBuffer, options?: SilenceDetectionOptions):...` |
| `detectStemSeparator` | function | `(options?: StemOptions): Promise<StemAvailability>` |
| `directConvolve` | function | `(input: Float32Array, ir: Float32Array): Float32Array` |
| `downmixToStereo` | function | `(buffer: AudioBuffer, options?: SurroundDownmixOptions): ...` |
| `drawBeatMarkers` | function | `(ctx: SKRSContext2D, beatInfo: BeatInfo, width: number, h...` |
| `DuckingBand` | interface | `DuckingBand` |
| `duckingGainCurve` | function | `(controllerEnvelope: Float32Array, sampleRate: number, op...` |
| `encodeAudioFile` | function | `(audioBuffer: AudioBuffer, outputPath: string, options: A...` |
| `encodeToFirstOrder` | function | `(buffer: AudioBuffer, position: SphericalPosition, option...` |
| `encodeWavBuffer` | function | `(audioBuffer: AudioBuffer, bitDepth?: PcmBitDepth, option...` |
| `EnvelopeOptions` | interface | `EnvelopeOptions` |
| `EnvelopeStage` | type | `EnvelopeStage` |
| `EnvelopeState` | interface | `EnvelopeState` |
| `envelopeToDb` | function | `(value: number): number` |
| `EQ_PRESETS` | const | `Readonly<Record<string, readonly EqBand[]>>` |
| `EqAutomationKeyframe` | interface | `EqAutomationKeyframe` |
| `EqBand` | interface | `EqBand` |
| `eqBandCoefficients` | function | `(band: EqBand, sampleRate: number): EqCoefficients` |
| `EqCoefficients` | interface | `EqCoefficients` |
| `EqFilterType` | type | `EqFilterType` |
| `eqPresetBands` | function | `(name: keyof typeof EQ_PRESETS): readonly EqBand[]` |
| `EqState` | interface | `EqState` |
| `estimateTempo` | function | `(onsets: readonly OnsetEvent[], _sampleRate: number, opti...` |
| `evaluateAudioBinding` | function | `(binding: AudioReactiveBinding, analysis: AudioReactiveAn...` |
| `ExcludedTrack` | interface | `ExcludedTrack` |
| `extractBands` | function | `(magnitudes: Float32Array, bandCount: number, sampleRate:...` |
| `extractBandsLogarithmic` | function | `(magnitudes: Float32Array, bandCount: number, sampleRate:...` |
| `extractVisualizerSample` | function | `(buffer: AudioBuffer, startSample: number, windowSize: nu...` |
<!-- GENERATED:END -->
