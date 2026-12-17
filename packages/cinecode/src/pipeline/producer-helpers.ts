import type { Composition } from "../core/types/index.js";
import type { compositionConversion } from "../core/time/index.js";
import { frameToSeconds } from "../core/time/index.js";
import { createError, ErrorCode } from "../errors/index.js";
import type { SharedDecodeService } from "../media/decode-service.js";
import type { MediaCache } from "../media/cache.js";
import type { PluginRegistry } from "../plugin/registry.js";
import type { ExtensionDescriptor } from "../plugin/descriptor.js";
import type { ColorTransform } from "../renderer/color/profiles.js";
import { rendererStats } from "../renderer/engine.js";
import { AdaptiveConcurrencyTuner } from "./scheduler.js";
import type { FrameChunk, FrameManager } from "./workers.js";
import type { FrameSink } from "./sinks.js";
import type { RenderOptions, RenderResult } from "./types.js";
import type { RenderCache } from "./cache.js";
import type { CheckpointManager } from "./checkpoint.js";
import type { ProgressHandler, ProgressReporter } from "./progress.js";
import { getFrameTransportStats } from "./frame-format.js";
import { formatBytes, type ByteBudget, type TransportBudget } from "./memory.js";

export class WaiterQueue {
  private readonly waiters: Array<() => void> = [];

  get pending(): number {
    return this.waiters.length;
  }

  wait(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  notifyOne(): void {
    this.waiters.shift()?.();
  }

  notifyAll(): void {
    while (this.waiters.length > 0) this.waiters.shift()?.();
  }
}

export interface AdaptiveDispatchOptions {
  readonly initialConcurrency: number;
  readonly memoryBudgetMb?: number;
  readonly totalBudgetBytes: number;
  readonly targetFrameMs?: number;
}

export class AdaptiveDispatchController {
  private readonly tuner: AdaptiveConcurrencyTuner;
  private readonly baselineRss: number;
  private readonly budgetBytes: number;
  private readonly maxWorkers: number;

  constructor(options: AdaptiveDispatchOptions) {
    this.maxWorkers = Math.max(1, options.initialConcurrency);
    this.tuner = new AdaptiveConcurrencyTuner({
      initialWorkers: this.maxWorkers,
      minWorkers: 1,
      maxWorkers: this.maxWorkers,
      targetFrameMs: options.targetFrameMs ?? 33.3,
    });
    this.baselineRss = process.memoryUsage().rss;
    this.budgetBytes =
      options.memoryBudgetMb !== undefined && options.memoryBudgetMb > 0
        ? options.memoryBudgetMb * 1024 * 1024
        : options.totalBudgetBytes;
  }

  recordChunkTiming(durationMs: number, frameCount: number): number {
    if (frameCount <= 0 || durationMs < 0) return this.tuner.currentWorkers;
    return this.tuner.recordFrameTime(durationMs / frameCount);
  }

  allowedConcurrency(rssBytes: number = process.memoryUsage().rss): number {
    const rssGrowth = Math.max(0, rssBytes - this.baselineRss);
    let limit = this.tuner.currentWorkers;
    if (this.budgetBytes > 0) {
      const ratio = rssGrowth / this.budgetBytes;
      if (ratio >= 0.95) limit = 1;
      else if (ratio >= 0.8) limit = Math.max(1, Math.min(limit, Math.ceil(this.maxWorkers * 0.5)));
    }
    return Math.max(1, Math.min(this.maxWorkers, limit));
  }
}

export function createRenderJob(
  options: RenderOptions,
  executor: (opts: RenderOptions) => Promise<RenderResult>,
): { promise: Promise<RenderResult>; cancel: () => Promise<void>; on: (event: string, handler: ProgressHandler) => void; off: (event: string, handler: ProgressHandler) => void } {
  const controller = new AbortController();
  const handlers = new Map<string, Set<ProgressHandler>>();
  const jobPromise = (async () =>
    executor({
      ...options,
      signal: options.signal ?? controller.signal,
      onProgress: (event) => {
        for (const handler of handlers.get(event.type) ?? []) handler(event);
        if (event.type !== "progress") {
          for (const handler of handlers.get("progress") ?? []) handler(event);
        }
      },
    }))();
  return {
    promise: jobPromise,
    async cancel() {
      if (!controller.signal.aborted) controller.abort();
      await jobPromise.catch(() => undefined);
    },
    on(event: string, handler: ProgressHandler) {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event)!.add(handler);
    },
    off(event: string, handler: ProgressHandler) {
      handlers.get(event)?.delete(handler);
    },
  };
}

