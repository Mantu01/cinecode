import { rm } from "node:fs/promises";
import { availableParallelism, cpus, freemem } from "node:os";
import { join } from "node:path";
import { createRenderCache, type RenderCache } from "./cache.js";
import { createMediaCache, type MediaCache } from "../media/cache.js";
import { collectFrameCacheGarbage, formatCacheGcResult } from "./cache-gc.js";
import type { CheckpointManager } from "./checkpoint.js";
import type { ProgressReporter } from "./progress.js";
import type { RenderSession } from "../renderer/engine.js";
import { tuneConcurrency, analyzeWorkload } from "./tuner.js";
import { resolveEncoderThreads } from "./scheduler.js";
import { ByteBudget, resolveTransportBudget } from "./memory.js";
import { createChunks, createChunkIdentity, type FrameChunk, type FrameManager } from "./workers.js";
import type { SharedDecodeService } from "../media/decode-service.js";
import { cleanupTemp } from "../shared/atomic-fs.js";
import { createError, ErrorCode } from "../errors/codes.js";
import type { FrameSink } from "./sinks.js";
import type { Composition, RenderBitDepth } from "../core/types/index.js";
import type { PluginRegistry } from "../plugin/registry.js";
import type { PreparedPipeline } from "./prep.js";
import { createSession } from "../renderer/engine.js";
import { createProgressReporter } from "./progress.js";
import { setupCheckpointResume, preprocessCompositionMedia } from "./preprocess.js";
import { canonicalJsonString } from "./cache.js";

export interface PipelineCaches {
  readonly renderCache: RenderCache;
  readonly mediaCache: MediaCache;
}

export async function initializePipelineCaches(cacheDir: string): Promise<PipelineCaches> {
  const renderCache = createRenderCache(cacheDir);
  const mediaCache = createMediaCache(join(cacheDir, "media"));
  await Promise.all([renderCache.initialize(), mediaCache.initialize()]);
  return { renderCache, mediaCache };
}

export interface PipelineFinalizationParams {
  readonly cacheDir: string;
  readonly noCache: boolean;
  readonly renderCache?: RenderCache;
  readonly mediaCache?: MediaCache;
  readonly checkpointManager: CheckpointManager;
  readonly reporter: ProgressReporter;
  readonly renderSession?: RenderSession;
  readonly cancellation?: { dispose(): void };
  readonly signal?: AbortSignal;
  readonly onAbortSignal?: () => void;
  readonly flushCache?: boolean;
}

export async function finalizePipelineLifecycle(params: PipelineFinalizationParams): Promise<void> {
  if (params.flushCache && params.renderCache) {
    await params.renderCache.flushIndexes();
  }
  if (!params.noCache) {
    const quota = await collectFrameCacheGarbage({ cacheDir: params.cacheDir });
    if (quota.removedObjects > 0) params.reporter.reportWarning(`[CC7108] ${formatCacheGcResult(quota)}`);
  }
  await params.renderCache?.close();
  await params.checkpointManager.clear();
  params.renderSession?.dispose();
  params.mediaCache?.close();
  params.cancellation?.dispose();
  if (params.signal && params.onAbortSignal) {
    params.signal.removeEventListener("abort", params.onAbortSignal);
  }
}

