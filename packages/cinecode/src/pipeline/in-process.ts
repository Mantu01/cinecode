import { createSession, primeVideoFramesForRange, type RenderSession } from "../renderer/engine.js";
import { activeRuntime } from "../renderer/runtime.js";
import { createError, ErrorCode } from "../errors/index.js";
import { estimateFrameBytes } from "./memory.js";
import { renderFrameBatch } from "./frame-batch.js";
import { SharedSlotPool } from "./slot-pool.js";
import { DEFAULT_MAX_CONSECUTIVE_FAILURES, resolveFrameErrorPolicy } from "./frame-policy.js";
import { splitChunk } from "./chunk-plan.js";
import { resolveWorkerSlotCount } from "./worker-events.js";
import type {
  FrameChunk,
  FrameManager,
  WorkerManagerOptions,
  WorkerPoolStats,
  WorkerResult,
  WorkerStartupMeasurement,
  WorkerThroughputMeasurement,
} from "./worker-types.js";

export class InProcessFrameManager implements FrameManager {
  private readonly session: RenderSession;
  private readonly runtime = activeRuntime();
  private readonly reservations = new Map<string, number>();
  private readonly chunkSlots = new Map<string, readonly number[]>();
  private slotPool: SharedSlotPool;
  private terminated = false;
  private renderedFrames = 0;
  private failures = 0;
  private renderDurationMs = 0;

  constructor(private readonly options: WorkerManagerOptions) {
    this.session = createSession({
      mediaCache: options.mediaCache ?? null,
      rootDir: options.projectRoot,
      mediaDir: options.mediaDir,
      deterministic: options.deterministic,
    });
    const slotCount = resolveWorkerSlotCount({
      width: options.composition.width,
      height: options.composition.height,
      bitDepth: options.bitDepth,
      concurrency: 1,
      chunkSize: options.chunkSize ?? 8,
      maxChunkBytes: options.maxChunkBytes,
      budgetLimitBytes: options.budget?.limitBytes,
    });
    this.slotPool = new SharedSlotPool({
      width: options.composition.width,
      height: options.composition.height,
      slotCount,
      shared: false,
      bytesPerPixel: options.bitDepth === 10 ? 8 : 4,
    });
  }

  isTerminated(): boolean {
    return this.terminated;
  }

  getStartupMeasurement(): WorkerStartupMeasurement {
    return { workers: 0, startupMs: 0, perWorkerMs: 0 };
  }

  getThroughput(): WorkerThroughputMeasurement {
    const seconds = this.renderDurationMs / 1000;
    return {
      frames: this.renderedFrames,
      durationMs: this.renderDurationMs,
      fps: seconds > 0 ? Math.round((this.renderedFrames / seconds) * 10) / 10 : 0,
    };
  }

  releaseChunk(target: { readonly id: string } | string | number): void {
    const id = typeof target === "object" ? target.id : String(target);
    const slots = this.chunkSlots.get(id);
    if (slots) {
      this.chunkSlots.delete(id);
      for (const slot of slots) this.slotPool.release(slot);
    }
    const bytes = this.reservations.get(id);
    if (bytes === undefined) return;
    this.reservations.delete(id);
    this.options.budget?.release(bytes);
  }

