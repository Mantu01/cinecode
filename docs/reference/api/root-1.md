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
| `adjustment` | function | `(effects?: readonly { readonly name: string; readonly par...` |
| `audio` | function | `(src: MediaInput, options?: Record<string, unknown>): Cha...` |
| `AudioBuildContext` | interface | `AudioBuildContext` |
| `AudioDef` | interface | `AudioDef` |
| `AudioDefInput` | type | `AudioDefInput` |
| `audioProcessorPlugin` | function | `(name: string, version: string, hooks: CinecodePlugin["ho...` |
| `audioTrack` | function | `(name: string, clips: readonly (AudioClip \| SoundClip)[],...` |
| `audioVisualizer` | function | `(trackRef: string, options?: Record<string, unknown>): Ch...` |
| `BUILTIN_TRANSITION_NAMES` | const | `readonly string[]` |
| `canvas` | function | `(drawOrOptions: ((context: CanvasDrawContext) => void \| P...` |
| `CanvasBuilderOptions` | interface | `CanvasBuilderOptions` |
| `CanvasClip` | interface | `CanvasClip` |
| `CanvasDrawContext` | interface | `CanvasDrawContext` |
| `ChainableNode` | interface | `ChainableNode<T>` |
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
| `compose` | function | `(options?: ComposeOptions, children?: readonly ComposeChi...` |
| `ComposeChild` | type | `ComposeChild` |
| `ComposeOptions` | interface | `ComposeOptions` |
| `composition` | function | `(props: CompositionProps): Composition` |
| `Composition` | interface | `Composition` |
| `ConfigMigrationEngine` | class | `typeof ConfigMigrationEngine` |
| `createError` | function | `(code: ErrorCode, params?: Record<string, string \| number...` |
| `crossfade` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `cubicBezier` | function | `(x1: number, y1: number, x2: number, y2: number): Progress` |
| `dataViz` | function | `(data: readonly number[] \| ReadonlyArray<{ readonly label...` |
| `defineAudio` | function | `(def: AudioDefInput): AudioDef` |
| `defineComponent` | function | `<P = Record<string, unknown>>(name: string, build: (props...` |
| `defineConfig` | function | `(config: InferredCinecodeConfig): InferredCinecodeConfig` |
| `defineEffect` | function | `(def: EffectDefinition): EffectProcessor` |
| `defineImage` | function | `<C = ImageBuildContext>(buildOrDef: ((context: C) => Clip...` |
| `defineMain` | function | `<T extends MainManifest>(manifest: T): Readonly<T>` |
| `defineManifest` | function | `(manifest: PluginManifest): PluginManifest` |
| `definePlugin` | function | `(input: DefinePluginInput): CinecodePlugin` |
| `defineScene` | function | `<P = Record<string, unknown>>(nameOrDef: string \| SceneDe...` |
| `defineSound` | function | `<P = Record<string, unknown>>(name: string, generate: (co...` |
| `defineTimeline` | function | `<T extends Timeline \| TimelineDefInput \| ((props?: Record...` |
| `defineTransition` | function | `(def: TransitionDefinition): TransitionProcessor` |
| `Degradation` | interface | `Degradation` |
| `deprecate` | function | `(symbol: string, replacement: string, since?: string): void` |
| `dissolve` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `DuckOptions` | interface | `DuckOptions` |
| `durationToFrames` | function | `(durationSeconds: number, conversion: FrameConversion): n...` |
| `EffectDefinition` | interface | `EffectDefinition` |
| `effectPlugin` | function | `(name: string, version: string, hooks: CinecodePlugin["ho...` |
| `ErrorCode` | enum | `typeof ErrorCode` |
| `ErrorMessages` | const | `Record<ErrorCode, string>` |
| `EXIT_CODES` | const | `{ readonly success: 0; readonly runtime: 1; readonly usag...` |
<!-- GENERATED:END -->
