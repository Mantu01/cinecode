---
id: reference-api-pipeline-2
title: cinecode/pipeline (2/3)
description: API exports shard 2 for cinecode/pipeline.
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

# `cinecode/pipeline` (Part 2/3)

Shard 2 of 3 for `cinecode/pipeline`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `formatCacheGcResult` | function | `(result: CacheGcResult): string` |
| `formatTime` | function | `(ms: number): string` |
| `FrameCacheDescriptor` | interface | `FrameCacheDescriptor` |
| `FrameCacheIndex` | interface | `FrameCacheIndex` |
| `FrameChunk` | interface | `FrameChunk` |
| `FrameQueue` | class | `typeof FrameQueue` |
| `FrameRenderOutcome` | interface | `FrameRenderOutcome` |
| `getGlobalCacheService` | function | `(totalBudget?: number): GlobalCacheService` |
| `GlobalCacheEntry` | interface | `GlobalCacheEntry<T>` |
| `GlobalCacheService` | class | `typeof GlobalCacheService` |
| `GlobalCacheStats` | interface | `GlobalCacheStats` |
| `GracefulDrainManager` | class | `typeof GracefulDrainManager` |
| `LogLevel` | type | `LogLevel` |
| `MediaFingerprint` | interface | `MediaFingerprint` |
| `MemoryBudget` | interface | `MemoryBudget` |
| `MemoryBudgetOptions` | interface | `MemoryBudgetOptions` |
| `muxError` | function | `(reason: string \| undefined, outputPath: string): import(...` |
| `objectPath` | function | `(cacheDir: string, hash: string): string` |
| `PartitionStats` | interface | `PartitionStats` |
| `ProfilableStage` | type | `ProfilableStage` |
| `ProgressEvent` | interface | `ProgressEvent` |
| `ProgressHandler` | type | `ProgressHandler` |
| `ProgressReporter` | class | `typeof ProgressReporter` |
| `ProgressReporterOptions` | interface | `ProgressReporterOptions` |
| `pruneStaleEntries` | function | `(cacheDir: string, maxAgeDays: number, options?: Omit<Cac...` |
| `RecoveryOutcome` | interface | `RecoveryOutcome<T>` |
| `RecoveryPolicy` | interface | `RecoveryPolicy` |
| `RecoveryStrategy` | type | `RecoveryStrategy` |
| `relativeToAbsolute` | function | `(chunkStartFrame: number, relativeIndex: number): number` |
| `renderAudioOnly` | function | `(options: AudioOnlyRenderOptions): Promise<RenderResult>` |
| `RenderCache` | class | `typeof RenderCache` |
| `RenderCacheEntry` | interface | `RenderCacheEntry` |
| `RenderCacheStats` | interface | `RenderCacheStats` |
| `RenderCheckpoint` | interface | `RenderCheckpoint` |
| `renderFrameWithRecovery` | function | `(fn: () => Promise<{ canvas: Canvas; }>, composition: { w...` |
| `RenderGraph` | interface | `RenderGraph` |
| `RenderGraphFrame` | interface | `RenderGraphFrame` |
| `RenderGraphNode` | interface | `RenderGraphNode` |
| `RenderJob` | interface | `RenderJob` |
| `RenderOptions` | interface | `RenderOptions` |
| `RenderProfile` | interface | `RenderProfile` |
| `RenderProfiler` | interface | `RenderProfiler` |
| `RenderResult` | interface | `RenderResult` |
| `RenderStage` | type | `RenderStage` |
| `renderVideo` | function | `(options: RenderOptions): Promise<RenderResult>` |
| `ReservationOutcome` | type | `ReservationOutcome` |
| `resolveConcurrency` | function | `(concurrency: number \| "auto"): number` |
| `resolveStrategy` | function | `(policy: RecoveryPolicy \| undefined, phase: FailurePhase)...` |
| `resolveTransportBudget` | function | `(input: TransportBudgetInput): TransportBudget & { readon...` |
| `ResourcePlan` | interface | `ResourcePlan` |
| `ResourcePlanInput` | interface | `ResourcePlanInput` |
| `ResumeManager` | class | `typeof ResumeManager` |
| `ResumeState` | interface | `ResumeState` |
| `serializeRenderGraph` | function | `(graph: RenderGraph): string` |
| `setGlobalCacheService` | function | `(service: GlobalCacheService \| null): void` |
| `SharedDecodeService` | interface | `SharedDecodeService` |
| `shouldLog` | function | `(level: LogLevel, configured: LogLevel): boolean` |
| `StageTiming` | interface | `StageTiming` |
| `TenantContext` | class | `typeof TenantContext` |
| `TenantQuota` | interface | `TenantQuota` |
| `TransportBudget` | interface | `TransportBudget` |
| `TransportBudgetInput` | interface | `TransportBudgetInput` |
| `tuneConcurrency` | function | `(profile: WorkloadProfile, limits?: TuningLimits): Tuning...` |
| `tuneConcurrencyForComposition` | function | `(composition: Composition, options?: WorkloadAnalysisOpti...` |
| `TuningLimits` | interface | `TuningLimits` |
| `TuningResult` | interface | `TuningResult` |
| `withRecovery` | function | `<T>(fn: () => Promise<T>, strategy: RecoveryStrategy, max...` |
| `WorkerManager` | class | `typeof WorkerManager` |
<!-- GENERATED:END -->
