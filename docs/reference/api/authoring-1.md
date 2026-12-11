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
| `adjustment` | function | `(effects?: readonly { readonly name: string; readonly par...` |
| `audio` | function | `(src: MediaInput, options?: Record<string, unknown>): Cha...` |
| `audioVisualizer` | function | `(trackRef: string, options?: Record<string, unknown>): Ch...` |
| `canvas` | function | `(drawOrOptions: ((context: CanvasDrawContext) => void \| P...` |
| `CanvasBuilderOptions` | interface | `CanvasBuilderOptions` |
| `ChainableNode` | interface | `ChainableNode<T>` |
| `ChildInput` | type | `ChildInput` |
| `chromakey` | function | `(src: MediaInput, options?: Record<string, unknown>): Cha...` |
| `clip` | function | `(src: MediaInput, options?: Record<string, unknown>): Cha...` |
| `column` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `COMMON_KEYS` | const | `readonly ["id", "at", "for", "after", "during", "start", ...` |
| `component` | function | `<P = Record<string, unknown>>(refOrDef: string \| Componen...` |
| `compose` | function | `(options?: ComposeOptions, children?: readonly ComposeChi...` |
| `ComposeChild` | type | `ComposeChild` |
| `ComposeOptions` | interface | `ComposeOptions` |
| `CONTAINER_KEYS` | const | `readonly ["id", "at", "for", "after", "during", "start", ...` |
| `crossfade` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `dataViz` | function | `(data: readonly number[] \| ReadonlyArray<{ readonly label...` |
| `DiscoveredFont` | interface | `DiscoveredFont` |
| `dissolve` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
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
| `iris` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `irisClose` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `irisOpen` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `KeyframeSpec` | interface | `KeyframeSpec` |
| `makeTransition` | function | `(name: string, duration?: AirTimeValue, params?: Readonly...` |
| `MediaCatalogResult` | interface | `MediaCatalogResult` |
| `MediaInput` | type | `MediaInput` |
| `MediaRef` | interface | `MediaRef` |
| `MediaTree` | type | `MediaTree` |
| `meshWarp` | function | `(src: MediaInput, options: Record<string, unknown>): Chai...` |
| `model3d` | function | `(srcOrScene: MediaInput \| Record<string, unknown>, option...` |
| `MotionSpec` | interface | `MotionSpec` |
| `multiCamera` | function | `(src: MediaInput, options: Record<string, unknown>): Chai...` |
| `noise` | function | `(params: Record<string, unknown>, options?: Record<string...` |
| `OverlayOptions` | interface | `OverlayOptions` |
| `parallel` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `particle` | function | `(params: Record<string, unknown>, options?: Record<string...` |
| `proceduralTexture` | function | `(kind: "marble" \| "wood" \| "metal" \| "fabric" \| "concrete...` |
| `push` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `row` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `scanMediaCatalog` | function | `(mediaDir: string): MediaCatalogResult` |
| `scene` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `sequence` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `setActiveMediaDir` | function | `(mediaDir: string): void` |
<!-- GENERATED:END -->
