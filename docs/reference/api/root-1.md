---
id: reference-api-root-1
title: cinecode (1/3)
description: API exports shard 1 for cinecode.
kind: reference
contract:
  type: api
  target: .
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/root.md
---

# `cinecode` (Part 1/3)

Shard 1 of 3 for `cinecode`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `adjustment` | function | `(effects?: readonly { readonly name: string; readonly ena...` |
| `alignBoundariesWithAudioEnvelope` | function | `(boundaries: readonly WordBoundary[], buffer: AudioBuffer...` |
| `analyzeAudioEnvelope` | function | `(buffer: AudioBuffer, options?: AudioEnvelopeOptions): re...` |
| `audio` | function | `(src: MediaInput, options?: Record<string, unknown>): Cha...` |
| `AudioBuildContext` | interface | `AudioBuildContext` |
| `AudioDef` | interface | `AudioDef` |
| `AudioDefInput` | type | `AudioDefInput` |
| `AudioEnvelopeWindow` | interface | `AudioEnvelopeWindow` |
| `audioProcessorPlugin` | function | `(name: string, version: string, hooks: CinecodePlugin["ho...` |
| `audioTrack` | function | `(name: string, clips: readonly (AudioClip \| SoundClip)[],...` |
| `audioVisualizer` | function | `(trackRef: string, options?: Record<string, unknown>): Ch...` |
| `autoBlink` | function | `(options: AutoBlinkOptions): ChainableNode` |
| `AutoBlinkOptions` | interface | `AutoBlinkOptions` |
| `beat` | function | `(time: number, bpm: number): { readonly index: number; re...` |
| `bone` | function | `(name: string, options?: BoneOptions): BoneNodeSpec` |
| `Bone` | interface | `Bone` |
| `BoneConstraint` | interface | `BoneConstraint` |
| `BoneNodeSpec` | interface | `BoneNodeSpec` |
| `BoneOptions` | interface | `BoneOptions` |
| `bounce` | function | `(from: number, to: number, time: number, duration: number...` |
| `buildPhonemeBoundaries` | function | `(text: string, startSeconds: number, durationSeconds: num...` |
| `BUILTIN_TRANSITION_NAMES` | const | `readonly string[]` |
| `camera2d` | function | `(options?: Record<string, unknown>): ChainableNode` |
| `canvas` | function | `(drawOrOptions: ((context: CanvasDrawContext) => void \| P...` |
| `CanvasBuilderOptions` | interface | `CanvasBuilderOptions` |
| `CanvasClip` | interface | `CanvasClip` |
| `CanvasDrawContext` | interface | `CanvasDrawContext` |
| `cel` | function | `(options?: Record<string, unknown>): ChainableNode` |
| `celShade` | function | `(child: ChildInput, config?: CelShadeConfig & Record<stri...` |
| `CelShadeConfig` | interface | `CelShadeConfig` |
| `ChainableNode` | interface | `ChainableNode<T>` |
| `CharacterDef` | interface | `CharacterDef<P>` |
| `chromakey` | function | `(src: MediaInput, options?: Record<string, unknown>): Cha...` |
| `CINECODE_VERSION` | const | `string` |
| `CinecodeConfig` | type | `{ project: { entry: string; sourceDir: string; mediaDir: ...` |
| `CinecodeConfigSchema` | const | `z.ZodObject<{ $schema: z.ZodOptional<z.ZodString>; extend...` |
| `CinecodeError` | interface | `CinecodeError` |
| `CinecodePlugin` | interface | `CinecodePlugin` |
| `clip` | function | `(src: MediaInput, options?: Record<string, unknown>): Cha...` |
| `Clip` | type | `Clip` |
| `column` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `commandPlugin` | function | `(name: string, version: string, hooks: CinecodePlugin["ho...` |
| `component` | function | `<P = Record<string, unknown>>(refOrDef: string \| Componen...` |
| `ComponentDef` | interface | `ComponentDef<P>` |
| `ComponentRegistry` | class | `typeof ComponentRegistry` |
| `compose` | function | `(options?: ComposeOptions, children?: readonly ComposeChi...` |
| `ComposeChild` | type | `ComposeChild` |
| `ComposeOptions` | interface | `ComposeOptions` |
| `composition` | function | `(props: CompositionProps): Composition` |
| `Composition` | interface | `Composition` |
| `ConfigMigrationEngine` | class | `typeof ConfigMigrationEngine` |
| `createComponentRegistry` | function | `(initialDefs?: readonly ComponentDef<Record<string, unkno...` |
| `createError` | function | `(code: ErrorCode, params?: Record<string, string \| number...` |
| `createMotionRegistry` | function | `(initial?: readonly MotionSource[]): MotionRegistry` |
| `createSpringChain` | function | `(count: number, options?: SpringChainOptions): SpringChai...` |
| `crossfade` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `cubicBezier` | function | `(x1: number, y1: number, x2: number, y2: number): Progress` |
| `cycle` | function | `(time: number, duration: number): number` |
| `dataViz` | function | `(data: readonly number[] \| ReadonlyArray<{ readonly label...` |
<!-- GENERATED:END -->
