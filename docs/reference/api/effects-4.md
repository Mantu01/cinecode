---
id: reference-api-effects-4
title: cinecode/effects (4/5)
description: API exports shard 4 for cinecode/effects.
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

# `cinecode/effects` (Part 4/5)

Shard 4 of 5 for `cinecode/effects`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `MobileFrameResult` | interface | `MobileFrameResult` |
| `MobileOrientation` | type | `MobileOrientation` |
| `neonGlow` | function | `(input: EffectInput, params: NeonGlowParams): void` |
| `neonGlowEffect` | const | `EffectProcessor` |
| `NeonGlowMode` | type | `NeonGlowMode` |
| `NeonGlowParams` | interface | `NeonGlowParams` |
| `noise` | function | `(input: EffectInput, amount: number): void` |
| `outlineEffect` | const | `EffectProcessor` |
| `OverlayBlendMode` | type | `OverlayBlendMode` |
| `OverlayContent` | interface | `OverlayContent` |
| `overlayEffect` | const | `EffectProcessor` |
| `OverlayParams` | interface | `OverlayParams` |
| `parseAnsi` | function | `(text: string, palette?: readonly string[]): readonly Ans...` |
| `parseCubeLut` | function | `(content: string, source?: string): CubeLut` |
| `parseCubeLutSync` | function | `(filePath: string): CubeLut` |
| `parseKineticMarkup` | function | `(text: string): readonly KineticWordToken[]` |
| `posterizeEffect` | const | `EffectProcessor` |
| `preloadLut` | function | `(filePath: string): Promise<CubeLut>` |
| `preloadOverlay` | function | `(source: string): Promise<readonly Canvas[]>` |
| `ProceduralTextureParams` | interface | `ProceduralTextureParams` |
| `ProceduralTextureType` | type | `ProceduralTextureType` |
| `putData` | function | `(input: EffectInput, data: Uint8ClampedArray): void` |
| `putImageData` | function | `(input: EffectInput, data: ImageData): void` |
| `radialBlurEffect` | const | `EffectProcessor` |
| `readNormalizedPixels` | function | `(canvas: Canvas, scratch?: Float32Array): Float32Array` |
| `recordEffectAllocation` | function | `(kind: "canvas" \| "buffer", count?: number): void` |
| `Rect` | interface | `Rect` |
| `registerOverlayFrames` | function | `(source: string, frames: readonly Canvas[]): void` |
| `renderBrowserChrome` | function | `(content: Canvas, options?: Omit<BrowserChromeOptions, "c...` |
| `renderCodeEditor` | function | `(options?: CodeEditorOptions): Canvas` |
| `renderMobileFrame` | function | `(content: Canvas, options?: Omit<MobileFrameOptions, "con...` |
| `renderOverlayCanvas` | function | `(width: number, height: number, draw: (ctx: SKRSContext2D...` |
| `renderTerminal` | function | `(options?: TerminalOptions): Canvas` |
| `resetEffectAllocationCounts` | function | `(): void` |
| `resetTempCanvasPool` | function | `(): void` |
| `resolveDitherMode` | function | `(dither: DitherMode \| undefined, precision: RenderPrecisi...` |
| `resolveEffectMargin` | function | `(name: string, params: Record<string, unknown>): Margin \|...` |
| `resolveKenBurns` | function | `(params?: KenBurnsParams): ResolvedKenBurns` |
| `Rgb` | interface | `Rgb` |
| `RgbAdjustment` | interface | `RgbAdjustment` |
| `rgbCurvesEffect` | const | `EffectProcessor` |
| `rgbToHsv` | function | `(r: number, g: number, b: number): Hsv` |
| `roundedRectPath` | function | `(ctx: SKRSContext2D, x: number, y: number, width: number,...` |
| `saturation` | function | `(input: EffectInput, amount: number): void` |
| `seededRandom` | function | `(seed: number): import("../../core/random/prng.js").Seede...` |
| `serializeCubeLut` | function | `(lut: CubeLut): string` |
| `setEffectsEngine` | function | `(mode: EffectsEngineMode): void` |
| `ShadowOptions` | interface | `ShadowOptions` |
| `sharpen` | function | `(input: EffectInput, params: SharpenParams): void` |
| `sharpenEffect` | const | `EffectProcessor` |
| `SharpenParams` | interface | `SharpenParams` |
| `speedLinesEffect` | const | `EffectProcessor` |
| `TerminalOptions` | interface | `TerminalOptions` |
| `TerminalTheme` | type | `TerminalTheme` |
| `thresholdEffect` | const | `EffectProcessor` |
| `tokenizeCode` | function | `(code: string, language?: CodeLanguage): readonly (readon...` |
| `TokenType` | type | `TokenType` |
| `traceGlow` | function | `(edgeMask: Uint8ClampedArray, width: number, height: numb...` |
| `turbulence` | function | `(seed: number, x: number, y: number, octaves?: number): n...` |
| `TypewriterDrawOptions` | interface | `TypewriterDrawOptions` |
| `TypewriterEvent` | interface | `TypewriterEvent` |
| `typewriterEvents` | function | `(text: string, params?: TypewriterParams): readonly Typew...` |
| `TypewriterParams` | interface | `TypewriterParams` |
<!-- GENERATED:END -->
