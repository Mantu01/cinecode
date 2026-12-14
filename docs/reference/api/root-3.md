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
| `irisOpen` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `isCinecodeError` | function | `(error: unknown): error is CinecodeError` |
| `JointPositions` | type | `Readonly<Record<string, Point>>` |
| `KeyframeSpec` | interface | `KeyframeSpec` |
| `lipSync` | function | `(options: LipSyncOptions): ChainableNode` |
| `LipSyncOptions` | interface | `LipSyncOptions` |
| `LipSyncSample` | interface | `LipSyncSample` |
| `lissajous` | function | `(ax: number, ay: number, fx: number, fy: number, time: nu...` |
| `loadConfig` | function | `(configPath: string, options?: LoadConfigOptions): Promis...` |
| `LoadConfigOptions` | interface | `LoadConfigOptions` |
| `loopScope` | function | `<T>(fn: (localTime: number) => T, options: TimeScopeOptio...` |
| `makeTransition` | function | `(name: string, duration?: AirTimeValue, params?: Readonly...` |
| `MediaInput` | type | `MediaInput` |
| `MediaRef` | interface | `MediaRef` |
| `meshWarp` | function | `(src: MediaInput, options: Record<string, unknown>): Chai...` |
| `model3d` | function | `(srcOrScene: MediaInput \| Record<string, unknown>, option...` |
| `MotionDef` | interface | `MotionDef` |
| `MotionRegistry` | class | `typeof MotionRegistry` |
| `MotionSpec` | interface | `MotionSpec` |
| `multiCamera` | function | `(src: MediaInput, options: Record<string, unknown>): Chai...` |
| `nestedScope` | function | `(innerTime: number, inner: TimeScopeOptions): number` |
| `noise` | function | `(params: Record<string, unknown>, options?: Record<string...` |
| `noiseDrift` | function | `(seed: number, from: number, to: number, hz: number, time...` |
| `noiseWander` | function | `(seed: number, radius: number, hz: number, time: number):...` |
| `normalizeAngleDelta` | function | `(delta: number): number` |
| `oscillate` | function | `(from: number, to: number, hz: number, time: number, phas...` |
| `parallel` | const | `(children: readonly ChildInput[], options?: Record<string...` |
| `particle` | function | `(params: Record<string, unknown>, options?: Record<string...` |
| `pendingDegradations` | function | `(): readonly Degradation[]` |
| `PendulumChainParams` | interface | `PendulumChainParams` |
| `PhonemeVisemeCue` | interface | `PhonemeVisemeCue` |
| `pingPong` | function | `(time: number, duration: number): number` |
| `PLUGIN_API_VERSION` | const | `"1.0.0"` |
| `PluginHooks` | type | `PluginHooks` |
| `PluginKind` | type | `PluginKind` |
| `PluginManifest` | interface | `PluginManifest` |
| `Pose` | type | `Readonly<Record<string, number>>` |
| `poseSkeleton` | function | `(skeleton: Skeleton, pose?: Pose, anchor?: SkeletonAnchor...` |
| `poseSkeletonTransforms` | function | `(skeleton: Skeleton, pose?: Pose, anchor?: SkeletonAnchor...` |
| `proceduralTexture` | function | `(kind: "marble" \| "wood" \| "metal" \| "fabric" \| "concrete...` |
| `progress` | function | `(time: number, duration: number): number` |
| `pulse` | function | `(hz: number, time: number, sharpness?: number): number` |
| `push` | const | `(duration?: AirTimeValue, params?: Readonly<Record<string...` |
| `recordDegradation` | function | `(degradation: Degradation): void` |
| `remap` | function | `(value: number, inMin: number, inMax: number, outMin: num...` |
| `render` | function | `(options: RenderApiOptions): Promise<TypedRenderJob>` |
| `RenderApiOptions` | interface | `RenderApiOptions` |
| `RenderApiResult` | interface | `RenderApiResult` |
| `RenderContext` | interface | `RenderContext` |
| `RenderFormat` | type | `"svg" \| "mp4" \| "webm" \| "prores" \| "mkv" \| "avi" \| "gif"...` |
| `renderFrame` | function | `(composition: Composition, frame: number, seed: number, o...` |
| `RenderResult` | interface | `RenderResult` |
| `renderSplitScreen` | function | `(composition: Composition, context: RenderContext, seed: ...` |
| `renderStill` | function | `(composition: Composition, frame: number, seed?: number, ...` |
| `resolveCelShadeVectors` | function | `(config?: CelShadeConfig): { readonly shadowDx: number; r...` |
| `resolveMotionSpec` | function | `(refOrPreset: string, registry?: MotionRegistry): Resolve...` |
| `rig` | function | `(bonesOrOptions: readonly (Bone \| BoneNodeSpec)[] \| RigOp...` |
| `RigIKConstraint` | interface | `RigIKConstraint` |
| `RigOptions` | interface | `RigOptions` |
<!-- GENERATED:END -->
