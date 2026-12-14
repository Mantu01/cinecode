---
id: reference-api-authoring-2
title: cinecode/authoring (2/2)
description: API exports shard 2 for cinecode/authoring.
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

# `cinecode/authoring` (Part 2/2)

Shard 2 of 2 for `cinecode/authoring`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `multiCamera` | function | `(src: MediaInput, options: Record<string, unknown>): Chai...` |
| `noise` | function | `(params: Record<string, unknown>, options?: Record<string...` |
| `OverlayOptions` | interface | `OverlayOptions` |
| `parallel` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `particle` | function | `(params: Record<string, unknown>, options?: Record<string...` |
| `proceduralTexture` | function | `(kind: "marble" \| "wood" \| "metal" \| "fabric" \| "concrete...` |
| `push` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `rig` | function | `(bonesOrOptions: readonly (Bone \| BoneNodeSpec)[] \| RigOp...` |
| `RigIKConstraint` | interface | `RigIKConstraint` |
| `RigOptions` | interface | `RigOptions` |
| `row` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `scanMediaCatalog` | function | `(mediaDir: string): MediaCatalogResult` |
| `scene` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `sequence` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `setActiveMediaDir` | function | `(mediaDir: string): void` |
| `shape` | function | `(kind: "rectangle" \| "rounded-rectangle" \| "ellipse" \| "l...` |
| `slide` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `smearFrame` | function | `(child: ChildInput, options?: SmearFrameOptions): Chainab...` |
| `SmearFrameOptions` | interface | `SmearFrameOptions` |
| `solid` | function | `(color: string, options?: Record<string, unknown>): Chain...` |
| `sound` | function | `(ref: string, options?: Record<string, unknown>): Chainab...` |
| `SpeedRangeOptions` | interface | `SpeedRangeOptions` |
| `spin` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `stack` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `sticker` | function | `(emoji: string, options?: Record<string, unknown>): Chain...` |
| `subtitles` | function | `(content: string, options?: Record<string, unknown>): Cha...` |
| `svg` | function | `(srcOrOptions: MediaInput \| ({ readonly src?: MediaInput;...` |
| `syncMediaTypes` | function | `(mediaDir: string, cacheDir: string, options?: { readonly...` |
| `text` | function | `(content: string, options?: Record<string, unknown>): Cha...` |
| `text3d` | function | `(content: string, options?: Record<string, unknown>): Cha...` |
| `toMediaIdentifier` | function | `(filename: string): string` |
| `track` | function | `(id: string, clips: readonly (AirContainerChild \| Chainab...` |
| `TrackBuilderResult` | interface | `TrackBuilderResult` |
| `TrackOptions` | interface | `TrackOptions` |
| `tts` | function | `(content: string, options?: Record<string, unknown>): Cha...` |
| `typography` | function | `(content: string, options?: { readonly preset?: string; r...` |
| `uiOverlay` | function | `(preset: "browser-chrome" \| "terminal" \| "code-editor" \| ...` |
| `validateAirMediaRefs` | function | `(air: AirDocument, mediaDir: string, projectRoot?: string...` |
| `wipe` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `wipeCurve` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `wipeDiagonal` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `zoom` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
<!-- GENERATED:END -->
