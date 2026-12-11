import { Buffer } from "node:buffer";
import type { Worker } from "node:worker_threads";
import type { ChunkIdentity, FrameChunk } from "./chunk-identity.js";
import type { ActiveWorker, QueuedChunk, WorkerResult } from "./worker-types.js";
import type { ChunkReservations } from "./worker-reservations.js";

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
