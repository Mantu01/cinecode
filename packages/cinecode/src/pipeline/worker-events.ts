import { availableParallelism, cpus } from "node:os";
import { Worker } from "node:worker_threads";
import type { FontEntry } from "../core/types/index.js";
import { createError, ErrorCode, isCinecodeError } from "../errors/codes.js";
import { attachCacheChannel, type BatchCacheProvider, type CacheProvider } from "./cache-channel.js";
import type { ChunkIdentity } from "./chunk-plan.js";
import type { FrameErrorPolicy } from "./frame-worker.js";
import { estimateFrameBytes } from "./memory.js";
import { SharedSlotPool } from "./slot-pool.js";
import type { ActiveWorker, TransportOutput } from "./worker-types.js";
import { deserializeWorkerError } from "./worker-errors.js";
import {
  bootstrapWorker,
  buildWorkerSpawnOptions,
  executeWorkQueue,
  normalizeWorkerResult,
  shutdownWorkerPool,
  type QueueRunnerHost,
  type ShutdownHost,
} from "./worker-runner.js";
export {
  bootstrapWorker,
  buildWorkerSpawnOptions,
  executeWorkQueue,
  normalizeWorkerResult,
  shutdownWorkerPool,
  type QueueRunnerHost,
  type ShutdownHost,
};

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
  const spawned: { worker: Worker; slotPool: SharedSlotPool; detach: () => void }[] = [];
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
    spawned.push({ worker, slotPool, detach });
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
    await Promise.allSettled(
      spawned.map(async ({ worker, slotPool, detach }) => {
        try {
          detach();
        } catch {
          // Note: handled: cleanup runs best-effort during failed pool bootstrap
        }
        slotPool.dispose();
        await worker.terminate().catch(() => undefined);
      }),
    );
    throw error;
  }
}

export interface WorkerSocketHost {
  readonly activeFor: (worker: Worker) => ActiveWorker | undefined;
  readonly removeActive: (worker: Worker) => ActiveWorker | undefined;
  readonly slotPoolFor?: (worker: Worker) => SharedSlotPool | undefined;
  readonly trackChunkSlots?: (chunkId: string, worker: Worker, slots: readonly number[]) => void;
  readonly dropReservation: (identity: ChunkIdentity, bytes: number) => void;
  readonly countFailure: () => void;
  readonly countTransfer: () => void;
  readonly isTerminated: () => boolean;
}

export function bindWorkerEvents(worker: Worker, host: WorkerSocketHost): void {
  worker.on("message", (output: TransportOutput) => {
    const msgType = output.type;
    if (msgType === "cache-request" || msgType === "cache-batch-request") return;
    const active = host.activeFor(worker);
    if (!active) return;

    if (msgType === "frame" && output.index !== undefined && output.slotIndex !== undefined) {
      const pool = host.slotPoolFor?.(worker);
      if (pool) {
        host.countTransfer();
        active.collectedSlots.push({
          index: output.index,
          slotIndex: output.slotIndex,
          buffer: pool.view(output.slotIndex),
        });
      }
      return;
    }

    if (msgType === "chunk-done") {
      if (output.aborted && output.serializedError && (!output.failures || output.failures.length === 0)) {
        host.countFailure();
        host.dropReservation(active.identity, active.estimatedBytes);
        active.internalReject(
          deserializeWorkerError(output.serializedError, {
            code: ErrorCode.CC4001,
            params: { frame: active.chunkIndex, source: "worker" },
          }),
        );
        return;
      }
      const slots = active.collectedSlots.map((s) => s.slotIndex);
      if (slots.length > 0) host.trackChunkSlots?.(active.identity.id, worker, slots);
      active.internalResolve({
        identity: active.identity,
        chunkIndex: active.identity.chunkIndex,
        frames: active.collectedSlots.map((s) => ({ index: s.index, buffer: s.buffer, slotIndex: s.slotIndex })),
        error: output.error,
        failures: output.failures,
        aborted: output.aborted,
        diagnostics: output.diagnostics,
        serializedError: output.serializedError,
      });
      return;
    }

    if (output.aborted && output.serializedError && (!output.failures || output.failures.length === 0)) {
      host.countFailure();
      host.dropReservation(active.identity, active.estimatedBytes);
      active.internalReject(
        deserializeWorkerError(output.serializedError, {
          code: ErrorCode.CC4001,
          params: { frame: active.chunkIndex, source: "worker" },
        }),
      );
      return;
    }

    active.internalResolve(
      normalizeWorkerResult(output, active.identity, host.countTransfer),
    );
  });

  worker.on("error", (error) => {
    host.countFailure();
    host.slotPoolFor?.(worker)?.releaseAll();
    const active = host.removeActive(worker);
    if (active) {
      host.dropReservation(active.identity, active.estimatedBytes);
      active.internalReject(
        isCinecodeError(error)
          ? error
          : createError(
              ErrorCode.CC4001,
              { frame: active.chunkIndex, source: "worker", reason: error.message },
              { cause: error },
            ),
      );
    }
  });

  worker.on("exit", (code) => {
    host.slotPoolFor?.(worker)?.releaseAll();
    const active = host.removeActive(worker);
    if (!active) return;
    host.dropReservation(active.identity, active.estimatedBytes);
    if (code !== 0 && !host.isTerminated()) {
      active.internalReject(
        createError(ErrorCode.CC4001, {
          frame: active.chunkIndex,
          source: "worker",
          reason: `Worker exited unexpectedly with code ${code}`,
        }),
      );
    } else {
      active.internalReject(createError(ErrorCode.CC4003, { details: "worker pool terminated" }));
    }
  });
}
