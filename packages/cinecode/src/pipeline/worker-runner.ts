import { Buffer } from "node:buffer";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Worker, WorkerOptions } from "node:worker_threads";
import type { Composition } from "../core/types/index.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { deserializeWorkerError, type SerializedWorkerError } from "./worker-errors.js";
import { frameFromTransfer } from "./frame-format.js";
import { estimateChunkBytes, estimateFrameBytes, formatBytes, type ByteBudget } from "./memory.js";
import { splitChunk } from "./chunk-plan.js";
import type { ActiveWorker, ChunkIdentity, FrameChunk, QueuedChunk, TransportOutput, WorkerResult } from "./worker-types.js";
import type { ChunkReservations } from "./worker-reservations.js";

export function resolveWorkerPreloadPath(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidate = resolve(here, "../loader/preload.js");
  return existsSync(candidate) ? candidate : null;
}

export function buildWorkerSpawnOptions(projectRoot: string, mediaDir: string): WorkerOptions {
  const resolvedRoot = resolve(projectRoot);
  const resolvedMedia = isAbsolute(mediaDir) ? resolve(mediaDir) : resolve(resolvedRoot, mediaDir);
  const preload = resolveWorkerPreloadPath();
  return {
    execArgv: preload ? ["--import", pathToFileURL(preload).href] : [],
    env: { ...process.env, CINECODE_PROJECT_ROOT: resolvedRoot, CINECODE_MEDIA_DIR: resolvedMedia },
  };
}

export function stripAudioForWorkers(composition: Composition): Composition {
  const tracks = composition.rootTimeline.tracks;
  const visualTracks = tracks.filter((t) => t.kind !== "audio");
  if (visualTracks.length === tracks.length) return composition;
  return {
    ...composition,
    rootTimeline: { ...composition.rootTimeline, tracks: visualTracks },
  };
}

export function normalizeWorkerResult(
  output: TransportOutput,
  identity: ChunkIdentity,
  onTransferred?: () => void,
): WorkerResult {
  return {
    ...output,
    identity,
    chunkIndex: identity.chunkIndex,
    frames: output.frames.map((frame) => {
      if ("buffer" in frame) return { index: frame.index, buffer: frame.buffer };
      if ("slotIndex" in frame) return { index: frame.index, buffer: Buffer.alloc(0), slotIndex: frame.slotIndex };
      onTransferred?.();
      return { index: frame.index, buffer: frameFromTransfer(frame.pixels, true) };
    }),
  };
}

