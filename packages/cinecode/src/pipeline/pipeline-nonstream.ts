import { writeFile } from "node:fs/promises";
import type { Composition, RenderFormat } from "../core/types/index.js";
import type { OutputPlan } from "../core/output-plan.js";
import { createError, ErrorCode, type CinecodeError } from "../errors/codes.js";
import { withAtomicOutput } from "../encoder/output.js";
import { buildInteractiveStoryBundle } from "../encoder/story-bundler.js";
import { exportCompositionToSvg } from "../svg/exporter.js";
import { createMediaCache } from "../media/cache.js";
import { compositionConversion } from "../core/time/index.js";
import type { PluginRegistry } from "../plugin/registry.js";
import type { FrameSink } from "./strategy-sinks.js";
import { createStrategySink } from "./strategy-sinks.js";
import { collectFrameCacheGarbage, formatCacheGcResult } from "./cache-gc.js";
import type { RenderCache } from "./cache.js";
import type { CheckpointManager } from "./checkpoint.js";
import type { ProgressReporter } from "./progress.js";
import type { RenderSession } from "../renderer/engine.js";
import type { RenderOptions, RenderResult } from "./pipeline-types.js";
import { renderAudioOnly } from "./pipeline-audio-only.js";

export interface NonStreamExecutionParams {
  readonly plan: OutputPlan;
  readonly format: RenderFormat;
  readonly options: RenderOptions;
  readonly processedComposition: Composition;
  readonly composition: Composition;
  readonly outputPath: string;
  readonly cacheDir: string;
  readonly totalFrames: number;
  readonly effectiveFromFrame: number;
  readonly overwrite: boolean;
  readonly noCache: boolean;
  readonly startTime: number;
  readonly renderConversion: ReturnType<typeof compositionConversion>;
  readonly mediaCache: ReturnType<typeof createMediaCache>;
  readonly renderCache: RenderCache;
  readonly checkpointManager: CheckpointManager;
  readonly registry: PluginRegistry;
  readonly reporter: ProgressReporter;
  readonly renderSession: RenderSession;
  readonly cancellation: { dispose(): void };
  readonly onAbortSignal: () => void;
  readonly getCacheReuseFrames: () => number;
  readonly getFailedFrames: () => number;
  readonly getFinalBudgetStats: () => RenderResult["budgetStats"];
  readonly runProducer: (sink: FrameSink) => Promise<{ success: boolean; fileSize: number; error?: string }>;
}