  async processChunks(
    chunks: readonly FrameChunk[],
    onChunk?: (result: WorkerResult) => Promise<void> | void,
    onBeforeChunk?: (chunk: FrameChunk) => Promise<void> | void,
  ): Promise<WorkerResult[]> {
    if (this.terminated) throw createError(ErrorCode.CC4003, { details: "in-process render terminated" });
    const started = Date.now();
    const results: WorkerResult[] = [];
    const frameBytes = Math.max(1, estimateFrameBytes(this.options.composition.width, this.options.composition.height, this.options.bitDepth));
    const maxChunkFrames = chunks.reduce((max, c) => Math.max(max, c.frames.length), 0);
    if (
      maxChunkFrames > this.slotPool.slotCount &&
      this.chunkSlots.size === 0 &&
      (this.options.budget === undefined || maxChunkFrames * frameBytes <= this.options.budget.limitBytes)
    ) {
      const budgetCap = this.options.budget
        ? Math.floor(this.options.budget.limitBytes / frameBytes)
        : Number.POSITIVE_INFINITY;
      const expandedSlots = Math.min(budgetCap, Math.max(maxChunkFrames * 2, this.slotPool.slotCount));
      if (expandedSlots >= maxChunkFrames) {
        this.slotPool.dispose();
        this.slotPool = new SharedSlotPool({
          width: this.options.composition.width,
          height: this.options.composition.height,
          slotCount: expandedSlots,
          shared: false,
          bytesPerPixel: this.options.bitDepth === 10 ? 8 : 4,
        });
      }
    }
    const effectiveChunks = chunks.flatMap((chunk) =>
      chunk.frames.length > this.slotPool.slotCount &&
      (this.options.budget === undefined || chunk.frames.length * frameBytes <= this.options.budget.limitBytes)
        ? splitChunk(chunk, this.slotPool.slotCount)
        : [chunk],
    );

    for (const chunk of effectiveChunks) {
      if (this.terminated) break;
      await onBeforeChunk?.(chunk);
      if (this.terminated) break;

      const bytes = chunk.frames.length * frameBytes;
      const reservation = await this.options.budget?.reserve(bytes);
      if (reservation && !reservation.ok) {
        throw createError(ErrorCode.CC7005, {
          reason: `in-process chunk needs ${bytes} bytes, over the ${reservation.limitBytes} byte render budget`,
        });
      }
      this.reservations.set(chunk.identity.id, bytes);

      try {
        await primeVideoFramesForRange(this.options.composition, chunk.frames, this.session);
        const output = await renderFrameBatch({
          composition: this.options.composition,
          seed: this.options.seed,
          frames: chunk.frames,
          policy: resolveFrameErrorPolicy(this.options.errorPolicy),
          maxConsecutiveFailures: DEFAULT_MAX_CONSECUTIVE_FAILURES,
          frameWidth: this.options.composition.width,
          frameHeight: this.options.composition.height,
          runtime: this.runtime,
          session: this.session,
          alpha: this.options.alpha === true,
          motionBlur: this.options.motionBlur,
          precision: this.options.precision,
          dither: this.options.dither,
          bitDepth: this.options.bitDepth,
          colorTransform: this.options.colorTransform,
          slotPool: this.slotPool,
          componentRegistry: this.options.componentRegistry,
          isCancelled: () => this.terminated,
        });
        const slots = output.frames.map((f) => f.slotIndex).filter((s): s is number => s !== undefined);
        if (slots.length > 0) this.chunkSlots.set(chunk.identity.id, slots);
        const result: WorkerResult = { identity: chunk.identity, chunkIndex: chunk.identity.chunkIndex, ...output };
        this.renderedFrames += output.frames.length;
        this.failures += output.failures?.length ?? 0;
        if (onChunk) {
          await onChunk(result);
          // Note: frames are already encoded by onChunk; keep them only for recovery callers
          results.push({ ...result, frames: [] });
        } else {
          const copiedFrames = output.frames.map((f) => ({ ...f, buffer: Buffer.from(f.buffer) }));
          results.push({ ...result, frames: copiedFrames });
        }
      } finally {
        this.releaseChunk(chunk.identity);
      }
    }

    this.renderDurationMs += Date.now() - started;
    return results;
  }

  getStats(): WorkerPoolStats {
    let reserved = 0;
    for (const bytes of this.reservations.values()) reserved += bytes;
    return {
      chunksInFlight: 0,
      reservedBytes: reserved,
      peakReservedBytes: this.options.budget?.peakBytes ?? 0,
      budgetBytes: this.options.budget?.limitBytes ?? 0,
      transferredFrames: 0,
      renderedFrames: this.renderedFrames,
      startupMs: 0,
      renderDurationMs: this.renderDurationMs,
      cacheHits: 0,
      failures: this.failures,
      activeWorkerCount: 0,
      peakActiveWorkers: 0,
    };
  }

  async terminate(): Promise<void> {
    if (this.terminated) return;
    this.terminated = true;
    for (const bytes of this.reservations.values()) this.options.budget?.release(bytes);
    this.reservations.clear();
    this.chunkSlots.clear();
    this.slotPool.dispose();
    this.session.dispose();
  }
}

export function inProcessFrames(options: WorkerManagerOptions): InProcessFrameManager {
  return new InProcessFrameManager(options);
}
