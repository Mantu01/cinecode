import type { RenderFormat } from "../core/types/index.js";
import {
  cleanupPipelineArtifacts,
  executePipelineAbort,
  finalizePipelineLifecycle,
  handlePipelineRenderFailure,
  initializePipelineRun,
  resolvePipelineTransportSetup,
} from "./lifecycle.js";
import type { FrameManager } from "./workers.js";
import type { SharedDecodeService } from "../media/decode-service.js";
import { createProgressReporter } from "./progress.js";
import { type FrameSink } from "./sinks.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { getPluginRegistry } from "../plugin/registry.js";
import { createExtensionDescriptor } from "../plugin/descriptor.js";
import { resetFrameTransportStats } from "./frame-format.js";
import type { RenderOptions, RenderResult, RenderJob } from "./types.js";
import { executeFrameProducer } from "./producer.js";
import { preparePipeline } from "./prep.js";
import { createVideoSinkFactory, executeStreamPipeline } from "./stream.js";
import { executeNonStreamStrategy } from "./nonstream.js";
import { createCancellationController } from "./lifecycle-utils.js";
import { createRenderJob as createPipelineJob } from "./producer-helpers.js";

export * from "./types.js";
export * from "./exports.js";
export { FrameQueue } from "./frame-queue.js";
export { muxError } from "./audio.js";