/** Executes non-stream render strategies (audio, story, svg-vector, still, sequence, gif/apng, pdf). */
export async function executeNonStreamStrategy(params: NonStreamExecutionParams): Promise<RenderResult> {
  const {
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
  } = params;

  const finalizeLifecycle = async (): Promise<void> => {
    await checkpointManager.clear();
    renderSession.dispose();
    cancellation.dispose();
    options.signal?.removeEventListener("abort", onAbortSignal);
  };

  if (plan.strategy === "audio") {
    const result = await renderAudioOnly({
      composition,
      processedComposition,
      format: format === "mp3" || format === "flac" ? format : "wav",
      outputPath,
      cacheDir,
      totalFrames,
      overwrite,
      allowSilentAudio: options.allowSilentAudio,
      recovery: options.recovery,
      pcmBitDepth: options.pcmBitDepth,
      audioBitrateKbps: options.audioBitrateKbps,
      registry,
      reporter,
      renderConversion,
      mediaCache,
      startedAtMs: startTime,
    });
    await finalizeLifecycle();
    return result;
  }

  if (plan.strategy === "story") {
    reporter.setStage("encoding");
    const bundle = await buildInteractiveStoryBundle(processedComposition, {
      cacheDir,
      rootDir: options.projectRoot,
      mediaDir: options.mediaDir,
      seed: options.seed,
    });
    await withAtomicOutput(outputPath, async (staged) => {
      await writeFile(staged, bundle.html, "utf8");
    });
    const elapsed = Date.now() - startTime;
    const outputDuration = totalFrames / Math.max(1, composition.fps);
    reporter.reportDone(outputPath, outputDuration, bundle.bytes, 0);
    await registry.runHook("afterRender", {
      composition: processedComposition,
      outputPath,
      totalFrames,
      durationMs: elapsed,
    });
    await finalizeLifecycle();
    return {
      outputPath,
      duration: outputDuration,
      fileSize: bundle.bytes,
      timeTaken: elapsed,
      cacheReuse: 0,
      totalFrames,
      frames: bundle.frameCount,
      failedFrames: 0,
    };
  }

  if (plan.strategy === "svg-vector") {
    reporter.setStage("encoding");
    const svgResult = await exportCompositionToSvg(processedComposition, effectiveFromFrame, {
      optimize: true,
    });
    await withAtomicOutput(outputPath, async (staged) => {
      await writeFile(staged, svgResult.svg, "utf8");
    });
    const elapsed = Date.now() - startTime;
    const outputDuration = 1 / Math.max(1, composition.fps);
    reporter.reportDone(outputPath, outputDuration, svgResult.bytes, 0);
    await registry.runHook("afterRender", {
      composition: processedComposition,
      outputPath,
      totalFrames: 1,
      durationMs: elapsed,
    });
    await finalizeLifecycle();
    return {
      outputPath,
      duration: outputDuration,
      fileSize: svgResult.bytes,
      timeTaken: elapsed,
      cacheReuse: 0,
      totalFrames: 1,
      frames: 1,
      failedFrames: 0,
    };
  }

  const resolvedStillQuality =
    options.stillQuality ??
    (typeof options.quality === "number"
      ? options.quality
      : options.quality === "draft"
        ? 60
        : options.quality === "preview"
          ? 75
          : options.quality === "final"
            ? 92
            : options.quality === "lossless"
              ? 100
              : undefined);
  const strategySink = createStrategySink({
    plan,
    format: (options.format ?? format) as RenderFormat,
    outputPath,
    composition: processedComposition,
    overwrite,
    gifQuality: options.gifQuality,
    gifDither: options.gifDither,
    gifMaxFrames: options.gifMaxFrames,
    stillQuality: resolvedStillQuality,
    maxPages: options.maxPages,
  });
  if (!strategySink) throw createError(ErrorCode.CC4002, { details: `Unsupported strategy ${plan.strategy}` });
  const sinkResult = await params.runProducer(strategySink);
  reporter.setStage("encoding");
  if (!sinkResult.success) {
    const coded = (sinkResult as { errorObject?: CinecodeError }).errorObject;
    throw coded ?? createError(ErrorCode.CC4002, { details: sinkResult.error ?? "Encoding failed" });
  }
  const outputDuration = totalFrames / Math.max(1, composition.fps);
  const resultTimeTaken = Date.now() - startTime;
  const cacheReuseFrames = params.getCacheReuseFrames();
  const cacheReuse = totalFrames > 0 ? (cacheReuseFrames / totalFrames) * 100 : 0;
  reporter.reportDone(outputPath, outputDuration, sinkResult.fileSize, cacheReuse);
  await renderCache.flushIndexes();
  if (!noCache) {
    const quota = await collectFrameCacheGarbage({ cacheDir });
    if (quota.removedObjects > 0) reporter.reportWarning(`[CC7108] ${formatCacheGcResult(quota)}`);
  }
  await finalizeLifecycle();
  await registry.runHook("afterRender", {
    composition: processedComposition,
    outputPath,
    totalFrames,
    durationMs: resultTimeTaken,
  });
  return {
    outputPath,
    duration: outputDuration,
    fileSize: sinkResult.fileSize,
    timeTaken: resultTimeTaken,
    cacheReuse,
    totalFrames,
    frames: plan.strategy === "still" ? 1 : totalFrames,
    pages: plan.strategy === "document" ? Math.min(totalFrames, options.maxPages ?? totalFrames) : undefined,
    budgetStats: params.getFinalBudgetStats(),
    failedFrames: params.getFailedFrames(),
  };
}
