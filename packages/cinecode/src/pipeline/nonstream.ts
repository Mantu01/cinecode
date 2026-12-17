import type { PcmBitDepth } from "../audio/encode.js";
import type { Composition, RenderFormat } from "../core/types/index.js";
import type { OutputPlan } from "../core/output-plan.js";
import { stillScore } from "../core/quality.js";
import { createError, ErrorCode, type CinecodeError } from "../errors/codes.js";
import { emitAudio, emitPdf, emitStory, emitSvg, type AudioOnlyFormat } from "../formats/emit.js";
import { createMediaCache } from "../media/cache.js";
import { compositionConversion } from "../core/time/index.js";
import type { PluginRegistry } from "../plugin/registry.js";
import { processPipelineAudio } from "./audio.js";
import type { RecoveryPolicy } from "./recovery.js";
import type { FrameSink } from "./sinks.js";
import { createStrategySink } from "./sinks.js";
import type { RenderCache } from "./cache.js";
import { finalizePipelineLifecycle } from "./lifecycle.js";
import type { CheckpointManager } from "./checkpoint.js";
import type { ProgressReporter } from "./progress.js";
import type { RenderSession } from "../renderer/engine.js";
import type { RenderOptions, RenderResult } from "./types.js";

export { emitAudio, type AudioOnlyFormat };

export interface AudioBufferExportOptions {
  readonly format: AudioOnlyFormat;
  readonly overwrite?: boolean;
  readonly bitDepth?: PcmBitDepth;
  readonly bitrateKbps?: number;
}

export interface AudioBufferExportResult {
  readonly outputPath: string;
  readonly fileSize: number;
  readonly duration: number;
}

export interface AudioOnlyRenderOptions {
  readonly composition: Composition;
  readonly processedComposition?: Composition;
  readonly format: AudioOnlyFormat;
  readonly outputPath: string;
  readonly cacheDir: string;
  readonly totalFrames: number;
  readonly overwrite?: boolean;
  readonly allowSilentAudio?: boolean;
  readonly recovery?: RecoveryPolicy;
  readonly pcmBitDepth?: PcmBitDepth;
  readonly audioBitrateKbps?: number;
  readonly registry: PluginRegistry;
  readonly reporter: ProgressReporter;
  readonly renderConversion?: ReturnType<typeof compositionConversion>;
  readonly mediaCache?: ReturnType<typeof createMediaCache>;
  readonly startedAtMs?: number;
  readonly deterministic?: boolean;
}

