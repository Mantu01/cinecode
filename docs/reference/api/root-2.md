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
| `exitCodeForError` | function | `(code: ErrorCode \| string): number` |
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
| `hook` | function | `<K extends HookName>(name: K, handler: HookHandler<K>): {...` |
| `image` | function | `(src: MediaInput, options?: Record<string, unknown>): Cha...` |
| `ImageBuildContext` | interface | `ImageBuildContext` |
| `ImageDef` | interface | `ImageDef<C>` |
| `ImageDefOptions` | interface | `ImageDefOptions<C>` |
| `InferredCinecodeConfig` | type | `{ $schema?: string; extends?: string; schemaVersion?: 2 \|...` |
| `iris` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `irisClose` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `irisOpen` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `isCinecodeError` | function | `(error: unknown): error is CinecodeError` |
| `KeyframeSpec` | interface | `KeyframeSpec` |
| `loadConfig` | function | `(configPath: string, options?: LoadConfigOptions): Promis...` |
| `LoadConfigOptions` | interface | `LoadConfigOptions` |
| `makeTransition` | function | `(name: string, duration?: AirTimeValue, params?: Readonly...` |
| `MediaInput` | type | `MediaInput` |
| `MediaRef` | interface | `MediaRef` |
| `meshWarp` | function | `(src: MediaInput, options: Record<string, unknown>): Chai...` |
| `model3d` | function | `(srcOrScene: MediaInput \| Record<string, unknown>, option...` |
| `MotionSpec` | interface | `MotionSpec` |
| `multiCamera` | function | `(src: MediaInput, options: Record<string, unknown>): Chai...` |
| `noise` | function | `(params: Record<string, unknown>, options?: Record<string...` |
| `parallel` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `particle` | function | `(params: Record<string, unknown>, options?: Record<string...` |
| `pendingDegradations` | function | `(): readonly Degradation[]` |
| `PLUGIN_API_VERSION` | const | `"1.0.0"` |
| `PluginHooks` | type | `PluginHooks` |
| `PluginKind` | type | `PluginKind` |
| `PluginManifest` | interface | `PluginManifest` |
| `proceduralTexture` | function | `(kind: "marble" \| "wood" \| "metal" \| "fabric" \| "concrete...` |
| `push` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `recordDegradation` | function | `(degradation: Degradation): void` |
| `render` | function | `(options: RenderApiOptions): Promise<TypedRenderJob>` |
| `RenderApiOptions` | interface | `RenderApiOptions` |
| `RenderApiResult` | interface | `RenderApiResult` |
| `RenderContext` | interface | `RenderContext` |
| `RenderFormat` | type | `"svg" \| "mp4" \| "webm" \| "prores" \| "mkv" \| "avi" \| "gif"...` |
| `renderFrame` | function | `(composition: Composition, frame: number, seed: number, o...` |
| `RenderResult` | interface | `RenderResult` |
| `renderSplitScreen` | function | `(composition: Composition, context: RenderContext, seed: ...` |
| `renderStill` | function | `(composition: Composition, frame: number, seed?: number, ...` |
| `row` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `scene` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `SceneDef` | interface | `SceneDef<P>` |
| `SceneDefOptions` | interface | `SceneDefOptions<P>` |
| `seconds` | function | `(value: number): number` |
| `sequence` | const | `(children: readonly ChildInput[], options?: Record<string...` |
<!-- GENERATED:END -->
