---
id: reference-api-effects-3
title: cinecode/effects (3/5)
description: API exports shard 3 for cinecode/effects.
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

# `cinecode/effects` (Part 3/5)

Shard 3 of 5 for `cinecode/effects`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `getTempCanvas` | function | `(width: number, height: number, slot?: string, session?: ...` |
| `glitch` | function | `(input: EffectInput, params: GlitchParams): void` |
| `glitchEffect` | const | `EffectProcessor` |
| `GlitchParams` | interface | `GlitchParams` |
| `hexToRgb` | function | `(value: string, fallback?: Rgb): Rgb` |
| `Hsv` | type | `Hsv` |
| `hsvToRgb` | function | `(h: number, s: number, v: number): [number, number, number]` |
| `hueDifference` | function | `(a: number, b: number): number` |
| `hueRotate` | function | `(input: EffectInput, degrees: number): void` |
| `invertEffect` | const | `EffectProcessor` |
| `KEN_BURNS_PRESETS` | const | `Readonly<Record<string, { readonly start: KenBurnsState; ...` |
| `kenBurnsEffect` | const | `EffectProcessor` |
| `KenBurnsInterpolation` | type | `KenBurnsInterpolation` |
| `KenBurnsParams` | interface | `KenBurnsParams` |
| `KenBurnsState` | interface | `KenBurnsState` |
| `kenBurnsViewport` | function | `(state: KenBurnsState, sourceWidth: number, sourceHeight:...` |
| `KenBurnsViewport` | interface | `KenBurnsViewport` |
| `kernelBilateralDenoise` | function | `(data: Uint8ClampedArray, width: number, height: number, ...` |
| `kernelBrightness` | function | `(data: Uint8ClampedArray, amount: number): void` |
| `kernelChromaKey` | function | `(data: Uint8ClampedArray, keyHue: number, inner: number, ...` |
| `kernelChromaticAberration` | function | `(data: Uint8ClampedArray, width: number, height: number, ...` |
| `kernelColorGrade` | function | `(data: Uint8ClampedArray, p: ColorGradeKernelParams): void` |
| `kernelContrast` | function | `(data: Uint8ClampedArray, amount: number): void` |
| `kernelDitherToRgba64Le` | function | `(src: Float32Array, width: number, height: number, option...` |
| `kernelDitherToRgba64LeInto` | function | `(src: Float32Array, width: number, height: number, dest: ...` |
| `kernelDitherToUint8` | function | `(src: Float32Array, width: number, height: number, option...` |
| `kernelHueRotate` | function | `(data: Uint8ClampedArray, degrees: number): void` |
| `kernelMedianDenoise` | function | `(data: Uint8ClampedArray, width: number, height: number, ...` |
| `kernelNoise` | function | `(data: Uint8ClampedArray, seed: number, amount: number): ...` |
| `kernelRgbLut` | function | `(data: Uint8ClampedArray, redLut: Uint8Array, greenLut: U...` |
| `kernelSaturation` | function | `(data: Uint8ClampedArray, amount: number): void` |
| `kernelSharpen` | function | `(data: Uint8ClampedArray, width: number, height: number, ...` |
| `KineticDrawOptions` | interface | `KineticDrawOptions` |
| `KineticParams` | interface | `KineticParams` |
| `KineticStyle` | type | `KineticStyle` |
| `KineticWordState` | interface | `KineticWordState` |
| `KineticWordToken` | interface | `KineticWordToken` |
| `layoutLetters` | function | `(ctx: SKRSContext2D, text: string, options?: { readonly f...` |
| `LetterLayout` | interface | `LetterLayout` |
| `LetterScatterParams` | interface | `LetterScatterParams` |
| `LetterScatterState` | interface | `LetterScatterState` |
| `lightLeak` | function | `(input: EffectInput, params?: LightLeakParams): void` |
| `lightLeakEffect` | const | `EffectProcessor` |
| `LightLeakParams` | interface | `LightLeakParams` |
| `LightLeakPreset` | type | `LightLeakPreset` |
| `loadCubeLut` | function | `(filePath: string): Promise<CubeLut>` |
| `loadCubeLutSync` | function | `(filePath: string): CubeLut` |
| `loadLut` | function | `(filePath: string): Promise<Lut3D>` |
| `Lut1D` | interface | `Lut1D` |
| `Lut3D` | interface | `Lut3D` |
| `LutApplyOptions` | interface | `LutApplyOptions` |
| `lutEffect` | const | `EffectProcessor` |
| `LutInterpolation` | type | `LutInterpolation` |
| `LutParams` | interface | `LutParams` |
| `MarbleTextureParams` | interface | `MarbleTextureParams` |
| `MAX_CUBE_LUT_SIZE` | const | `256` |
| `MetalPreset` | type | `MetalPreset` |
| `MetalTextureParams` | interface | `MetalTextureParams` |
| `mixRgb` | function | `(a: Rgb, b: Rgb, t: number): Rgb` |
| `MobileDevice` | type | `MobileDevice` |
| `MobileFrameColor` | type | `MobileFrameColor` |
| `mobileFrameGeometry` | function | `(device: MobileDevice, orientation: MobileOrientation, av...` |
| `MobileFrameOptions` | interface | `MobileFrameOptions` |
<!-- GENERATED:END -->