/** Execute standalone audio preparation, mixing, loudness normalization, and file emission. */
export async function renderAudioOnly(options: AudioOnlyRenderOptions): Promise<RenderResult> {
  const startTime = options.startedAtMs ?? Date.now();
  const processed = options.processedComposition ?? options.composition;
  const conversion = options.renderConversion ?? compositionConversion(options.composition);
  let mediaCache = options.mediaCache;
  let ownsMediaCache = false;
  if (!mediaCache) {
    mediaCache = createMediaCache(`${options.cacheDir}/media`);
    await mediaCache.initialize();
    ownsMediaCache = true;
  }

  try {
    options.reporter.setStage("mixing-audio");
    const { mixResult, duration, audioStats } = await processPipelineAudio({
      composition: options.composition,
      processedComposition: processed,
      totalFrames: options.totalFrames,
      renderConversion: conversion,
      mediaCache,
      cacheDir: options.cacheDir,
      outputPath: options.outputPath,
      recovery: options.recovery,
      allowSilentAudio: options.allowSilentAudio,
      forceAudio: false,
      muxPlan: null,
      registry: options.registry,
      reporter: options.reporter,
      deterministic: options.deterministic,
    });

    options.reporter.setStage("encoding");
    const written = await emitAudio(mixResult.buffer, options.outputPath, {
      format: options.format,
      overwrite: options.overwrite,
      bitDepth: options.pcmBitDepth,
      bitrateKbps: options.audioBitrateKbps,
    });

    const elapsed = Date.now() - startTime;
    options.reporter.reportDone(options.outputPath, written.duration, written.fileSize, 0);
    await options.registry.runHook("afterRender", {
      composition: processed,
      outputPath: options.outputPath,
      totalFrames: 0,
      durationMs: elapsed,
    });

    return {
      outputPath: options.outputPath,
      duration,
      fileSize: written.fileSize,
      timeTaken: elapsed,
      cacheReuse: 0,
      totalFrames: 0,
      frames: 0,
      failedFrames: 0,
      audioStats,
    };
  } finally {
    if (ownsMediaCache) mediaCache.close();
  }
}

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

  const finalizeLifecycle = (flushCache = false): Promise<void> =>
    finalizePipelineLifecycle({
      cacheDir,
      noCache: flushCache ? noCache : true,
      renderCache,
      mediaCache,
      checkpointManager,
      reporter,
      renderSession,
      cancellation,
      signal: options.signal,
      onAbortSignal,
      flushCache,
    });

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
      deterministic: options.deterministic,
    });
    await finalizeLifecycle();
    return result;
  }

  if (plan.strategy === "story") {
    reporter.setStage("encoding");
    const bundle = await emitStory(processedComposition, outputPath, {
      cacheDir,
      rootDir: options.projectRoot,
      mediaDir: options.mediaDir,
      seed: options.seed,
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
    if (totalFrames <= 0) {
      throw createError(
        ErrorCode.CC4010,
        { frame: effectiveFromFrame, reason: `Composition "${processedComposition.name}" produced 0 frames to render as SVG` },
        { location: { file: outputPath }, fixHint: "Add at least one clip or set a positive duration." },
      );
    }
    reporter.setStage("encoding");
    const svgResult = await emitSvg(processedComposition, outputPath, effectiveFromFrame, {
      optimize: true,
      rootDir: options.projectRoot,
      mediaDir: options.mediaDir,
      sourceDir: options.sourceDir,
      session: renderSession,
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

  if (plan.strategy === "document") {
    if (totalFrames <= 0) {
      throw createError(
        ErrorCode.CC4010,
        { frame: effectiveFromFrame, reason: `Composition "${processedComposition.name}" produced 0 frames to render as PDF` },
        { location: { file: outputPath }, fixHint: "Add at least one clip or set a positive duration." },
      );
    }
    reporter.setStage("encoding");
    const pageCount = Math.min(totalFrames, options.maxPages ?? totalFrames);
    const frames = Array.from({ length: pageCount }, (_, i) => effectiveFromFrame + i);
    const pdfResult = await emitPdf(processedComposition, outputPath, {
      frames,
      width: processedComposition.width,
      height: processedComposition.height,
      title: processedComposition.name,
      session: renderSession,
      rootDir: options.projectRoot,
      mediaDir: options.mediaDir,
      sourceDir: options.sourceDir,
    });
    const elapsed = Date.now() - startTime;
    const outputDuration = pdfResult.pages / Math.max(1, composition.fps);
    reporter.reportDone(outputPath, outputDuration, pdfResult.buffer.length, 0);
    await registry.runHook("afterRender", {
      composition: processedComposition,
      outputPath,
      totalFrames: pdfResult.pages,
      durationMs: elapsed,
    });
    await finalizeLifecycle();
    return {
      outputPath,
      duration: outputDuration,
      fileSize: pdfResult.buffer.length,
      timeTaken: elapsed,
      cacheReuse: 0,
      totalFrames: pdfResult.pages,
      frames: pdfResult.pages,
      pages: pdfResult.pages,
      failedFrames: 0,
    };
  }

  const resolvedStillQuality = stillScore({
    stillQuality: options.stillQuality,
    quality: options.quality,
  });
  const strategySink = createStrategySink({
    plan,
    format: (options.format ?? format) as RenderFormat,
    outputPath,
    composition: processedComposition,
    overwrite,
    alpha: options.alpha,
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
  await finalizeLifecycle(true);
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
    pages: undefined,
    budgetStats: params.getFinalBudgetStats(),
    failedFrames: params.getFailedFrames(),
  };
}
