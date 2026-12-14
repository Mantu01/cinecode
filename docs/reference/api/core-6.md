---
id: reference-api-core-6
title: cinecode/core (6/7)
description: API exports shard 6 for cinecode/core.
kind: reference
contract:
  type: api
  target: ./core
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/core.md
---

# `cinecode/core` (Part 6/7)

Shard 6 of 7 for `cinecode/core`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `particleClip` | function | `(params: ParticleClip["params"], overrides?: Partial<Part...` |
| `ParticleClip` | interface | `ParticleClip` |
| `PathSegment` | interface | `PathSegment` |
| `pingPong` | function | `(time: number, duration: number): number` |
| `PlatformPresetName` | type | `"youtube-1080p" \| "youtube-4k" \| "youtube-shorts" \| "tikt...` |
| `PluginConfigEntry` | type | `{ source: string; options?: Record<string, unknown>; enab...` |
| `Point` | interface | `Point` |
| `PostProcessEffectConfig` | interface | `PostProcessEffectConfig` |
| `PostProcessingConfig` | interface | `PostProcessingConfig` |
| `progress` | function | `(time: number, duration: number): number` |
| `Progress` | type | `Progress` |
| `ProjectConfig` | type | `{ entry: string; sourceDir: string; mediaDir: string; out...` |
| `PropIssue` | interface | `PropIssue` |
| `pulse` | function | `(hz: number, time: number, sharpness?: number): number` |
| `QualityPreset` | type | `QualityPreset` |
| `QualitySetting` | type | `"draft" \| "preview" \| "final" \| "lossless" \| "high" \| "me...` |
| `quantizeFrame` | function | `(localFrame: number, options?: TimeQuantizeOptions): numb...` |
| `RadialGradientPaint` | interface | `RadialGradientPaint` |
| `random` | function | `(seed: number): SeededRandom` |
| `rational` | function | `(num: number, den: number): Rational` |
| `Rational` | interface | `Rational` |
| `rationalAdd` | function | `(a: Rational, b: Rational): Rational` |
| `rationalDiv` | function | `(a: Rational, b: Rational): Rational` |
| `rationalEquals` | function | `(a: Rational, b: Rational): boolean` |
| `rationalMul` | function | `(a: Rational, b: Rational): Rational` |
| `rationalSub` | function | `(a: Rational, b: Rational): Rational` |
| `registerComponentDef` | function | `<P>(def: ComponentDef<P>, registry?: ComponentRegistry): ...` |
| `registerHardwareProber` | function | `(prober: HardwareProberFn, resetFn?: () => void): void` |
| `remap` | function | `(value: number, inMin: number, inMax: number, outMin: num...` |
| `RenderBitDepth` | type | `RenderBitDepth` |
| `RenderConfig` | type | `{ fps: number; resolution: string; format: "svg" \| "mp4" ...` |
| `RenderContent` | type | `"auto" \| "graphics" \| "footage"` |
| `RenderFormat` | type | `"svg" \| "mp4" \| "webm" \| "prores" \| "mkv" \| "avi" \| "gif"...` |
| `RenderPrecision` | type | `RenderPrecision` |
| `requireProp` | function | `(props: Record<string, unknown>, key: string, owner: stri...` |
| `resetHardwareAccelerationCache` | function | `(): void` |
| `resetSeedManager` | function | `(): void` |
| `ResolutionVariant` | type | `{ label: string; width?: number; height?: number; scaleFa...` |
| `resolveAnimatedProp` | function | `<T = AnimatableValue>(keyframes: readonly unknown[], loca...` |
| `resolveClipKeyframes` | function | `<T extends object>(clip: T, frame: number, fps: number, t...` |
| `resolveComponentDef` | function | `(ref: string, registry?: ComponentRegistry): ComponentDef...` |
| `ResolvedBackground` | type | `ResolvedBackground` |
| `ResolvedEntry` | interface | `ResolvedEntry<T>` |
| `ResolvedMotionSpec` | interface | `ResolvedMotionSpec` |
| `resolveEffectParams` | function | `(params: Readonly<Record<string, unknown>> \| undefined, k...` |
| `ResolveEncodingOptions` | interface | `ResolveEncodingOptions` |
| `resolveFps` | function | `(value: number \| Rational): Rational` |
| `resolveFrameWindow` | function | `(composition: Composition, fromFrame?: number, toFrame?: ...` |
| `resolveImageEncoding` | function | `(options?: ResolveImageEncodingOptions): ImageEncoding` |
| `ResolveImageEncodingOptions` | interface | `ResolveImageEncodingOptions` |
| `resolveMorphKeyframes` | function | `(keyframes: readonly MorphKeyframe[], localFrame: number,...` |
| `resolveMotionSpec` | function | `(refOrPreset: string, registry?: MotionRegistry): Resolve...` |
| `resolveRenderContent` | function | `(content: RenderContent \| undefined, composition?: { read...` |
| `resolveSvgPathToSegments` | function | `(d: string): readonly PathSegment[]` |
| `resolveVideoEncoding` | function | `(options?: ResolveEncodingOptions): VideoEncoding` |
| `Rgba` | interface | `Rgba` |
| `RgbaLike` | interface | `RgbaLike` |
| `rgbToOklab` | function | `(rgba: Rgba): Lab` |
<!-- GENERATED:END -->