export async function initializePipelineRun(params: {
  readonly prep: PreparedPipeline;
  readonly options: import("./types.js").RenderOptions;
  readonly registry: PluginRegistry;
}): Promise<{
  readonly reporter: ProgressReporter;
  readonly renderCache: RenderCache;
  readonly mediaCache: MediaCache;
  readonly checkpointManager: CheckpointManager;
  readonly resumedFrames: Set<number>;
  readonly renderSession: RenderSession;
  readonly processedComposition: Composition;
  readonly warningHook: (message: string, stage: string) => void;
}> {
  const { prep, options, registry } = params;
  const silent = options.silent === true;
  const warningHook = (message: string, stage: string): void => {
    void registry.runHook("onWarning", { message, stage });
  };
  const { renderCache, mediaCache } = await initializePipelineCaches(options.cacheDir);
  if (options.verbose === true && !silent) {
    process.stderr.write(`[CC7106] cache identity ${prep.compositionHash} (cache format ${prep.canonicalCache.cacheFormat}, cinecode ${prep.canonicalCache.frameworkVersion})\n`);
    process.stderr.write(`[CC7107] cache identity inputs: ${canonicalJsonString(prep.canonicalCache.identityInputs)}\n`);
  }
  const reporter = createProgressReporter({ totalFrames: prep.totalFrames, onProgress: options.onProgress, silent, terminal: options.terminalProgress, onWarning: warningHook });
  reporter.reportStart();
  const { checkpointManager, resumedFrames } = await setupCheckpointResume({
    cacheDir: options.cacheDir,
    compositionId: options.composition.name,
    compositionHash: prep.compositionHash,
    totalFrames: prep.totalFrames,
    fromFrame: prep.effectiveFromFrame,
    toFrame: prep.effectiveToFrame,
    checkpointInterval: options.checkpointInterval,
    resume: options.resume,
    fresh: options.fresh,
    silent,
    reporter,
  });
  reporter.setStage("preparing");
  const renderSession = createSession({
    mediaCache,
    assetDigests: prep.mediaDigests,
    rootDir: options.projectRoot,
    mediaDir: options.mediaDir,
    deterministic: options.deterministic,
  });
  const processedComposition = await preprocessCompositionMedia(options.composition, options.cacheDir, options.burnSubtitles);
  return { reporter, renderCache, mediaCache, checkpointManager, resumedFrames, renderSession, processedComposition, warningHook };
}

export async function handlePipelineRenderFailure(params: {
  readonly error: unknown;
  readonly renderSession: RenderSession;
  readonly mediaCache?: MediaCache;
  readonly aborting: Promise<void> | null;
  readonly pendingChunkCallbacks: ReadonlySet<Promise<void>>;
  readonly renderCache: RenderCache;
  readonly getWorkerManager: () => FrameManager | null;
  readonly getDecodeService: () => SharedDecodeService | null;
  readonly cancellation: { dispose(): void };
  readonly signal?: AbortSignal;
  readonly onAbortSignal: () => void;
  readonly checkpointManager: CheckpointManager;
  readonly cleanup: () => Promise<void>;
  readonly reporter: ProgressReporter;
  readonly compositionName: string;
  readonly registry: PluginRegistry;
}): Promise<never> {
  params.renderSession.dispose();
  params.mediaCache?.close();
  if (params.aborting) await params.aborting;
  await Promise.allSettled([...params.pendingChunkCallbacks]);
  await params.renderCache.flushIndexes().catch(() => undefined);
  await params.renderCache.close().catch(() => undefined);
  const activeWorkers = params.getWorkerManager();
  if (activeWorkers) await activeWorkers.terminate().catch(() => undefined);
  const activeDecode = params.getDecodeService();
  if (activeDecode) await activeDecode.dispose().catch(() => undefined);
  params.cancellation.dispose();
  params.signal?.removeEventListener("abort", params.onAbortSignal);
  await params.checkpointManager.flush().catch(() => undefined);
  await params.cleanup().catch((err) => {
    params.reporter.reportDegradation(err instanceof Error ? err.message : String(err), {
      code: ErrorCode.CC4009,
      what: "render cleanup failure swallowed",
      input: params.compositionName,
      instead: "the render failed before cleanup fully completed",
    });
  });
  const errObj = params.error instanceof Error ? params.error : new Error(String(params.error));
  params.reporter.reportError(errObj);
  await params.registry.runHook("onError", { error: errObj, context: "renderVideo" });
  throw params.error;
}

export interface PipelineTransportSetup {
  readonly tuning: ReturnType<typeof tuneConcurrency> | null;
  readonly workload: ReturnType<typeof analyzeWorkload>;
  readonly transportBudget: ReturnType<typeof resolveTransportBudget>;
  readonly frameBudget: ByteBudget;
  readonly resolvedConcurrency: number;
  readonly resolvedChunkSize: number;
  readonly inProcess: boolean;
  readonly chunks: FrameChunk[];
}

