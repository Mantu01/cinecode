import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { frameToSeconds } from "../core/time/index.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { FrameQueue } from "./frame-queue.js";
import { OrderedFrameFeed } from "./ordered-feed.js";
import { frameBytes as rawFrameBytes } from "./frame-format.js";
import { formatBytes, ByteBudget } from "./memory.js";
import { createSharedDecodeService } from "../media/decode-service.js";
import type { FrameSink } from "./strategy-sinks.js";
import type { EncoderResult } from "../encoder/index.js";
import { createPipelineWorkerManager } from "./pipeline-workers-setup.js";
import { handleChunkFailure } from "./pipeline-chunk-recovery.js";
import { frameAbortError, resolveFrameErrorPolicy } from "./frame-policy.js";
import { partitionChunksForRender } from "./pipeline-chunk-partition.js";
import { WaiterQueue } from "./waiter-queue.js";
import { AdaptiveDispatchController } from "./adaptive-dispatch.js";
import { emitVerbosePipelineStats, type FrameProducerContext } from "./producer-stats.js";

export type { FrameProducerContext };
export async function executeFrameProducer(
  ctx: FrameProducerContext,
  sink: FrameSink,
  isPass2 = false,
): Promise<EncoderResult> {
  const {
    composition,
    processedComposition,
    totalFrames,
    effectiveFromFrame,
    chunks,
    frameBudget,
    transportBudget,
    mediaCache,
    renderCache,
    checkpointManager,
    resumedFrames,
    compositionHash,
    canResume,
    colorTransform,
    renderConversion,
    registry,
    options,
    tuning,
    workload,
    resolvedConcurrency,
    resolvedChunkSize,
    inProcess,
    alpha,
    extensionDescriptor,
    silent,
    fireProgressHook,
    cleanup,
    isCancelled,
    registerPendingCallback,
    unregisterPendingCallback,
    setWorkerManagerRef,
    setDecodeServiceRef,
    setActiveSinkRef,
    setFinalBudgetStats,
    setFailedFrameCount,
    addCacheReuseFrames,
    createReporter,
  } = ctx;
  setActiveSinkRef(sink);
  let passCompletedFrames = 0;
  let failedFrameCount = 0;
  const drainWaiters = new WaiterQueue();
  const effectiveFrameErrorPolicy = resolveFrameErrorPolicy(options.frameErrorPolicy, {
    quality: options.quality,
    strict: options.strict,
  });
  const perFrameBytes = rawFrameBytes(composition.width, composition.height, options.bitDepth);
  const queueBudget = frameBudget.limitBytes >= transportBudget.chunkBytes + perFrameBytes
    ? frameBudget
    : new ByteBudget(perFrameBytes);
  const frameQueue = new FrameQueue(
    sink,
    queueBudget,
    perFrameBytes,
    options.encoderDelayMs ?? 0,
  );
  const reporter = createReporter();
  reporter.setStage("rendering");
  if (tuning && !silent) {
    reporter.reportWarning(
      `[CC7006] ${tuning.reason} (${workload.classification}, ${resolvedConcurrency} worker(s))`,
    );
  }
  if (options.verbose === true && !silent) {
    process.stderr.write(`[CC7100] render memory budget: ${transportBudget.description}\n`);
  }
  const decodeTempDir = join(options.cacheDir, "tmp", `decode-${randomUUID().slice(0, 8)}`);
  const decodeService = createSharedDecodeService({
    mediaCache,
    composition: processedComposition,
    tempDir: decodeTempDir,
    memoryBudgetBytes: Math.max(64 * 1024 * 1024, Math.floor(transportBudget.totalBytes * 0.4)),
    diskBudgetBytes: 1024 * 1024 * 1024,
    prefetchAhead: 8,
  });
  setDecodeServiceRef(decodeService);
  const dispatchThrottle = new AdaptiveDispatchController({
    initialConcurrency: resolvedConcurrency,
    memoryBudgetMb: options.memoryBudgetMb,
    totalBudgetBytes: transportBudget.totalBytes,
  });
  const chunkStartTimes = new Map<string, number>();
  const workerManager = createPipelineWorkerManager({
    inProcess,
    resolvedConcurrency,
    processedComposition,
    seed: options.seed,
    cacheDir: options.cacheDir,
    frameBudget,
    maxChunkBytes: transportBudget.chunkBytes,
    chunkSize: resolvedChunkSize,
    maxActiveWorkers: () => dispatchThrottle.allowedConcurrency(),
    mediaCache,
    fonts: options.fonts,
    projectRoot: options.projectRoot,
    mediaDir: options.mediaDir,
    frameErrorPolicy: effectiveFrameErrorPolicy,
    alpha,
    motionBlur: options.motionBlur,
    precision: options.precision,
    dither: options.dither,
    bitDepth: options.bitDepth,
    colorTransform: colorTransform && options.bitDepth !== 10 ? { from: colorTransform.from, to: colorTransform.to } : undefined,
    registry,
    extensionDescriptor,
    binaries: options.binaries,
    verbose: options.verbose === true,
    decodeService,
    onWarning: (msg) => reporter.reportWarning(msg),
  });
  setWorkerManagerRef(workerManager);
  const reorderBufferMaxBytes = Math.max(
    transportBudget.chunkBytes,
    Math.floor(transportBudget.totalBytes * 0.5),
  );
  const reorderBufferMaxChunks = Math.max(
    1,
    Math.floor(reorderBufferMaxBytes / transportBudget.chunkBytes),
  );
  if (options.verbose === true && !silent) {
    process.stderr.write(
      `[CC7105] streaming pipeline: reorder buffer bound ${reorderBufferMaxChunks} chunk(s) (${formatBytes(reorderBufferMaxBytes)})\n`,
    );
  }
  const rawFrameCacheEnabled = !options.noCache && (options.cacheFrames === true || options.resume === true);
  const { reusedByChunk, cachedGapsByChunk, chunksToRender } = await partitionChunksForRender({
    chunks,
    renderCache,
    compositionHash,
    noCache: !rawFrameCacheEnabled,
    fresh: options.fresh,
    canResume,
    resumedFrames,
  });
  const remainingBudget = Math.max(0, frameBudget.limitBytes - transportBudget.chunkBytes);
  const maxInFlight = Math.max(1, Math.min(transportBudget.maxQueuedFrames, Math.floor(remainingBudget / Math.max(1, perFrameBytes))));
  const orderedFeed = new OrderedFrameFeed({
    totalFrames,
    startFrame: effectiveFromFrame,
    maxInFlight,
    onFeedFrame: async ({ index, buffer }) => {
      if (isCancelled()) return;
      await frameQueue.enqueue({ index, buffer });
      passCompletedFrames++;
      if (isPass2) return;
      options.midiPlayer?.syncFrame(frameToSeconds(index, renderConversion));
      reporter.reportFrame(passCompletedFrames - 1);
      await fireProgressHook(passCompletedFrames);
    },
    onPartCompleted: (identity) => {
      workerManager.releaseChunk(identity);
      drainWaiters.notifyAll();
    },
  });
  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
    const reused = reusedByChunk.get(chunkIndex);
    if (reused) {
      await orderedFeed.pushBatch(reused, true);
      if (!isPass2) {
        addCacheReuseFrames(reused.length);
        for (const frame of reused) checkpointManager.markFrame(frame.index);
        await checkpointManager.flushIfNeeded();
        reporter.reportChunk(chunkIndex, reused.length);
      }
    }
  }
  let renderError: Error | null = null;
  const renderPromise = (async () => {
    if (chunksToRender.length === 0) return;
    try {
      await workerManager.processChunks(
        chunksToRender.map((c) => c.chunk),
        async (result) => {
          if (isCancelled()) return;
          let settleChunk!: () => void;
          const chunkGate = new Promise<void>((resolve) => {
            settleChunk = resolve;
          });
          registerPendingCallback(chunkGate);
          try {
            if (result.failures && result.failures.length > 0) {
              failedFrameCount += result.failures.length;
              reporter.reportWarning(
                `[CC4011] chunk ${result.chunkIndex}: ${result.failures.length} frame(s) failed; policy "${effectiveFrameErrorPolicy}" applied`,
              );
            }
            if (result.aborted) throw frameAbortError(result, effectiveFrameErrorPolicy);
            const framesToEncode = await handleChunkFailure({
              result,
              chunksToRender,
              workerManager,
              recovery: options.recovery,
              processedComposition,
              reporter,
            });
            for (const frame of framesToEncode) {
              await registry.runHook("afterFrame", {
                composition: processedComposition,
                frame: frame.index,
                frameNumber: frame.index,
                totalFrames,
                timestamp: frameToSeconds(frame.index, renderConversion),
              });
            }
            const cachedGaps = cachedGapsByChunk.get(result.chunkIndex);
            let orderedFrames = framesToEncode;
            if (cachedGaps) {
              const renderedByIndex = new Map(framesToEncode.map((frame) => [frame.index, frame.buffer]));
              const targetChunk = chunksToRender.find((c) => c.chunkIndex === result.chunkIndex)?.chunk;
              const framesList = targetChunk ? targetChunk.frames : framesToEncode.map((f) => f.index);
              orderedFrames = framesList.map((index) => {
                const cached = cachedGaps.get(index);
                if (cached) return { index, buffer: cached };
                const rendered = renderedByIndex.get(index);
                if (!rendered) throw new Error(`Resume render returned no frame ${index}`);
                return { index, buffer: rendered };
              });
            }

            const startedAt = chunkStartTimes.get(result.identity.id);
            if (startedAt !== undefined) {
              chunkStartTimes.delete(result.identity.id);
              dispatchThrottle.recordChunkTiming(Date.now() - startedAt, result.frames.length);
            }
            orderedFeed.registerPart(result.identity, orderedFrames.length);
            if (rawFrameCacheEnabled && !isCancelled()) {
              await renderCache.setChunk(compositionHash, result.chunkIndex, orderedFrames);
              await renderCache.flushIndexes();
            }
            await orderedFeed.pushBatch(orderedFrames, false, result.identity);
            if (inProcess) await orderedFeed.flush();
            for (const frame of orderedFrames) checkpointManager.markFrame(frame.index);
            if (rawFrameCacheEnabled) await checkpointManager.flush();
            else await checkpointManager.flushIfNeeded();
            reporter.reportChunk(result.chunkIndex, orderedFrames.length);
          } finally {
            unregisterPendingCallback(chunkGate);
            settleChunk();
          }
        },
        async (chunk) => {
          while (!isCancelled() && !workerManager.isTerminated() && orderedFeed.bufferedCount >= reorderBufferMaxChunks * resolvedChunkSize) {
            await drainWaiters.wait();
          }
          if (isCancelled() || workerManager.isTerminated()) return;
          chunkStartTimes.set(chunk.identity.id, Date.now());
          for (const frame of chunk.frames) {
            await registry.runHook("beforeFrame", {
              composition: processedComposition,
              frame,
              frameNumber: frame,
              totalFrames,
              timestamp: frameToSeconds(frame, renderConversion),
            });
          }
          const currentIndex = chunks.findIndex((c) => c.startFrame === chunk.startFrame);
          void currentIndex;
        },
      );
    } catch (err) {
      renderError = err instanceof Error ? err : new Error(String(err));
      reporter.reportDegradation(
        renderError?.message ?? String(err),
        {
          code: ErrorCode.CC4009,
          what: "worker-encode failure swallowed in background render loop",
          input: processedComposition.name,
          instead: "the render continues with the next chunk if possible",
        },
      );
    }
  })();

  if (!isCancelled()) {
    await renderPromise;
    drainWaiters.notifyAll();
    if (!isCancelled()) {
      if (renderError) throw renderError;
      await orderedFeed.flush();
      orderedFeed.finish();
    }
  } else {
    drainWaiters.notifyAll();
  }

  setFailedFrameCount(failedFrameCount);
  if (failedFrameCount > 0) {
    reporter.reportWarning(
      `[CC4011] ${failedFrameCount} frame(s) failed and were substituted under policy "${effectiveFrameErrorPolicy}"`,
    );
  }
  const peakBytes = frameBudget.peakBytes;
  const waitCount = frameBudget.waitCount;
  const waitDurationMs = frameBudget.waitDurationMs;
  const limitBytes = frameBudget.limitBytes;
  setFinalBudgetStats({ limitBytes, peakBytes, waitCount, waitDurationMs });
  await workerManager.terminate();
  await decodeService.dispose();
  if (options.verbose === true && !silent) {
    emitVerbosePipelineStats({
      decodeService,
      workerManager,
      inProcess,
      resolvedChunkSize,
      peakBytes,
      waitCount,
      waitDurationMs,
    });
  }
  frameBudget.reset();

  if (passCompletedFrames !== totalFrames && !isCancelled()) {
    throw createError(ErrorCode.CC4010, {
      frame: passCompletedFrames,
      reason: `Encoded frame count (${passCompletedFrames}) does not match expected window (${totalFrames})`,
    });
  }

  if (isCancelled()) {
    await cleanup();
    throw createError(ErrorCode.CC4003);
  }

  return frameQueue.close();
}