export interface FrameProducerContext {
  readonly composition: Composition;
  readonly processedComposition: Composition;
  readonly totalFrames: number;
  readonly effectiveFromFrame: number;
  readonly chunks: FrameChunk[];
  readonly frameBudget: ByteBudget;
  readonly transportBudget: TransportBudget;
  readonly mediaCache: MediaCache;
  readonly renderCache: RenderCache;
  readonly checkpointManager: CheckpointManager;
  readonly resumedFrames: Set<number>;
  readonly compositionHash: string;
  readonly noCache: boolean;
  readonly canResume: boolean;
  readonly colorTransform: ColorTransform | null;
  readonly renderConversion: ReturnType<typeof compositionConversion>;
  readonly registry: PluginRegistry;
  readonly options: RenderOptions;
  readonly tuning: { reason: string } | null;
  readonly workload: { classification: string };
  readonly resolvedConcurrency: number;
  readonly resolvedChunkSize: number;
  readonly inProcess: boolean;
  readonly alpha: boolean;
  readonly extensionDescriptor: ExtensionDescriptor;
  readonly onProgress?: ProgressHandler;
  readonly silent: boolean;
  readonly warningHook: (message: string, stage: string) => void;
  readonly fireProgressHook: (frame: number) => Promise<void>;
  readonly cleanup: () => Promise<void>;
  readonly isCancelled: () => boolean;
  readonly registerPendingCallback: (p: Promise<void>) => void;
  readonly unregisterPendingCallback: (p: Promise<void>) => void;
  readonly setWorkerManagerRef: (m: FrameManager | null) => void;
  readonly setDecodeServiceRef: (s: SharedDecodeService | null) => void;
  readonly setActiveSinkRef: (s: FrameSink | null) => void;
  readonly setFinalBudgetStats: (stats: RenderResult["budgetStats"]) => void;
  readonly setFailedFrameCount: (count: number) => void;
  readonly addCacheReuseFrames: (count: number) => void;
  readonly createReporter: () => ProgressReporter;
}

export function emitVerbosePipelineStats(params: {
  readonly decodeService: SharedDecodeService;
  readonly workerManager: FrameManager;
  readonly inProcess: boolean;
  readonly resolvedChunkSize: number;
  readonly peakBytes: number;
  readonly waitCount: number;
  readonly waitDurationMs: number;
}): void {
  const { decodeService, workerManager, inProcess, resolvedChunkSize, peakBytes, waitCount, waitDurationMs } = params;
  const startup = workerManager.getStartupMeasurement();
  const throughput = workerManager.getThroughput();
  const decodeStats = decodeService.getStats();
  process.stderr.write(
    `[CC7104] shared decode: ${decodeStats.decodeCount} decodes (${decodeStats.framesDecoded} frames), ${decodeStats.memoryHits} mem hits, ${decodeStats.diskHits} disk hits, ${decodeStats.spillCount} spills, ${decodeStats.evictionCount} evictions\n`,
  );
  process.stderr.write(
    `[CC7103] pool: ${inProcess ? "in-process (no workers)" : `${startup.workers} worker(s)`}, chunk ${resolvedChunkSize}, ${startup.startupMs}ms startup, ${throughput.fps.toFixed(1)} frames/s\n`,
  );
  const transport = getFrameTransportStats();
  process.stderr.write(
    `[CC7101] frame transport: ${transport.framesProduced} produced, ${transport.framesTransferred} transferred, ${transport.pixelCopies} pixel copies, budget peak ${formatBytes(peakBytes)} (${waitCount} wait(s), ${waitDurationMs}ms wait time)\n`,
  );
  const caches = rendererStats();
  const cacheBytes = caches.reduce((total, cache) => total + cache.bytes, 0);
  process.stderr.write(
    `[CC7102] renderer caches: ${caches.length} bounded cache(s), ${formatBytes(cacheBytes)} retained, ${caches.reduce((total, cache) => total + cache.evictions, 0)} eviction(s)\n`,
  );
}

export async function finalizeProcessedChunkFrames(params: {
  readonly framesToEncode: readonly { readonly index: number; readonly buffer: Buffer }[];
  readonly processedComposition: Composition;
  readonly totalFrames: number;
  readonly renderConversion: ReturnType<typeof compositionConversion>;
  readonly registry: PluginRegistry;
  readonly cachedGaps: ReadonlyMap<number, Buffer> | undefined;
  readonly targetChunkFrames?: readonly number[];
}): Promise<readonly { readonly index: number; readonly buffer: Buffer }[]> {
  const { framesToEncode, processedComposition, totalFrames, renderConversion, registry, cachedGaps, targetChunkFrames } = params;
  for (const frame of framesToEncode) {
    await registry.runHook("afterFrame", {
      composition: processedComposition,
      frame: frame.index,
      frameNumber: frame.index,
      totalFrames,
      timestamp: frameToSeconds(frame.index, renderConversion),
    });
  }
  if (!cachedGaps) return framesToEncode;
  const renderedByIndex = new Map(framesToEncode.map((frame) => [frame.index, frame.buffer]));
  const framesList = targetChunkFrames ?? framesToEncode.map((f) => f.index);
  return framesList.map((index) => {
    const cached = cachedGaps.get(index);
    if (cached) return { index, buffer: cached };
    const rendered = renderedByIndex.get(index);
    if (!rendered) {
      throw createError(ErrorCode.CC4010, { frame: index, reason: `Resume render returned no frame ${index}` });
    }
    return { index, buffer: rendered };
  });
}
