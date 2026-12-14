---
id: reference-api-root-2
title: cinecode (2/3)
description: API exports shard 2 for cinecode.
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

# `cinecode` (Part 2/3)

Shard 2 of 3 for `cinecode`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `defineAudio` | function | `(def: AudioDefInput): AudioDef` |
| `defineCharacter` | function | `<P = Record<string, unknown>>(def: Omit<CharacterDef<P>, ...` |
| `defineComponent` | function | `<P = Record<string, unknown>>(name: string, build: (props...` |
| `defineConfig` | function | `(config: InferredCinecodeConfig): InferredCinecodeConfig` |
| `defineEffect` | function | `(def: EffectDefinition): EffectProcessor` |
| `defineImage` | function | `<C = ImageBuildContext>(buildOrDef: ((context: C) => Clip...` |
| `defineMain` | function | `<T extends MainManifest>(manifest: T): Readonly<T>` |
| `defineManifest` | function | `(manifest: PluginManifest): PluginManifest` |
| `defineMotion` | function | `(def: Omit<MotionDef, "kind">): MotionDef` |
| `definePlugin` | function | `(input: DefinePluginInput): CinecodePlugin` |
| `defineScene` | function | `<P = Record<string, unknown>>(nameOrDef: string \| SceneDe...` |
| `defineSound` | function | `<P = Record<string, unknown>>(name: string, generate: (co...` |
| `defineTimeline` | function | `<T extends Timeline \| TimelineDefInput \| ((props?: Record...` |
| `defineTransition` | function | `(def: TransitionDefinition): TransitionProcessor` |
| `Degradation` | interface | `Degradation` |
| `deprecate` | function | `(symbol: string, replacement: string, since?: string): void` |
| `dissolve` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `drive` | function | `(property: string, fn: (time: number, progress: number) =...` |
| `DuckOptions` | interface | `DuckOptions` |
| `durationToFrames` | function | `(durationSeconds: number, conversion: FrameConversion): n...` |
| `EffectDefinition` | interface | `EffectDefinition` |
| `effectPlugin` | function | `(name: string, version: string, hooks: CinecodePlugin["ho...` |
| `ErrorCode` | enum | `typeof ErrorCode` |
| `ErrorMessages` | const | `Record<ErrorCode, string>` |
| `evaluatePendulumChain` | function | `(params: PendulumChainParams): readonly Point[]` |
| `EXIT_CODES` | const | `{ readonly success: 0; readonly runtime: 1; readonly usag...` |
| `exitCodeForError` | function | `(code: ErrorCode \| string): number` |
| `FabrikChainLink` | interface | `FabrikChainLink` |
| `FabrikIKResult` | interface | `FabrikIKResult` |
| `fade` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `fadeWhite` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `FIX_HINTS` | const | `Record<ErrorCode, string>` |
| `formatError` | function | `(error: CinecodeError, verbose?: boolean, color?: boolean...` |
| `frames` | function | `(count: number): FramesMarker` |
| `framesToSeconds` | const | `(frame: number, conversion: FrameConversion): number` |
| `generateSchema` | function | `(): JsonSchemaDocument` |
| `generateSchemaJson` | function | `(): string` |
| `gradient` | function | `(specOrColor: string \| readonly GradientStopInput[] \| Gra...` |
| `gradientMesh` | function | `(options: { readonly gridCols: number; readonly gridRows:...` |
| `grid` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `group` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `hold` | function | `(time: number, duration: number): number` |
| `hook` | function | `<K extends HookName>(name: K, handler: HookHandler<K>): {...` |
| `humanoidSkeleton` | function | `(scale?: number): Skeleton` |
| `IKTarget` | interface | `IKTarget` |
| `image` | function | `(src: MediaInput, options?: Record<string, unknown>): Cha...` |
| `ImageBuildContext` | interface | `ImageBuildContext` |
| `ImageDef` | interface | `ImageDef<C>` |
| `ImageDefOptions` | interface | `ImageDefOptions<C>` |
| `impactFrame` | function | `(options?: ImpactFrameOptions): ChainableNode` |
| `ImpactFrameOptions` | interface | `ImpactFrameOptions` |
| `InferredCinecodeConfig` | type | `{ $schema?: string; extends?: string; schemaVersion?: 2 \|...` |
| `inkStroke` | function | `(spine: readonly Point[], options?: VariableWidthPathOpti...` |
| `interpolatePose` | function | `(poseA: Pose, poseB: Pose, rawT: number, easing?: (t: num...` |
| `iris` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `irisClose` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
<!-- GENERATED:END -->
