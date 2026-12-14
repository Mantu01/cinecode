---
id: reference-api-authoring-1
title: cinecode/authoring (1/2)
description: API exports shard 1 for cinecode/authoring.
kind: reference
contract:
  type: api
  target: ./authoring
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/authoring.md
---

# `cinecode/authoring` (Part 1/2)

Shard 1 of 2 for `cinecode/authoring`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `adjustment` | function | `(effects?: readonly { readonly name: string; readonly ena...` |
| `audio` | function | `(src: MediaInput, options?: Record<string, unknown>): Cha...` |
| `audioVisualizer` | function | `(trackRef: string, options?: Record<string, unknown>): Ch...` |
| `autoBlink` | function | `(options: AutoBlinkOptions): ChainableNode` |
| `AutoBlinkOptions` | interface | `AutoBlinkOptions` |
| `bone` | function | `(name: string, options?: BoneOptions): BoneNodeSpec` |
| `BoneNodeSpec` | interface | `BoneNodeSpec` |
| `BoneOptions` | interface | `BoneOptions` |
| `camera2d` | function | `(options?: Record<string, unknown>): ChainableNode` |
| `canvas` | function | `(drawOrOptions: ((context: CanvasDrawContext) => void \| P...` |
| `CanvasBuilderOptions` | interface | `CanvasBuilderOptions` |
| `cel` | function | `(options?: Record<string, unknown>): ChainableNode` |
| `celShade` | function | `(child: ChildInput, config?: CelShadeConfig & Record<stri...` |
| `ChainableNode` | interface | `ChainableNode<T>` |
| `ChildInput` | type | `ChildInput` |
| `chromakey` | function | `(src: MediaInput, options?: Record<string, unknown>): Cha...` |
| `clip` | function | `(src: MediaInput, options?: Record<string, unknown>): Cha...` |
| `column` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `COMMON_KEYS` | const | `readonly ["id", "parentId", "attachBone", "zIndex", "stat...` |
| `component` | function | `<P = Record<string, unknown>>(refOrDef: string \| Componen...` |
| `compose` | function | `(options?: ComposeOptions, children?: readonly ComposeChi...` |
| `ComposeChild` | type | `ComposeChild` |
| `ComposeOptions` | interface | `ComposeOptions` |
| `CONTAINER_KEYS` | const | `readonly ["id", "parentId", "attachBone", "zIndex", "stat...` |
| `crossfade` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `dataViz` | function | `(data: readonly number[] \| ReadonlyArray<{ readonly label...` |
| `DiscoveredFont` | interface | `DiscoveredFont` |
| `dissolve` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `drive` | function | `(property: string, fn: (time: number, progress: number) =...` |
| `DuckOptions` | interface | `DuckOptions` |
| `EffectSpec` | interface | `EffectSpec` |
| `ensureMediaVirtualModuleHook` | function | `(): void` |
| `fade` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `fadeWhite` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `generateMediaDts` | function | `(tree: MediaTree): string` |
| `gradient` | function | `(specOrColor: string \| readonly GradientStopInput[] \| Gra...` |
| `gradientMesh` | function | `(options: { readonly gridCols: number; readonly gridRows:...` |
| `GradientSpec` | interface | `GradientSpec` |
| `grid` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `group` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `image` | function | `(src: MediaInput, options?: Record<string, unknown>): Cha...` |
| `impactFrame` | function | `(options?: ImpactFrameOptions): ChainableNode` |
| `ImpactFrameOptions` | interface | `ImpactFrameOptions` |
| `inkStroke` | function | `(spine: readonly Point[], options?: VariableWidthPathOpti...` |
| `iris` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `irisClose` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `irisOpen` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `KeyframeSpec` | interface | `KeyframeSpec` |
| `lipSync` | function | `(options: LipSyncOptions): ChainableNode` |
| `LipSyncOptions` | interface | `LipSyncOptions` |
| `makeTransition` | function | `(name: string, duration?: AirTimeValue, params?: Readonly...` |
| `MediaCatalogResult` | interface | `MediaCatalogResult` |
| `MediaInput` | type | `MediaInput` |
| `MediaRef` | interface | `MediaRef` |
| `MediaTree` | type | `MediaTree` |
| `meshWarp` | function | `(src: MediaInput, options: Record<string, unknown>): Chai...` |
| `model3d` | function | `(srcOrScene: MediaInput \| Record<string, unknown>, option...` |
| `MotionSpec` | interface | `MotionSpec` |
<!-- GENERATED:END -->