export function resolvePipelineTransportSetup(input: {
  readonly processedComposition: Composition;
  readonly compositionWidth: number;
  readonly compositionHeight: number;
  readonly totalFrames: number;
  readonly effectiveFromFrame: number;
  readonly backendKind: "software" | "hardware";
  readonly concurrency: number | "auto";
  readonly chunkSize: number;
  readonly memoryBudgetMb?: number;
  readonly bitDepth?: RenderBitDepth;
}): PipelineTransportSetup {
  const rawCores = typeof availableParallelism === "function" ? availableParallelism() : cpus().length;
  const encoderThreads = resolveEncoderThreads(rawCores, input.backendKind);
  const desktopHeadroom = rawCores > 2 ? rawCores - 1 : rawCores;
  const autoCoreBudget = rawCores > 2 ? Math.max(1, Math.min(desktopHeadroom, rawCores - encoderThreads)) : desktopHeadroom;
  const workload = analyzeWorkload(input.processedComposition);
  const tuning = input.concurrency === "auto"
    ? tuneConcurrency(workload, {
        cpuCount: autoCoreBudget,
        freeMemBytes: freemem(),
        memoryBudgetMb: input.memoryBudgetMb,
        bitDepth: input.bitDepth,
        width: input.compositionWidth,
        height: input.compositionHeight,
      })
    : null;
  const tunedConcurrency = tuning?.concurrency ?? (input.concurrency === "auto" ? autoCoreBudget : input.concurrency);
  const transportBudget = resolveTransportBudget({
    width: input.compositionWidth,
    height: input.compositionHeight,
    frameCount: input.totalFrames,
    concurrency: tunedConcurrency,
    chunkSize: input.chunkSize,
    maxBytes: input.memoryBudgetMb === undefined ? undefined : input.memoryBudgetMb * 1024 * 1024,
    bitDepth: input.bitDepth,
    backend: input.backendKind,
  });
  const baseChunks = createChunks(input.totalFrames, transportBudget.plan.chunkSize);
  const chunks: FrameChunk[] = baseChunks.map((chunk) => ({
    ...chunk,
    startFrame: chunk.startFrame + input.effectiveFromFrame,
    endFrame: chunk.endFrame + input.effectiveFromFrame,
    frames: chunk.frames.map((f) => f + input.effectiveFromFrame),
    identity: createChunkIdentity(chunk.identity.chunkIndex, chunk.identity.partIndex, chunk.startFrame + input.effectiveFromFrame, chunk.endFrame + input.effectiveFromFrame),
  }));
  return {
    tuning,
    workload,
    transportBudget,
    frameBudget: new ByteBudget(transportBudget.totalBytes),
    resolvedConcurrency: transportBudget.plan.workerCount,
    resolvedChunkSize: transportBudget.plan.chunkSize,
    inProcess: transportBudget.plan.inProcess,
    chunks,
  };
}

export async function cleanupPipelineArtifacts(
  activeSinkRef: FrameSink | null,
  tempVideoPath: string,
  outputPath: string,
): Promise<void> {
  await activeSinkRef?.cancel?.().catch(() => undefined);
  await Promise.all([rm(tempVideoPath, { force: true }), rm(outputPath + ".partial", { force: true })]).catch(() => undefined);
}

export async function executePipelineAbort(params: {
  readonly getWorkerManager: () => FrameManager | null;
  readonly getDecodeService: () => SharedDecodeService | null;
  readonly cleanup: () => Promise<void>;
  readonly pendingChunkCallbacks: ReadonlySet<Promise<void>>;
  readonly renderCache: RenderCache;
  readonly checkpointManager: CheckpointManager;
  readonly registry: PluginRegistry;
}): Promise<void> {
  const wm = params.getWorkerManager();
  if (wm) await wm.terminate().catch(() => undefined);
  const ds = params.getDecodeService();
  if (ds) {
    await ds.cancel().catch(() => undefined);
    await ds.dispose().catch(() => undefined);
  }
  await params.cleanup();
  await Promise.allSettled([...params.pendingChunkCallbacks]);
  await params.renderCache.flushIndexes();
  await params.checkpointManager.flush().catch(() => undefined);
  await cleanupTemp();
  await params.registry.runHook("onError", { error: createError(ErrorCode.CC4003), context: "cancelled" }).catch(() => undefined);
}
