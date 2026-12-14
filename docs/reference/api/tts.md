---
id: reference-api-tts
title: cinecode/tts
description: API exports for cinecode/tts.
kind: reference
contract:
  type: api
  target: ./tts
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/tts`

Import from `cinecode/tts` (40 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `alignBoundariesWithAudioEnvelope` | function | `(boundaries: readonly WordBoundary[], buffer: AudioBuffer...` |
| `analyzeAudioEnvelope` | function | `(buffer: AudioBuffer, options?: AudioEnvelopeOptions): re...` |
| `AudioEnvelopeOptions` | interface | `AudioEnvelopeOptions` |
| `AudioEnvelopeWindow` | interface | `AudioEnvelopeWindow` |
| `buildEdgeSsml` | function | `(parsed: ParsedSsml): string` |
| `buildPhonemeBoundaries` | function | `(text: string, startSeconds: number, durationSeconds: num...` |
| `buildWordBoundaries` | function | `(text: string, startSeconds: number, durationSeconds: num...` |
| `clearTtsCache` | function | `(): void` |
| `createSystemTtsEngine` | function | `(platform?: NodeJS.Platform, engineOptions?: { readonly c...` |
| `createTtsEngine` | function | `(name?: TtsEngineName): TtsEngine` |
| `CustomVoiceProfile` | interface | `CustomVoiceProfile` |
| `decodeVoiceOutput` | function | `(path: string, options: TtsOptions): Promise<AudioBuffer>` |
| `dominantVisemeForWord` | function | `(word: string): VisemeCode` |
| `enforceMinimumVisemeDwell` | function | `(cues: readonly PhonemeVisemeCue[], fps?: number, minFram...` |
| `getVoiceRegistry` | function | `(): VoiceRegistry` |
| `isSsml` | function | `(input: string): boolean` |
| `LipSyncBuildOptions` | interface | `LipSyncBuildOptions` |
| `LipSyncSample` | interface | `LipSyncSample` |
| `normalizeVisemeCode` | function | `(viseme: string): VisemeCode` |
| `ParsedSsml` | interface | `ParsedSsml` |
| `parsePitch` | function | `(value: string \| undefined): number` |
| `parseRate` | function | `(value: string \| undefined): number` |
| `parseSsml` | function | `(input: string): ParsedSsml` |
| `parseTimeToMs` | function | `(value: string \| undefined, fallbackMs?: number): number` |
| `parseVolumeDb` | function | `(value: string \| undefined): number` |
| `PhonemeToken` | interface | `PhonemeToken` |
| `phonemeToViseme` | function | `(phoneme: string): VisemeCode` |
| `PhonemeVisemeCue` | interface | `PhonemeVisemeCue` |
| `resetVoiceRegistry` | function | `(): void` |
| `sampleLipSyncCurve` | function | `(source: readonly WordBoundary[] \| { readonly boundaries?...` |
| `segmentToEdgeSsmlMarkup` | function | `(segment: SsmlSegment): string` |
| `SsmlEmphasisLevel` | type | `SsmlEmphasisLevel` |
| `SsmlInterpretAs` | type | `SsmlInterpretAs` |
| `SsmlPhoneme` | interface | `SsmlPhoneme` |
| `SsmlSegment` | interface | `SsmlSegment` |
| `SsmlSpeechOptions` | interface | `SsmlSpeechOptions` |
| `SsmlSpeechResult` | interface | `SsmlSpeechResult` |
| `ssmlToPlainText` | function | `(input: string): string` |
| `synthesizeSsml` | function | `(input: string \| ParsedSsml, engine: TtsEngine, options?:...` |
| `synthesizeTts` | function | `(clip: TtsClip, synthesizeOptions?: { readonly cacheDir?:...` |
| `SystemSpeechStep` | interface | `SystemSpeechStep` |
| `tokenizeGraphemes` | function | `(word: string): readonly PhonemeToken[]` |
| `toSystemSpeechSteps` | function | `(parsed: ParsedSsml): readonly SystemSpeechStep[]` |
| `TtsEngine` | interface | `TtsEngine` |
| `TtsEngineName` | type | `string` |
| `TtsOptions` | interface | `TtsOptions` |
| `TtsVoice` | interface | `TtsVoice` |
| `VISEME_CODES` | const | `readonly VisemeCode[]` |
| `VisemeCode` | type | `VisemeCode` |
| `visemeForWord` | function | `(word: string): VisemeCode` |
| `visemeIndex` | function | `(viseme: string): number` |
| `visemeOpenAmount` | function | `(viseme: string): number` |
| `VoiceDescriptor` | interface | `VoiceDescriptor` |
| `VoiceFilter` | interface | `VoiceFilter` |
| `VoiceProvider` | interface | `VoiceProvider` |
| `VoiceProviderName` | type | `string` |
| `VoiceRegistry` | class | `typeof VoiceRegistry` |
| `VoiceSynthesisOptions` | interface | `VoiceSynthesisOptions` |
| `WordBoundary` | interface | `WordBoundary` |
<!-- GENERATED:END -->
