---
id: reference-api-root-4
title: cinecode (4/4)
description: API exports shard 4 for cinecode.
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

# `cinecode` (Part 4/4)

Shard 4 of 4 for `cinecode`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `row` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `sampleLipSyncCurve` | function | `(source: readonly WordBoundary[] \| { readonly boundaries?...` |
| `sampleMotionDriver` | function | `<T>(fn: (time: number, progress: number) => T, options: {...` |
| `saw` | function | `(from: number, to: number, hz: number, time: number, phas...` |
| `scene` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `SceneDef` | interface | `SceneDef<P>` |
| `SceneDefOptions` | interface | `SceneDefOptions<P>` |
| `seconds` | function | `(value: number): number` |
| `sequence` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `shape` | function | `(kind: "rectangle" \| "rounded-rectangle" \| "ellipse" \| "l...` |
| `Skeleton` | type | `Skeleton` |
| `SkeletonAnchor` | interface | `SkeletonAnchor` |
| `SkeletonPoseResolution` | interface | `SkeletonPoseResolution` |
| `slide` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `smearFrame` | function | `(child: ChildInput, options?: SmearFrameOptions): Chainab...` |
| `SmearFrameOptions` | interface | `SmearFrameOptions` |
| `solid` | function | `(color: string, options?: Record<string, unknown>): Chain...` |
| `SolvedBoneTransform` | interface | `SolvedBoneTransform` |
| `solveFabrikIK` | function | `(chain: readonly FabrikChainLink[], targetPos: Point, con...` |
| `solveTwoBoneIK` | function | `(rootPos: Point, l1Raw: number, l2Raw: number, targetPos:...` |
| `sound` | function | `(ref: string, options?: Record<string, unknown>): Chainab...` |
| `SoundContext` | interface | `SoundContext` |
| `SoundDef` | interface | `SoundDef<P>` |
| `spin` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `spinMotion` | function | `(revolutionsPerSecond: number, time: number, startAngle?:...` |
| `SpringChainLink` | interface | `SpringChainLink` |
| `SpringChainOptions` | interface | `SpringChainOptions` |
| `springTo` | function | `(from: number, to: number, time: number, stiffness?: numb...` |
| `squashStretch` | function | `(velocityOrAmount: number, options?: { readonly intensity...` |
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
| `timeScope` | function | `(globalTime: number, options: TimeScopeOptions): number` |
| `TimeScopeOptions` | interface | `TimeScopeOptions` |
| `tokenizeGraphemes` | function | `(word: string): readonly PhonemeToken[]` |
| `track` | function | `(id: string, clips: readonly (AirContainerChild \| Chainab...` |
| `TrackBuilderResult` | interface | `TrackBuilderResult` |
| `trackKind` | function | `(value: "visual" \| "audio"): TrackKind` |
| `TrackOptions` | interface | `TrackOptions` |
| `TransitionDefinition` | interface | `TransitionDefinition` |
| `transitionPlugin` | function | `(name: string, version: string, hooks: CinecodePlugin["ho...` |
| `triangle` | function | `(from: number, to: number, hz: number, time: number, phas...` |
| `tts` | function | `(content: string, options?: Record<string, unknown>): Cha...` |
| `TwoBoneIKResult` | interface | `TwoBoneIKResult` |
| `typography` | function | `(content: string, options?: { readonly preset?: string; r...` |
| `uiOverlay` | function | `(preset: "browser-chrome" \| "terminal" \| "code-editor" \| ...` |
| `validateConfigWithZod` | function | `(config: unknown): ZodValidationResult` |
| `variableWidthPath` | function | `(spine: readonly Point[], options?: VariableWidthPathOpti...` |
<!-- GENERATED:END -->
