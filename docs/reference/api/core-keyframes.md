---
id: reference-api-core-keyframes
title: cinecode/core/keyframes
description: API exports for cinecode/core/keyframes.
kind: reference
contract:
  type: api
  target: ./core/keyframes
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/core/keyframes`

Import from `cinecode/core/keyframes` (35 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `AnimatablePropertyMap` | type | `Readonly<Record<string, readonly EngineKeyframe[]>>` |
| `buildPropertyMap` | function | `(entries: readonly (readonly [property: string, keyframes...` |
| `colorAt` | function | `(from: string, to: string, t: number): string` |
| `createEngineKeyframe` | function | `(atFrames: number, value: AnimatableValue, easing?: Easin...` |
| `cubicBezierProgress` | function | `(x1: number, y1: number, x2: number, y2: number): Progress` |
| `DEFAULT_SPRING` | const | `SpringParameters` |
| `EngineKeyframe` | interface | `EngineKeyframe` |
| `interpolateArray` | function | `(from: readonly number[], to: readonly number[], t: numbe...` |
| `interpolateColor` | function | `(from: string, to: string, t: number): string` |
| `interpolateKeyframeValue` | function | `(from: unknown, to: unknown, t: number): unknown` |
| `interpolateKeyframeValueAs` | function | `<T>(from: T, to: T, t: number): T` |
| `interpolateNumber` | function | `(from: number, to: number, t: number): number` |
| `interpolateProperty` | function | `(keyframes: readonly EngineKeyframe[], clipFrame: number,...` |
| `interpolateRgba` | function | `(from: RgbaLike, to: RgbaLike, t: number): RgbaLike` |
| `interpolateValues` | function | `(from: AnimatableValue, to: AnimatableValue, t: number): ...` |
| `interpolateVector` | function | `(from: VectorLike, to: VectorLike, t: number): VectorLike` |
| `InterpolationContext` | interface | `InterpolationContext` |
| `interpolationProgress` | function | `(input: KeyframeInterpolationInput, _fps: number): Progress` |
| `Keyframe` | interface | `Keyframe<T>` |
| `KeyframeInterpolation` | type | `KeyframeInterpolation` |
| `KeyframeInterpolationInput` | type | `KeyframeInterpolationInput` |
| `KeyframeInterpolationName` | type | `KeyframeInterpolationName` |
| `keyframeProgress` | function | `(interpolation: KeyframeInterpolationInput \| undefined, e...` |
| `KeyframeTarget` | type | `KeyframeTarget` |
| `normalizeInterpolation` | function | `(input: KeyframeInterpolationInput \| undefined): Keyframe...` |
| `resolveAnimatedProp` | function | `<T = AnimatableValue>(keyframes: readonly unknown[], loca...` |
| `resolveClipKeyframes` | function | `<T extends object>(clip: T, frame: number, fps: number, t...` |
| `resolveEffectParams` | function | `(params: Readonly<Record<string, unknown>> \| undefined, k...` |
| `RgbaLike` | interface | `RgbaLike` |
| `sampleHexString` | function | `(hex: string): { r: number; g: number; b: number; }` |
| `sortKeyframes` | function | `(keyframes: readonly EngineKeyframe[]): readonly EngineKe...` |
| `springInterpolationProgress` | function | `(parameters?: Partial<SpringParameters>): Progress` |
| `SpringParameters` | interface | `SpringParameters` |
| `springSettleDuration` | function | `(parameters?: Partial<SpringParameters>): number` |
| `timeInputToFrames` | function | `(value: number \| string \| FramesMarker, conversion: Frame...` |
| `validateKeyframes` | function | `(property: string, keyframes: readonly EngineKeyframe[], ...` |
| `VectorLike` | interface | `VectorLike` |
<!-- GENERATED:END -->
