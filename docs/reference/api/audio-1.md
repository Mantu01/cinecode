---
id: reference-api-audio-1
title: cinecode/audio (1/6)
description: API exports shard 1 for cinecode/audio.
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

# `cinecode/audio` (Part 1/6)

Shard 1 of 6 for `cinecode/audio`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `airAbsorption` | function | `(distance: number, maxDistance?: number): number` |
| `AmbisonicEncodeOptions` | interface | `AmbisonicEncodeOptions` |
| `analyzeAudioReactive` | function | `(buffer: AudioBuffer, options?: AnalyzerOptions): AudioRe...` |
| `AnalyzerOptions` | interface | `AnalyzerOptions` |
| `applyAutomatedEq` | function | `(buffer: AudioBuffer, keyframes: readonly EqAutomationKey...` |
| `applyAutomation` | function | `(buffer: AudioBuffer, policy?: AutomationPolicy): Automat...` |
| `applyClipProcessing` | function | `(buffer: AudioBuffer, trimStart: number, trimEnd: number,...` |
| `applyDeEsser` | function | `(buffer: AudioBuffer, options?: DeEsserOptions): AudioBuffer` |
| `applyDopplerShift` | function | `(source: AudioBuffer, radialVelocity: number, speedOfSoun...` |
| `applyDuckingCurve` | function | `(target: AudioBuffer, gainCurve: Float32Array, startSampl...` |
| `applyEq` | function | `(buffer: AudioBuffer, bandsOrPreset: readonly EqBand[] \| ...` |
| `applyFade` | function | `(buffer: AudioBuffer, fadeIn: number, fadeOut: number, sh...` |
| `applyFadeEnvelope` | function | `(buffer: AudioBuffer, direction: "in" \| "out", durationSe...` |
| `applyGain` | function | `(buffer: AudioBuffer, gainDb: number): AudioBuffer` |
| `applyKWeighting` | function | `(samples: Float32Array, sampleRate: number): Float32Array` |
| `applyLimiter` | function | `(buffer: AudioBuffer, options?: Partial<LimiterOptions>):...` |
| `applyLoudnessSetting` | function | `(buffer: AudioBuffer, setting: AudioLoudnessSetting \| und...` |
| `applyNoiseGate` | function | `(buffer: AudioBuffer, options?: NoiseGateOptions): AudioB...` |
| `applyPan` | function | `(buffer: AudioBuffer, pan: number): AudioBuffer` |
| `applySpatialPanning` | function | `(source: AudioBuffer, position: SpatialPosition): AudioBu...` |
| `applySpeed` | function | `(buffer: AudioBuffer, speed: number): AudioBuffer` |
| `applyTrim` | function | `(buffer: AudioBuffer, start: number, end: number): AudioB...` |
| `applyTruePeakLimiter` | function | `(buffer: AudioBuffer, options?: TruePeakLimiterOptions): ...` |
| `assertSidechainSources` | function | `(tracks: readonly AudioTrackState[]): void` |
| `AttenuationResult` | interface | `AttenuationResult` |
| `AUDIBLE_PEAK_THRESHOLD` | const | `0.001` |
| `AUDIO_BAND_NAMES` | const | `("bass" \| "subBass" \| "lowMid" \| "mid" \| "upperMid" \| "pr...` |
| `AUDIO_BANDS` | const | `{ readonly subBass: readonly [20, 60]; readonly bass: rea...` |
| `AudioBandName` | type | `"bass" \| "subBass" \| "lowMid" \| "mid" \| "upperMid" \| "pre...` |
| `audioBinding` | function | `(options: AudioReactiveBinding): AudioReactiveBinding` |
| `AudioBlockConsumer` | type | `AudioBlockConsumer` |
| `AudioBuffer` | interface | `AudioBuffer` |
| `AudioClipSource` | interface | `AudioClipSource` |
| `audioCodecFor` | function | `(format: AudioEncodeFormat, bitDepth?: PcmBitDepth): string` |
| `AudioCodecSpec` | interface | `AudioCodecSpec` |
| `AudioContainer` | type | `AudioContainer` |
| `AudioDecodeOptions` | interface | `AudioDecodeOptions` |
| `AudioDurationAdjustment` | type | `AudioDurationAdjustment` |
| `AudioEncodeFormat` | type | `AudioEncodeFormat` |
| `AudioEncodeOptions` | interface | `AudioEncodeOptions` |
| `AudioEncodeResult` | interface | `AudioEncodeResult` |
| `AudioEncodingSupport` | interface | `AudioEncodingSupport` |
| `AudioFeatureName` | type | `AudioFeatureName` |
| `AudioLoudnessSetting` | type | `AudioLoudnessSetting` |
| `AudioMuxCodec` | type | `"flac" \| "aac" \| "ac3" \| "eac3" \| "opus" \| "pcm_s24le"` |
| `AudioPrepareOptions` | interface | `AudioPrepareOptions` |
| `AudioReactiveAnalysis` | interface | `AudioReactiveAnalysis` |
| `AudioReactiveAnalyzer` | class | `typeof AudioReactiveAnalyzer` |
| `AudioReactiveBinding` | interface | `AudioReactiveBinding` |
| `AudioReactiveState` | interface | `AudioReactiveState` |
| `AudioStreamSource` | interface | `AudioStreamSource` |
| `AudioTrackState` | interface | `AudioTrackState` |
| `AutomationPolicy` | interface | `AutomationPolicy` |
| `AutomationReport` | interface | `AutomationReport` |
| `bandLimitSignal` | function | `(signal: Float32Array, sampleRate: number, band?: Ducking...` |
| `BeatEvent` | interface | `BeatEvent` |
| `BeatInfo` | interface | `BeatInfo` |
<!-- GENERATED:END -->
