---
id: reference-api-core-5
title: cinecode/core (5/7)
description: API exports shard 5 for cinecode/core.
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

# `cinecode/core` (Part 5/7)

Shard 5 of 7 for `cinecode/core`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `noise1d` | function | `(seed: number, t: number): number` |
| `noise2d` | function | `(seed: number, x: number, y: number): number` |
| `noiseClip` | function | `(params: NoiseClip["params"], overrides?: Partial<NoiseCl...` |
| `NoiseClip` | interface | `NoiseClip` |
| `normalizeCameraSwitches` | function | `(switches: readonly CameraSwitchEvent[]): CameraSwitchEve...` |
| `normalizeInterpolation` | function | `(input: KeyframeInterpolationInput \| undefined): Keyframe...` |
| `normalizeQuality` | function | `(setting: QualitySetting \| undefined): QualityPreset` |
| `normalizeSource` | function | `(source: string): string` |
| `normalizeTempoRegions` | function | `(regions: readonly TempoRegion[], defaultFps: number): Te...` |
| `oklabToRgb` | function | `(lab: Lab, alpha: number): Rgba` |
| `OutputDescriptor` | interface | `OutputDescriptor` |
| `Paint` | type | `Paint` |
| `parseColor` | function | `(input: string): Rgba` |
| `parseCompositionDurationSeconds` | function | `(duration: number \| string \| undefined, fps: number): num...` |
| `ParsedTimecode` | interface | `ParsedTimecode` |
| `parseTimecode` | function | `(value: string): ParsedTimecode` |
| `particleClip` | function | `(params: ParticleClip["params"], overrides?: Partial<Part...` |
| `ParticleClip` | interface | `ParticleClip` |
| `PathSegment` | interface | `PathSegment` |
| `PlatformPresetName` | type | `"youtube-1080p" \| "youtube-4k" \| "youtube-shorts" \| "tikt...` |
| `PluginConfigEntry` | type | `{ source: string; options?: Record<string, unknown>; enab...` |
| `Point` | interface | `Point` |
| `PostProcessEffectConfig` | interface | `PostProcessEffectConfig` |
| `PostProcessingConfig` | interface | `PostProcessingConfig` |
| `Progress` | type | `Progress` |
| `ProjectConfig` | type | `{ entry: string; sourceDir: string; mediaDir: string; out...` |
| `PropIssue` | interface | `PropIssue` |
| `QualityPreset` | type | `QualityPreset` |
| `QualitySetting` | type | `"draft" \| "preview" \| "final" \| "lossless" \| "high" \| "me...` |
| `RadialGradientPaint` | interface | `RadialGradientPaint` |
| `random` | function | `(seed: number): SeededRandom` |
| `rational` | function | `(num: number, den: number): Rational` |
| `Rational` | interface | `Rational` |
| `rationalAdd` | function | `(a: Rational, b: Rational): Rational` |
| `rationalDiv` | function | `(a: Rational, b: Rational): Rational` |
| `rationalEquals` | function | `(a: Rational, b: Rational): boolean` |
| `rationalMul` | function | `(a: Rational, b: Rational): Rational` |
| `rationalSub` | function | `(a: Rational, b: Rational): Rational` |
| `registerComponentDef` | function | `<P>(def: ComponentDef<P>): void` |
| `registerHardwareProber` | function | `(prober: HardwareProberFn, resetFn?: () => void): void` |
| `RenderBitDepth` | type | `RenderBitDepth` |
| `RenderConfig` | type | `{ fps: number; resolution: string; format: "svg" \| "mp4" ...` |
| `RenderContent` | type | `"auto" \| "graphics" \| "footage"` |
| `RenderFormat` | type | `"svg" \| "mp4" \| "webm" \| "prores" \| "mkv" \| "avi" \| "gif"...` |
| `RenderPrecision` | type | `RenderPrecision` |
| `requireProp` | function | `(props: Record<string, unknown>, key: string, owner: stri...` |
| `resetHardwareAccelerationCache` | function | `(): void` |
| `resetSeedManager` | function | `(): void` |
| `ResolutionVariant` | type | `{ label: string; width?: number; height?: number; scaleFa...` |
| `resolveClipKeyframes` | function | `<T extends object>(clip: T, frame: number, fps: number): T` |
| `resolveComponentDef` | function | `(ref: string): ComponentDef<Record<string, unknown>> \| un...` |
| `ResolvedBackground` | type | `ResolvedBackground` |
| `ResolvedEntry` | interface | `ResolvedEntry<T>` |
| `ResolveEncodingOptions` | interface | `ResolveEncodingOptions` |
| `resolveFps` | function | `(value: number \| Rational): Rational` |
| `resolveFrameWindow` | function | `(composition: Composition, fromFrame?: number, toFrame?: ...` |
| `resolveImageEncoding` | function | `(options?: ResolveImageEncodingOptions): ImageEncoding` |
| `ResolveImageEncodingOptions` | interface | `ResolveImageEncodingOptions` |
| `resolveRenderContent` | function | `(content: RenderContent \| undefined, composition?: { read...` |
<!-- GENERATED:END -->
