---
id: reference-api-effects-2
title: cinecode/effects (2/5)
description: API exports shard 2 for cinecode/effects.
kind: reference
contract:
  type: api
  target: ./effects
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/effects.md
---

# `cinecode/effects` (Part 2/5)

Shard 2 of 5 for `cinecode/effects`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `drawLetterScatter` | function | `(ctx: SKRSContext2D, layout: readonly LetterLayout[], tim...` |
| `drawMobileFrame` | function | `(ctx: SKRSContext2D, options?: MobileFrameOptions): Mobil...` |
| `drawScaledContent` | function | `(ctx: SKRSContext2D, content: Canvas, target: Rect, mode?...` |
| `drawTerminal` | function | `(ctx: SKRSContext2D, options?: TerminalOptions): void` |
| `drawTypewriter` | function | `(ctx: SKRSContext2D, text: string, timeSeconds: number, o...` |
| `drawWindowShadow` | function | `(ctx: SKRSContext2D, x: number, y: number, width: number,...` |
| `drawWordReveal` | function | `(ctx: SKRSContext2D, text: string, timeSeconds: number, o...` |
| `EffectAllocationCounts` | interface | `EffectAllocationCounts` |
| `EffectCost` | type | `EffectCost` |
| `EffectDefinition` | interface | `EffectDefinition` |
| `EffectInput` | interface | `EffectInput` |
| `EffectProcessor` | interface | `EffectProcessor` |
| `EffectsEngineMode` | type | `EffectsEngineMode` |
| `evaluateCalligraphy` | function | `(layout: readonly LetterLayout[], timeSeconds: number, pa...` |
| `evaluateKenBurns` | function | `(params: KenBurnsParams, progress: number): KenBurnsState...` |
| `evaluateKinetic` | function | `(tokens: readonly KineticWordToken[], timeSeconds: number...` |
| `evaluateLetterScatter` | function | `(layout: readonly LetterLayout[], timeSeconds: number, pa...` |
| `evaluateTypewriter` | function | `(text: string, timeSeconds: number, params?: TypewriterPa...` |
| `evaluateWordReveal` | function | `(words: readonly string[], timeSeconds: number, params?: ...` |
| `FabricTextureParams` | interface | `FabricTextureParams` |
| `fbm` | function | `(seed: number, x: number, y: number, octaves?: number, pe...` |
| `FilmAgingLevel` | type | `FilmAgingLevel` |
| `filmBorder` | function | `(input: EffectInput, params: FilmBorderParams): void` |
| `filmBorderEffect` | const | `EffectProcessor` |
| `FilmBorderParams` | interface | `FilmBorderParams` |
| `filmGrain` | function | `(input: EffectInput, params: FilmGrainParams): void` |
| `filmGrainEffect` | const | `EffectProcessor` |
| `FilmGrainParams` | interface | `FilmGrainParams` |
| `FilmGrainType` | type | `FilmGrainType` |
| `filmScratch` | function | `(input: EffectInput, params?: FilmScratchParams): void` |
| `filmScratchEffect` | const | `EffectProcessor` |
| `FilmScratchParams` | interface | `FilmScratchParams` |
| `FlareParams` | interface | `FlareParams` |
| `float16ToFloat` | function | `(bits: number): number` |
| `floatToFloat16` | function | `(value: number): number` |
| `fractional` | function | `(value: number): number` |
| `gaussianBlur` | function | `(input: EffectInput, radius: number): void` |
| `gaussianBlurEffect` | const | `EffectProcessor` |
| `generateConcreteTexture` | function | `(width: number, height: number, params?: ConcreteTextureP...` |
| `generateFabricTexture` | function | `(width: number, height: number, params?: FabricTexturePar...` |
| `generateFilmScratch` | function | `(width: number, height: number, params?: FilmScratchParam...` |
| `generateLightLeak` | function | `(width: number, height: number, params?: LightLeakParams,...` |
| `generateMarbleTexture` | function | `(width: number, height: number, params?: MarbleTexturePar...` |
| `generateMetalTexture` | function | `(width: number, height: number, params?: MetalTexturePara...` |
| `generateTexture` | function | `(type: ProceduralTextureType \| string, width: number, hei...` |
| `generateWaterTexture` | function | `(width: number, height: number, params?: WaterTexturePara...` |
| `generateWoodTexture` | function | `(width: number, height: number, params?: WoodTextureParam...` |
| `getData` | function | `(input: EffectInput): Uint8ClampedArray` |
| `getEffectAllocationCounts` | function | `(): EffectAllocationCounts` |
| `getEffectsEngine` | function | `(): EffectsEngineMode` |
| `getImageData` | function | `(input: EffectInput): ImageData` |
| `getPooledByteBuffer` | function | `(length: number, slot?: string): Uint8ClampedArray` |
| `getPooledFloat32Buffer` | function | `(length: number, slot?: string): Float32Array` |
| `getPooledInt32Buffer` | function | `(length: number, slot?: string): Int32Array` |
| `getPreloadedLut` | function | `(filePath: string): CubeLut \| undefined` |
<!-- GENERATED:END -->