export async function bootstrapWorker(
  worker: Worker,
  payload: Record<string, unknown>,
  startup: number[],
): Promise<number> {
  const started = Date.now();
  await new Promise<void>((resolvePromise, reject) => {
    let settled = false;
    const cleanup = (): void => {
      if (settled) return;
      settled = true;
      worker.off("message", onMessage);
      worker.off("exit", onExit);
      worker.off("error", onError);
    };
    const onMessage = (message: {
      type?: string;
      error?: string;
      serializedError?: SerializedWorkerError;
      startupMs?: number;
    }): void => {
      if (message.type !== "ready" && message.type !== "init-error") return;
      cleanup();
      if (message.type === "init-error") {
        reject(
          message.serializedError
            ? deserializeWorkerError(message.serializedError, {
                code: ErrorCode.CC4008,
                params: { path: "worker" },
              })
            : createError(ErrorCode.CC4008, { path: "worker", reason: message.error ?? "unknown" }),
        );
        return;
      }
      if (message.startupMs !== undefined) startup.push(message.startupMs);
      resolvePromise();
    };
    const onExit = (code: number): void => {
      cleanup();
      reject(createError(ErrorCode.CC4003, { details: `Worker terminated during bootstrap (exit code ${code})` }));
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    worker.on("message", onMessage);
    worker.once("exit", onExit);
    worker.once("error", onError);
    worker.postMessage({ type: "init", payload });
  });
  return Date.now() - started;
}

export function chunkBytes(
  chunk: FrameChunk,
  frameWidth: number,
  frameHeight: number,
  bitDepth: 8 | 10 = 8,
): number {
  return estimateChunkBytes(chunk.frames.length, frameWidth, frameHeight, 0, bitDepth);
}

export function chunkLimit(maxChunkBytes: number | undefined, budget: ByteBudget | undefined): number | undefined {
  if (maxChunkBytes === undefined) return budget?.limitBytes;
  return Math.min(maxChunkBytes, budget?.limitBytes ?? maxChunkBytes);
}

export function chunkBudgetError(bytes: number, limit: number): Error {
  return createError(ErrorCode.CC7005, {
    reason: `Render chunk needs ${formatBytes(bytes)} of frames, over the ${formatBytes(limit)} chunk budget. Reduce the chunk size or raise the render memory budget.`,
  });
}

export function assertChunkFits(bytes: number, limit: number | undefined): void {
  if (limit !== undefined && bytes > limit) {
    throw chunkBudgetError(bytes, limit);
  }
}

export function planChunks(
  chunks: readonly FrameChunk[],
  frameWidth: number,
  frameHeight: number,
  maxChunkBytes: number | undefined,
  budget: ByteBudget | undefined,
  bitDepth: 8 | 10 = 8,
  maxSlotFrames?: number,
): FrameChunk[] {
  const limit = chunkLimit(maxChunkBytes, budget);
  const planned: FrameChunk[] = [];
  for (const chunk of chunks) {
    const bytes = chunkBytes(chunk, frameWidth, frameHeight, bitDepth);
    const frameSize = Math.max(1, estimateFrameBytes(frameWidth, frameHeight, bitDepth));
    const maxByBytes = limit !== undefined ? Math.max(1, Math.floor(limit / frameSize)) : chunk.frames.length;
    const maxBySlots = maxSlotFrames !== undefined && maxSlotFrames > 0 ? maxSlotFrames : chunk.frames.length;
    const maxFrames = Math.max(1, Math.min(maxByBytes, maxBySlots));
    if (((limit !== undefined && bytes > limit) || chunk.frames.length > maxFrames) && chunk.frames.length > 1) {
      planned.push(...splitChunk(chunk, maxFrames));
    } else {
      planned.push(chunk);
    }
  }
  return planned;
}

export interface ShutdownHost {
  readonly cacheChannelCleanups: (() => void)[];
  readonly takeActive: () => ActiveWorker[];
  readonly releaseReservations: () => void;
  readonly takeQueue: () => QueuedChunk[];
  readonly notifyBudget: () => void;
  readonly takeWorkers: () => Worker[];
}

export async function shutdownWorkerPool(host: ShutdownHost): Promise<void> {
  for (const detach of host.cacheChannelCleanups) {
    try {
      detach();
    } catch {
      // Note: cleanup handlers run best-effort during pool termination
    }
  }
  host.cacheChannelCleanups.length = 0;

  for (const entry of host.takeActive()) {
    entry.reject(createError(ErrorCode.CC4003, { details: "worker pool terminated" }));
    entry.internalReject(createError(ErrorCode.CC4003, { details: "worker pool terminated" }));
  }
  host.releaseReservations();

  for (const item of host.takeQueue()) {
    item.reject(createError(ErrorCode.CC4003, { details: "worker pool terminated" }));
  }
  host.notifyBudget();

  const workers = host.takeWorkers();
  for (const worker of workers) {
    try {
      worker.postMessage({ type: "shutdown" });
    } catch {
      // Note: worker port may already be closed before termination
    }
  }
  await Promise.all(workers.map((worker) => worker.terminate()));
}

export interface QueueRunnerHost {
  readonly workers: Worker[];
  readonly activeWorkers: ActiveWorker[];
  readonly workQueue: QueuedChunk[];
  readonly reservations: ChunkReservations;
  readonly isTerminated: () => boolean;
  readonly beforeChunk: (hook: QueuedChunk["onBeforeChunk"], chunk: FrameChunk) => Promise<void>;
  readonly dispatch: (
    worker: Worker,
    chunk: FrameChunk,
    estimatedBytes: number,
    resolve: (result: WorkerResult) => void,
    reject: (error: Error) => void,
    onChunk?: (result: WorkerResult) => Promise<void> | void,
  ) => void;
  readonly recordSuccess: (value: WorkerResult) => void;
  readonly recordFailure: () => void;
  readonly releaseChunk?: (identity: ChunkIdentity) => void;
  readonly setBudgetNotifier: (cb: (() => void) | undefined) => void;
  readonly maxActiveWorkers?: () => number;
  readonly canAcceptChunk?: (worker: Worker, chunk: FrameChunk) => boolean;
}

export async function executeWorkQueue(host: QueueRunnerHost): Promise<number> {
  const started = Date.now();
  const freeWorkers: Worker[] = host.workers.filter(
    (w) => !host.activeWorkers.some((a) => a.worker === w),
  );

  const dispatchAvailableWorkers = async (): Promise<void> => {
    while (!host.isTerminated() && freeWorkers.length > 0 && host.workQueue.length > 0) {
      const maxActive = host.maxActiveWorkers ? Math.max(1, host.maxActiveWorkers()) : host.workers.length;
      if (host.activeWorkers.length > 0 && host.activeWorkers.length >= maxActive) break;
      const candidate = host.workQueue[0]!;
      const eligibleIndex = freeWorkers.findIndex((w) => host.canAcceptChunk?.(w, candidate.chunk) !== false);
      if (eligibleIndex < 0) break;
      const worker = freeWorkers[eligibleIndex]!;
      const reserved = host.reservations.tryReserve(candidate.chunk);
      if (reserved === null) break;
      freeWorkers.splice(eligibleIndex, 1);
      host.workQueue.shift();
      await host.beforeChunk(candidate.onBeforeChunk, candidate.chunk);
      host.dispatch(worker, candidate.chunk, reserved, candidate.resolve, candidate.reject, candidate.onChunk);
    }
  };

  await dispatchAvailableWorkers();

  while (!host.isTerminated() && (host.activeWorkers.length > 0 || host.workQueue.length > 0)) {
    if (host.activeWorkers.length === 0 && host.workQueue.length > 0) {
      const head = host.workQueue[0]!;
      const eligibleIndex = freeWorkers.findIndex((w) => host.canAcceptChunk?.(w, head.chunk) !== false);
      const worker = eligibleIndex >= 0 ? freeWorkers.splice(eligibleIndex, 1)[0] : freeWorkers.shift();
      if (!worker) break;
      const reserved = await host.reservations.reserve(head.chunk);
      host.workQueue.shift();
      await host.beforeChunk(head.onBeforeChunk, head.chunk);
      host.dispatch(worker, head.chunk, reserved, head.resolve, head.reject, head.onChunk);
      await dispatchAvailableWorkers();
      continue;
    }

    type RaceResult =
      | { kind: "worker"; value: WorkerResult; active: ActiveWorker }
      | { kind: "worker_error"; error: Error; active: ActiveWorker }
      | { kind: "budget" };

    const raced: Promise<RaceResult>[] = host.activeWorkers.map((a) =>
      a.promise.then(
        (value): RaceResult => ({ kind: "worker", value, active: a }),
        (error): RaceResult => ({ kind: "worker_error", error, active: a }),
      ),
    );

    if (freeWorkers.length > 0 && host.workQueue.length > 0) {
      raced.push(
        new Promise<RaceResult>((resolve) => {
          host.setBudgetNotifier(() => resolve({ kind: "budget" }));
        }),
      );
    }

    const winner = await Promise.race(raced);
    if (winner.kind === "budget") {
      await dispatchAvailableWorkers();
      continue;
    }

    const completed = winner.active;
    const completedIndex = host.activeWorkers.indexOf(completed);
    if (completedIndex >= 0) {
      host.activeWorkers.splice(completedIndex, 1);
      freeWorkers.push(completed.worker);
    }

    if (winner.kind === "worker_error") {
      completed.reject(winner.error);
    } else {
      host.recordSuccess(winner.value);
      if (completed.onChunk) {
        try {
          await completed.onChunk(winner.value);
          // Note: frames are already encoded by onChunk; keep them only for recovery callers
          completed.resolve({ ...winner.value, frames: [] });
        } catch (error) {
          completed.reject(error instanceof Error ? error : new Error(String(error)));
        }
      } else {
        // Note: copy SAB views and release chunk slots immediately to avoid multi-chunk slot deadlock
        const frames = winner.value.frames.map((frame) => ({
          ...frame,
          buffer: Buffer.from(frame.buffer),
        }));
        host.releaseChunk?.(completed.identity);
        completed.resolve({ ...winner.value, frames });
      }
    }

    await dispatchAvailableWorkers();
  }

  return Date.now() - started;
}
