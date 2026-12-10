---
id: reference-api-pipeline-1
title: cinecode/pipeline (1/3)
description: API exports shard 1 for cinecode/pipeline.
kind: reference
contract:
  type: api
  target: ./pipeline
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/pipeline.md
---

# `cinecode/pipeline` (Part 1/3)

Shard 1 of 3 for `cinecode/pipeline`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `absoluteToRelative` | function | `(chunkStartFrame: number, absoluteFrame: number): number` |
| `analyzeWorkload` | function | `(composition: Composition, options?: WorkloadAnalysisOpti...` |
| `AudioBufferExportOptions` | interface | `AudioBufferExportOptions` |
| `AudioBufferExportResult` | interface | `AudioBufferExportResult` |
| `AudioCheckpointState` | interface | `AudioCheckpointState` |
| `AudioOnlyFormat` | type | `AudioOnlyFormat` |
| `AudioOnlyRenderOptions` | interface | `AudioOnlyRenderOptions` |
| `buildContractCacheKey` | function | `(contract: CacheKeyContract): string` |
| `buildRenderGraph` | function | `(composition: Composition): RenderGraph` |
| `ByteBudget` | class | `typeof ByteBudget` |
| `CacheGcOptions` | interface | `CacheGcOptions` |
| `CacheGcResult` | interface | `CacheGcResult` |
| `CacheIdentityInputs` | interface | `CacheIdentityInputs` |
| `CacheKeyContract` | interface | `CacheKeyContract` |
| `CachePartition` | class | `typeof CachePartition` |
| `CachePartitionSizes` | interface | `CachePartitionSizes` |
| `canonicalJsonString` | function | `(value: unknown): string` |
| `CheckpointManager` | class | `typeof CheckpointManager` |
| `CheckpointManagerOptions` | interface | `CheckpointManagerOptions` |
| `ChunkState` | interface | `ChunkState` |
| `collectFrameCacheGarbage` | function | `(options: CacheGcOptions): Promise<CacheGcResult>` |
| `computeCanonicalCacheIdentity` | function | `(inputs: CacheIdentityInputs): CacheIdentityResult` |
| `computeCompositionHash` | function | `(composition: object, extra?: string): string` |
| `computeDescriptorHash` | function | `(descriptor: FrameCacheDescriptor): string` |
| `ConcurrencyTuner` | class | `typeof ConcurrencyTuner` |
| `createCheckpointManager` | function | `(options: CheckpointManagerOptions): CheckpointManager` |
| `createChunks` | function | `(totalFrames: number, chunkSize: number): FrameChunk[]` |
| `createConcurrencyTuner` | function | `(limits?: TuningLimits): ConcurrencyTuner` |
| `createFallbackFrameBuffer` | function | `(_composition: { width: number; height: number; }): Buffer` |
| `createFrameCacheDescriptor` | function | `(input: { readonly compositionId: string; readonly compos...` |
| `createMemoryBudget` | function | `(options?: MemoryBudgetOptions): MemoryBudget` |
| `createProgressReporter` | function | `(options: ProgressReporterOptions): ProgressReporter` |
| `createRenderCache` | function | `(cacheDir: string): RenderCache` |
| `createRenderJob` | function | `(options: RenderOptions): RenderJob` |
| `createRenderProfiler` | function | `(): RenderProfiler` |
| `createResourcePlan` | function | `(input: ResourcePlanInput): ResourcePlan` |
| `createResumeManager` | function | `(cacheDir: string): ResumeManager` |
| `createSharedDecodeService` | function | `(options: SharedDecodeServiceOptions): SharedDecodeService` |
| `createWorkerManager` | function | `(options: WorkerManagerOptions): WorkerManager` |
| `DecodedFrame` | interface | `DecodedFrame` |
| `decodeFrameBitmask` | function | `(bitmask: string): number[]` |
| `DecodeServiceStats` | interface | `DecodeServiceStats` |
| `DEFAULT_CACHE_MAX_BYTES` | const | `number` |
| `DEFAULT_RECOVERY` | const | `{ maxRetries: number; fallbackFrame: ((error: CinecodeErr...` |
| `DEFAULT_TENANT_QUOTA` | const | `TenantQuota` |
| `DrainOptions` | interface | `DrainOptions` |
| `encodeFrameBitmask` | function | `(frames: Iterable<number>): string` |
| `EncoderCheckpointState` | interface | `EncoderCheckpointState` |
| `enforceCacheQuota` | function | `(cacheDir: string, maxSizeBytes: number, options?: Omit<C...` |
| `estimateFrameBytes` | function | `(width: number, height: number, bitDepth?: 8 \| 10): number` |
| `estimateRenderTimeMs` | function | `(completedFrames: number, totalFrames: number, elapsedMs:...` |
| `exportAudioBufferToFile` | function | `(audioBuffer: AudioBuffer, outputPath: string, options: A...` |
| `FailurePhase` | type | `FailurePhase` |
| `findFunctionValuedProperty` | function | `(value: unknown, path?: string): string \| null` |
| `fingerprintMediaFile` | function | `(path: string): Promise<MediaFingerprint>` |
| `formatBytes` | function | `(bytes: number): string` |
| `formatCacheGcResult` | function | `(result: CacheGcResult): string` |
<!-- GENERATED:END -->
