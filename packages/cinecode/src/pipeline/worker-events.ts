import type { Worker } from "node:worker_threads";
import { createError, ErrorCode } from "../errors/codes.js";
import type { ChunkIdentity } from "./chunk-identity.js";
import type { SharedSlotPool } from "./slot-pool.js";
import type { ActiveWorker, TransportOutput } from "./worker-types.js";
import { normalizeWorkerResult } from "./worker-lifecycle.js";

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
      });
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
        createError(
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
