import { Worker } from "node:worker_threads";
import { availableParallelism, cpus } from "node:os";
import type { FontEntry } from "../core/types/index.js";
import { attachCacheChannel, type CacheProvider, type BatchCacheProvider } from "./cache-channel.js";
import type { FrameErrorPolicy } from "./frame-worker.js";
import { estimateFrameBytes } from "./memory.js";
import { SharedSlotPool } from "./slot-pool.js";
import { buildWorkerSpawnOptions } from "./worker-exec.js";
import { bootstrapWorker } from "./worker-lifecycle.js";

export interface WorkerSlotSizingInput {
  readonly width: number;
  readonly height: number;
  readonly bitDepth?: 8 | 10;
  readonly concurrency: number;
  readonly chunkSize?: number;
  readonly minSlotsRequired?: number;
  readonly maxChunkBytes?: number;
  readonly budgetLimitBytes?: number;
}

/** Computes shared slot pool size >= chunkSize * (concurrency + 1) bounded by memory. */
export function resolveWorkerSlotCount(input: WorkerSlotSizingInput): number {
  const frameBytes = Math.max(1, estimateFrameBytes(input.width, input.height, input.bitDepth ?? 8));
  const baseChunk = Math.max(1, input.chunkSize ?? 4, input.minSlotsRequired ?? 0);
  const desired = Math.max(4, baseChunk * Math.max(2, input.concurrency + 1));
  const capFromMaxChunk = input.maxChunkBytes !== undefined
    ? Math.max(baseChunk, Math.floor((input.maxChunkBytes * 2) / frameBytes))
    : 32;
  const maxByBudget = input.budgetLimitBytes !== undefined
    ? Math.max(1, Math.floor(input.budgetLimitBytes / (Math.max(1, input.concurrency) * frameBytes)))
    : Number.POSITIVE_INFINITY;
  const boundedDesired = Math.min(desired, Math.max(capFromMaxChunk, baseChunk * 2), 64);
  if (Number.isFinite(maxByBudget)) {
    return Math.max(Math.min(baseChunk, maxByBudget), Math.min(boundedDesired, maxByBudget));
  }
  return Math.max(baseChunk, boundedDesired);
}

export function resolveConcurrency(concurrency: number | "auto"): number {
  if (concurrency === "auto") {
    const cores = typeof availableParallelism === "function" ? availableParallelism() : cpus().length;
    return Math.max(1, cores > 2 ? cores - 1 : cores);
  }
  return Math.max(1, concurrency);
}

export interface SpawnWorkerPoolInput {
  readonly workerPath: string;
  readonly concurrency: number;
  readonly slotCount: number;
  readonly projectRoot: string;
  readonly mediaDir: string;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly bitDepth?: 8 | 10;
  readonly cacheProvider: CacheProvider;
  readonly batchCacheProvider?: BatchCacheProvider;
  readonly startup: number[];
  readonly payloadBase: {
    readonly compositionJson: string;
    readonly seed: number;
    readonly cacheDir: string;
    readonly errorPolicy: FrameErrorPolicy;
    readonly alpha: boolean;
    readonly motionBlur?: import("../core/types/index.js").MotionBlurSetting;
    readonly precision?: import("../core/types/index.js").RenderPrecision;
    readonly dither?: import("../core/types/index.js").DitherMode;
    readonly colorTransform?: { readonly from: import("../renderer/color/profiles.js").ColorSpace; readonly to: import("../renderer/color/profiles.js").ColorSpace };
    readonly fonts?: readonly FontEntry[];
    readonly crashOnFrame?: number;
    readonly plugins?: readonly import("./worker-types.js").PluginWorkerBootstrap[];
    readonly extensions?: import("../plugin/descriptor.js").ExtensionDescriptor;
    readonly binaries?: { readonly ffmpegPath?: string; readonly ffprobePath?: string };
    readonly verbose: boolean;
  };
  readonly onWorker: (worker: Worker, slotPool: SharedSlotPool, detachCache: () => void) => void;
  readonly onBootstrapMs: (ms: number) => void;
}

export async function spawnWorkerPool(input: SpawnWorkerPoolInput): Promise<void> {
  const bootstraps: Promise<void>[] = [];
  for (let i = 0; i < input.concurrency; i++) {
    const worker = new Worker(input.workerPath, buildWorkerSpawnOptions(input.projectRoot, input.mediaDir));
    const slotPool = new SharedSlotPool({
      width: input.frameWidth,
      height: input.frameHeight,
      slotCount: input.slotCount,
      shared: true,
      bytesPerPixel: input.bitDepth === 10 ? 8 : 4,
    });
    const detach = attachCacheChannel(worker, { single: input.cacheProvider, batch: input.batchCacheProvider });
    input.onWorker(worker, slotPool, detach);
    bootstraps.push(
      bootstrapWorker(
        worker,
        {
          ...input.payloadBase,
          frameWidth: input.frameWidth,
          frameHeight: input.frameHeight,
          bitDepth: input.bitDepth,
          projectRoot: input.projectRoot,
          mediaDir: input.mediaDir,
          slotPool: slotPool.getDescriptor(),
        },
        input.startup,
      ).then((ms) => {
        input.onBootstrapMs(ms);
      }),
    );
  }
  try {
    await Promise.all(bootstraps);
  } catch (error) {
    await Promise.allSettled(bootstraps);
    throw error;
  }
}