export async function renderVideo(options: RenderOptions): Promise<RenderResult> {
  resetFrameTransportStats();
  const startTime = Date.now();
  const {
    composition,
    outputPath,
    cacheDir,
    chunkSize,
    overwrite,
    fresh,
    onProgress,
    silent = false,
    memoryBudgetMb,
  } = options;

  const registry = getPluginRegistry();
  const extensionDescriptor = createExtensionDescriptor(registry);
  const prep = await preparePipeline(options, registry);
  const {
    plan,
    resolvedEncoding,
    format,
    alpha,
    muxPlan,
    colorTransform,
    renderConversion,
    totalFrames,
    effectiveFromFrame,
    compositionHash,
    noCache,
  } = prep;

  const {
    reporter,
    renderCache,
    mediaCache,
    checkpointManager,
    resumedFrames,
    renderSession,
    processedComposition,
    warningHook,
  } = await initializePipelineRun({ prep, options, registry });

  const canResume = !fresh && !noCache && resumedFrames.size > 0;
  if (canResume) reporter.setStage("rendering");

  const {
    tuning,
    workload,
    transportBudget,
    frameBudget,
    resolvedConcurrency,
    resolvedChunkSize,
    inProcess,
    chunks,
  } = resolvePipelineTransportSetup({
    processedComposition,
    compositionWidth: composition.width,
    compositionHeight: composition.height,
    totalFrames,
    effectiveFromFrame,
    backendKind: resolvedEncoding.backend === "software" ? "software" : "hardware",
    concurrency: options.concurrency,
    chunkSize,
    memoryBudgetMb,
    bitDepth: options.bitDepth,
  });

  let cacheReuseFrames = 0;
  const pendingChunkCallbacks = new Set<Promise<void>>();
  let cancelled = false;
  let finalBudgetStats: RenderResult["budgetStats"] = undefined;
  let failedFrames = 0;

  const tempExtension = ".tmp" + (plan.extension || "." + format);
  const tempVideoPath = outputPath + tempExtension;
  const twoPass = options.twoPass === true;

  await registry.runHook("onResolutionChange", { width: processedComposition.width, height: processedComposition.height, fps: processedComposition.fps });
  await registry.runHook("beforeRender", { composition: processedComposition, totalFrames });

  let lastProgressHookFrame = -1;
  const fireProgressHook = async (frame: number): Promise<void> => {
    if (frame - lastProgressHookFrame < 30 && frame < totalFrames) return;
    lastProgressHookFrame = frame;
    await registry.runHook("onProgress", { currentFrame: frame, totalFrames, elapsedMs: Date.now() - startTime, etaMs: undefined });
  };

  let activeSinkRef: FrameSink | null = null;
  const cleanup = () => cleanupPipelineArtifacts(activeSinkRef, tempVideoPath, outputPath);

  let workerManagerRef: FrameManager | null = null;
  let decodeServiceRef: SharedDecodeService | null = null;
  let aborting: Promise<void> | null = null;

  const abort = (): Promise<void> => {
    if (aborting) return aborting;
    cancelled = true;
    aborting = executePipelineAbort({
      getWorkerManager: () => workerManagerRef,
      getDecodeService: () => decodeServiceRef,
      cleanup,
      pendingChunkCallbacks,
      renderCache,
      checkpointManager,
      registry,
    });
    return aborting;
  };

  const onAbortSignal = (): void => { void abort(); };
  options.signal?.addEventListener("abort", onAbortSignal, { once: true });
  if (options.signal?.aborted === true) {
    await abort();
    throw createError(ErrorCode.CC4003);
  }

  const cancellation = createCancellationController({
    onCancel: async (sig) => {
      await abort();
      if (!silent) process.stderr.write(`[CC4005] received ${sig}: checkpoint persisted and temporary files removed\n`);
    },
  });
  cancellation.install();

  try {
    await registry.runHook("beforeEncode", { composition: processedComposition, outputPath, format: (options.format ?? format) as RenderFormat, totalFrames, encoderArgs: [] });
  } catch (err) {
    reporter.reportDegradation(err instanceof Error ? err.message : String(err), {
      code: ErrorCode.CC4009,
      what: "encoder-hook failure swallowed before encode",
      input: processedComposition.name,
      instead: "the render continues without running the before-encode hook",
    });
  }
  const encodeStarted = Date.now();

  const createVideoSink = createVideoSinkFactory({
    composition,
    resolvedEncoding,
    options,
    alpha,
    cacheDir,
    overwrite,
    reporter,
    processedComposition,
    encoderThreads: transportBudget.plan.encoderThreads,
  });

  const runProducer = async (sink: FrameSink, isPass2 = false) => {
    return executeFrameProducer(
      {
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
        noCache,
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
        onProgress,
        silent,
        warningHook,
        fireProgressHook,
        cleanup,
        isCancelled: () => cancelled || options.signal?.aborted === true,
        registerPendingCallback: (p) => pendingChunkCallbacks.add(p),
        unregisterPendingCallback: (p) => pendingChunkCallbacks.delete(p),
        setWorkerManagerRef: (m) => { workerManagerRef = m; },
        setDecodeServiceRef: (s) => { decodeServiceRef = s; },
        setActiveSinkRef: (s) => { activeSinkRef = s; },
        setFinalBudgetStats: (s) => { finalBudgetStats = s; },
        setFailedFrameCount: (c) => { failedFrames = c; },
        addCacheReuseFrames: (c) => { cacheReuseFrames += c; },
        createReporter: () => createProgressReporter({ totalFrames, onProgress, silent, terminal: options.terminalProgress, onWarning: warningHook }),
      },
      sink,
      isPass2,
    );
  };

  try {
    if (plan.strategy !== "stream") {
      return await executeNonStreamStrategy({
        plan,
        format,
        options,
        processedComposition,
        composition,
        outputPath,
        cacheDir,
        totalFrames,
        effectiveFromFrame,
        overwrite,
        noCache,
        startTime,
        renderConversion,
        mediaCache,
        renderCache,
        checkpointManager,
        registry,
        reporter,
        renderSession,
        cancellation,
        onAbortSignal,
        getCacheReuseFrames: () => cacheReuseFrames,
        getFailedFrames: () => failedFrames,
        getFinalBudgetStats: () => finalBudgetStats,
        runProducer,
      });
    }

  const streamResult = await executeStreamPipeline({
    options,
    processedComposition,
    composition,
    cacheDir,
    outputPath,
    tempVideoPath,
    planExtension: plan.extension,
    twoPass,
    encodeStarted,
    totalFrames,
    renderConversion,
    mediaCache,
    muxPlan,
    format,
    registry,
    reporter,
    createVideoSink,
    runProducer,
    startTime,
    cacheReuseFrames,
    getCacheReuseFrames: () => cacheReuseFrames,
    resetCacheReuseFrames: () => { cacheReuseFrames = 0; },
    getFinalBudgetStats: () => finalBudgetStats,
    resolvedEncoding,
    encoderThreads: transportBudget.plan.encoderThreads,
  });

    await registry.runHook("afterRender", { composition: processedComposition, outputPath, totalFrames, durationMs: Date.now() - startTime });
    await finalizePipelineLifecycle({
      cacheDir,
      noCache,
      renderCache,
      mediaCache,
      checkpointManager,
      reporter,
      renderSession,
      cancellation,
      signal: options.signal,
      onAbortSignal,
      flushCache: true,
    });

    return { ...streamResult, failedFrames };
  } catch (error) {
    return handlePipelineRenderFailure({
      error,
      renderSession,
      mediaCache,
      aborting,
      pendingChunkCallbacks,
      renderCache,
      getWorkerManager: () => workerManagerRef,
      getDecodeService: () => decodeServiceRef,
      cancellation,
      signal: options.signal,
      onAbortSignal,
      checkpointManager,
      cleanup,
      reporter,
      compositionName: processedComposition.name,
      registry,
    });
  }
}

export function createRenderJob(options: RenderOptions): RenderJob {
  return createPipelineJob(options, renderVideo);
}
