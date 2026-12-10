---
id: reference-api-manifest-1
title: cinecode/manifest (1/2)
description: API exports shard 1 for cinecode/manifest.
kind: reference
contract:
  type: api
  target: ./manifest
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/manifest.md
---

# `cinecode/manifest` (Part 1/2)

Shard 1 of 2 for `cinecode/manifest`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `applyCompositionGeometry` | function | `(raw: Composition, geometry: ResolvedCompositionGeometry,...` |
| `assembleAudioTracks` | function | `(project: ManifestProject, audioRef: readonly string[] \| ...` |
| `assembleTimelineComposition` | function | `(project: ManifestProject, timelineEntryId: string): Prom...` |
| `assembleTimelineFromRefs` | function | `(project: ManifestProject, entry: { id: string; sceneRefs...` |
| `assertSelectorId` | function | `(kind: string, id: string): ManifestId` |
| `checkDeclaredDuration` | function | `(input: DurationCheckInput): CinecodeError[]` |
| `compareDuration` | function | `(declared: number, content: number, fps: number, truncate...` |
| `composeAudioComposition` | function | `(project: ManifestProject, audioId: string): Promise<Comp...` |
| `composeImageComposition` | function | `(project: ManifestProject, imageId: string): Promise<Comp...` |
| `composeSceneComposition` | function | `(project: ManifestProject, sceneId: string): Promise<Comp...` |
| `CompositionGeometryInput` | interface | `CompositionGeometryInput` |
| `computeTimelineContentDuration` | function | `(timeline: Timeline, fps: number, declaredSeconds?: numbe...` |
| `deepFreezeManifest` | function | `<T extends MainManifest>(manifest: T): Readonly<T>` |
| `DurationCheckInput` | interface | `DurationCheckInput` |
| `DurationComparison` | interface | `DurationComparison` |
| `DurationStatus` | type | `DurationStatus` |
| `evaluateAudio` | function | `(raw: unknown, context: { sampleRate: number; channels: 1...` |
| `findEntry` | function | `<T extends { id: string; }>(entries: readonly T[] \| undef...` |
| `isAudioBuffer` | function | `(value: unknown): value is AudioBuffer` |
| `isComposition` | function | `(value: unknown): value is MaybeComposition` |
| `isSceneDef` | function | `(value: unknown): value is SceneDef<unknown>` |
| `isTimeline` | function | `(value: unknown): value is Timeline` |
| `loadManifestProject` | function | `(config: CinecodeConfig, rootDir?: string, options?: { re...` |
| `makeTimeline` | function | `(...inputs: Array<readonly AnyTrack[] \| AnyTrack \| Timeli...` |
| `makeTrack` | function | `(name: string, clips: readonly VisualClip[], options?: { ...` |
| `ManifestId` | type | `ManifestId` |
| `ManifestProject` | interface | `ManifestProject` |
| `ManifestValidationOptions` | interface | `ManifestValidationOptions` |
| `ManifestValidationResult` | interface | `ManifestValidationResult` |
| `MaybeComposition` | type | `MaybeComposition` |
| `normalizeManifest` | function | `(raw: unknown, _manifestPath?: string): MainManifest` |
| `parseAndValidateDuration` | function | `(value: number \| string, fps: number): { valid: boolean; ...` |
| `renderSoundDef` | function | `(def: { name?: string; duration?: number; generate: (ctx:...` |
| `resolveAudioBuffer` | function | `(project: ManifestProject, audioId: string): Promise<Audi...` |
| `resolveCompositionGeometry` | function | `(input: CompositionGeometryInput): ResolvedCompositionGeo...` |
| `ResolvedCompositionGeometry` | interface | `ResolvedCompositionGeometry` |
| `ResolvedGeometry` | interface | `ResolvedGeometry` |
| `ResolvedImage` | interface | `ResolvedImage` |
| `ResolvedScene` | interface | `ResolvedScene` |
| `ResolvedTarget` | interface | `ResolvedTarget` |
| `resolveEntryFile` | function | `(file: string, rootDir: string): string` |
| `resolveImageClip` | function | `(project: ManifestProject, imageId: string): Promise<Reso...` |
| `resolveScene` | function | `(scene: { id: string; name?: string; file?: string; durat...` |
| `resolveTarget` | function | `(project: ManifestProject, id: string, options?: { readon...` |
| `resolveTimelineValue` | function | `(raw: unknown, file: string, _baseDir?: string): Promise<...` |
| `shiftTimeline` | function | `(timeline: Timeline, offsetSeconds: number): Timeline` |
| `TimelineDurationResult` | interface | `TimelineDurationResult` |
| `timelineDurationSeconds` | function | `(timeline: Timeline, fps: number): number` |
| `toSeconds` | function | `(value: number \| string \| undefined, fps?: number): numbe...` |
| `validateEntryDuration` | function | `(entry: ManifestEntryBase & { duration?: number \| string;...` |
<!-- GENERATED:END -->
