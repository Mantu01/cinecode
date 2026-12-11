---
id: reference-api-root-3
title: cinecode (3/3)
description: API exports shard 3 for cinecode.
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

# `cinecode` (Part 3/3)

Shard 3 of 3 for `cinecode`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `shape` | function | `(kind: "rectangle" \| "rounded-rectangle" \| "ellipse" \| "l...` |
| `slide` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `solid` | function | `(color: string, options?: Record<string, unknown>): Chain...` |
| `sound` | function | `(ref: string, options?: Record<string, unknown>): Chainab...` |
| `SoundContext` | interface | `SoundContext` |
| `SoundDef` | interface | `SoundDef<P>` |
| `spin` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `stack` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `sticker` | function | `(emoji: string, options?: Record<string, unknown>): Chain...` |
| `subtitles` | function | `(content: string, options?: Record<string, unknown>): Cha...` |
| `subtitleTrack` | function | `(name: string, clips: readonly SubtitleClip[], options?: ...` |
| `svg` | function | `(srcOrOptions: MediaInput \| ({ readonly src?: MediaInput;...` |
| `text` | function | `(content: string, options?: Record<string, unknown>): Cha...` |
| `text3d` | function | `(content: string, options?: Record<string, unknown>): Cha...` |
| `timeInputToFrames` | function | `(value: number \| string \| FramesMarker, conversion: Frame...` |
| `timeline` | function | `(...inputs: Array<readonly AnyTrack[] \| AnyTrack \| Timeli...` |
| `Timeline` | interface | `Timeline` |
| `TimelineDefInput` | interface | `TimelineDefInput` |
| `track` | function | `(id: string, clips: readonly (AirContainerChild \| Chainab...` |
| `TrackBuilderResult` | interface | `TrackBuilderResult` |
| `trackKind` | function | `(value: "visual" \| "audio"): TrackKind` |
| `TrackOptions` | interface | `TrackOptions` |
| `TransitionDefinition` | interface | `TransitionDefinition` |
| `transitionPlugin` | function | `(name: string, version: string, hooks: CinecodePlugin["ho...` |
| `tts` | function | `(content: string, options?: Record<string, unknown>): Cha...` |
| `typography` | function | `(content: string, options?: { readonly preset?: string; r...` |
| `uiOverlay` | function | `(preset: "browser-chrome" \| "terminal" \| "code-editor" \| ...` |
| `validateConfigWithZod` | function | `(config: unknown): ZodValidationResult` |
| `wipe` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `wipeCurve` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `wipeDiagonal` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `zoom` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
<!-- GENERATED:END -->
