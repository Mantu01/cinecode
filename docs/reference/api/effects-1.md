---
id: reference-api-effects-1
title: cinecode/effects (1/5)
description: API exports shard 1 for cinecode/effects.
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

# `cinecode/effects` (Part 1/5)

Shard 1 of 5 for `cinecode/effects`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `anamorphicFlare` | function | `(input: EffectInput, params: FlareParams): void` |
| `anamorphicFlareEffect` | const | `EffectProcessor` |
| `AnsiSegment` | interface | `AnsiSegment` |
| `applyCubeLut` | function | `(input: EffectInput, lut: CubeLut, options?: LutApplyOpti...` |
| `applyKenBurns` | function | `(input: EffectInput, params?: KenBurnsParams): void` |
| `applyLut3D` | function | `(input: EffectInput, lut: Lut3D, strength?: number, inter...` |
| `applyOverlay` | function | `(input: EffectInput, params: OverlayParams, frames?: read...` |
| `blendOverlayCanvas` | function | `(input: EffectInput, source: Canvas, mode?: OverlayBlendM...` |
| `bloomEffect` | const | `EffectProcessor` |
| `boxBlur` | function | `(input: EffectInput, params: BoxBlurParams): void` |
| `boxBlurEffect` | const | `EffectProcessor` |
| `BoxBlurParams` | interface | `BoxBlurParams` |
| `brightness` | function | `(input: EffectInput, amount: number): void` |
| `BrowserChromeOptions` | interface | `BrowserChromeOptions` |
| `BrowserChromeResult` | interface | `BrowserChromeResult` |
| `BrowserChromeTheme` | type | `BrowserChromeTheme` |
| `BUILTIN_EFFECTS` | const | `EffectProcessor[]` |
| `CalligraphyCharState` | interface | `CalligraphyCharState` |
| `CalligraphyDrawOptions` | interface | `CalligraphyDrawOptions` |
| `CalligraphyParams` | interface | `CalligraphyParams` |
| `chromaKey` | function | `(input: EffectInput, params: ChromaKeyParams): void` |
| `chromaKeyEffect` | const | `EffectProcessor` |
| `ChromaKeyParams` | interface | `ChromaKeyParams` |
| `chromaticAberrationEffect` | const | `EffectProcessor` |
| `clearFilmGrainCache` | function | `(): void` |
| `clearKernelBufferPools` | function | `(): void` |
| `clearLutCache` | function | `(): void` |
| `clearOverlayCache` | function | `(): void` |
| `clearTempCanvasPool` | function | `(): void` |
| `clearVignetteCache` | function | `(): void` |
| `CodeEditorOptions` | interface | `CodeEditorOptions` |
| `CodeEditorTheme` | type | `CodeEditorTheme` |
| `CodeLanguage` | type | `string` |
| `CodeToken` | interface | `CodeToken` |
| `colorDistanceHsv` | function | `(a: Hsv, b: Hsv): number` |
| `colorGrade` | function | `(input: EffectInput, params: ColorGradingParams): void` |
| `ColorGradeKernelParams` | interface | `ColorGradeKernelParams` |
| `colorGradingEffect` | const | `EffectProcessor` |
| `ColorGradingParams` | interface | `ColorGradingParams` |
| `ConcreteTextureParams` | interface | `ConcreteTextureParams` |
| `contrast` | function | `(input: EffectInput, amount: number): void` |
| `createEffectInput` | function | `(canvas: Canvas, ctx: SKRSContext2D, time: number, seed: ...` |
| `createOverlayCanvas` | function | `(width: number, height: number): Canvas` |
| `createTextureCanvas` | function | `(width: number, height: number, fill: (x: number, y: numb...` |
| `createTypographyEffect` | function | `(preset: TypographyPreset \| string, config?: Record<strin...` |
| `CubeLut` | interface | `CubeLut` |
| `cubeLutTo3D` | function | `(lut: CubeLut): Lut3D` |
| `defineEffect` | function | `(def: EffectDefinition): EffectProcessor` |
| `denoise` | function | `(input: EffectInput, params: DenoiseParams): void` |
| `denoiseEffect` | const | `EffectProcessor` |
| `DenoiseParams` | interface | `DenoiseParams` |
| `depthOfFieldEffect` | const | `EffectProcessor` |
| `detectEdges` | function | `(data: Uint8ClampedArray, width: number, height: number, ...` |
| `DitherOptions` | interface | `DitherOptions` |
| `drawBrowserChrome` | function | `(ctx: SKRSContext2D, options?: BrowserChromeOptions): Bro...` |
| `drawCalligraphy` | function | `(ctx: SKRSContext2D, text: string, timeSeconds: number, o...` |
| `drawCodeEditor` | function | `(ctx: SKRSContext2D, options?: CodeEditorOptions): void` |
| `drawKinetic` | function | `(ctx: SKRSContext2D, text: string, timeSeconds: number, o...` |
| `drawLetterScatter` | function | `(ctx: SKRSContext2D, layout: readonly LetterLayout[], tim...` |
| `drawMobileFrame` | function | `(ctx: SKRSContext2D, options?: MobileFrameOptions): Mobil...` |
| `drawScaledContent` | function | `(ctx: SKRSContext2D, content: Canvas, target: Rect, mode?...` |
| `drawTerminal` | function | `(ctx: SKRSContext2D, options?: TerminalOptions): void` |
<!-- GENERATED:END -->
