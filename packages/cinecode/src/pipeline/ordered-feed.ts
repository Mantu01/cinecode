import type { ChunkIdentity } from "./chunk-plan.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { WaiterQueue } from "./producer-helpers.js";

export interface FeedFrameItem {
  readonly index: number;
  readonly buffer: Buffer;
  readonly reusable: boolean;
}

export interface OrderedFeedOptions {
  readonly totalFrames: number;
  readonly startFrame?: number;
  readonly maxInFlight?: number;
  readonly onFeedFrame: (frame: FeedFrameItem) => Promise<void>;
  readonly onPartCompleted?: (identity: ChunkIdentity) => void;
}

export class OrderedFrameFeed {
  private readonly totalFrames: number;
  private readonly startFrame: number;
  private readonly maxInFlight: number;
  private readonly onFeedFrame: (frame: FeedFrameItem) => Promise<void>;
  private readonly onPartCompleted?: (identity: ChunkIdentity) => void;

  private nextFrame: number;
  private completedCount = 0;
  private inFlightCount = 0;
  private feedError: Error | null = null;
  private pumping = false;
  private pumpAgain = false;
  private readonly seenFrames = new Set<number>();
  private readonly bufferedFrames = new Map<number, { buffer: Buffer; reusable: boolean; identity?: ChunkIdentity }>();
  private readonly inFlightParts = new Map<string, { identity: ChunkIdentity; remainingFrames: number }>();
  private readonly pendingPromises = new Set<Promise<void>>();
  private readonly inFlightWaiters = new WaiterQueue();

  constructor(options: OrderedFeedOptions) {
    this.totalFrames = options.totalFrames;
    this.startFrame = options.startFrame ?? 0;
    this.maxInFlight = Math.max(1, options.maxInFlight ?? 1);
    this.nextFrame = this.startFrame;
    this.onFeedFrame = options.onFeedFrame;
    this.onPartCompleted = options.onPartCompleted;
  }

  get completed(): number {
    return this.completedCount;
  }

  get nextExpectedFrame(): number {
    return this.nextFrame;
  }

  get bufferedCount(): number {
    return this.bufferedFrames.size;
  }

  get inFlight(): number {
    return this.inFlightCount;
  }

  registerPart(identity: ChunkIdentity, frameCount: number): void {
    if (frameCount <= 0) return;
    const existing = this.inFlightParts.get(identity.id);
    if (existing) {
      existing.remainingFrames += frameCount;
    } else {
      this.inFlightParts.set(identity.id, { identity, remainingFrames: frameCount });
    }
  }

  async pushFrame(
    index: number,
    buffer: Buffer,
    reusable = false,
    identity?: ChunkIdentity,
  ): Promise<void> {
    if (this.seenFrames.has(index)) {
      throw createError(ErrorCode.CC4010, {
        frame: index,
        reason: `Duplicate frame ${index} detected in encoder stream`,
      });
    }
    this.seenFrames.add(index);
    this.bufferedFrames.set(index, { buffer, reusable, identity });
    await this.dispatchPipelined();
  }

  async pushBatch(
    frames: readonly { readonly index: number; readonly buffer: Buffer; readonly reusable?: boolean }[],
    reusable = false,
    identity?: ChunkIdentity,
  ): Promise<void> {
    for (const frame of frames) {
      if (this.seenFrames.has(frame.index)) {
        throw createError(ErrorCode.CC4010, {
          frame: frame.index,
          reason: `Duplicate frame ${frame.index} detected in encoder stream`,
        });
      }
      this.seenFrames.add(frame.index);
      this.bufferedFrames.set(frame.index, {
        buffer: frame.buffer,
        reusable: frame.reusable ?? reusable,
        identity,
      });
    }
    await this.dispatchPipelined();
  }

  private pumpContiguous(): void {
    if (this.pumping) {
      this.pumpAgain = true;
      return;
    }
    this.pumping = true;
    try {
      do {
        this.pumpAgain = false;
        while (!this.feedError && this.inFlightCount < this.maxInFlight && this.bufferedFrames.has(this.nextFrame)) {
          const item = this.bufferedFrames.get(this.nextFrame)!;
          this.bufferedFrames.delete(this.nextFrame);
          const frameIndex = this.nextFrame;
          // Note: advance nextFrame synchronously so concurrent arrivals never observe stale order
          this.nextFrame++;
          this.inFlightCount++;
          let feedPromise: Promise<void>;
          try {
            feedPromise = this.onFeedFrame({ index: frameIndex, buffer: item.buffer, reusable: item.reusable });
          } catch (err) {
            feedPromise = Promise.reject(err);
          }
          const tracked = feedPromise
            .then(() => {
              this.completedCount++;
              if (item.identity) {
                const part = this.inFlightParts.get(item.identity.id);
                if (part) {
                  part.remainingFrames--;
                  if (part.remainingFrames <= 0) {
                    this.inFlightParts.delete(item.identity.id);
                    this.onPartCompleted?.(part.identity);
                  }
                }
              }
            })
            .catch((err: unknown) => {
              this.feedError ??= err instanceof Error ? err : new Error(String(err));
            })
            .finally(() => {
              this.inFlightCount = Math.max(0, this.inFlightCount - 1);
              this.pendingPromises.delete(tracked);
              this.inFlightWaiters.notifyAll();
              if (!this.feedError && this.bufferedFrames.has(this.nextFrame)) {
                this.pumpContiguous();
              }
            });
          this.pendingPromises.add(tracked);
        }
      } while (this.pumpAgain);
    } finally {
      this.pumping = false;
    }
  }

  private async dispatchPipelined(): Promise<void> {
    this.pumpContiguous();
    if (this.feedError) throw this.feedError;
    if (this.maxInFlight <= 1) {
      await this.flush();
      return;
    }
    while (!this.feedError && this.inFlightCount >= this.maxInFlight) {
      await this.inFlightWaiters.wait();
    }
    if (this.feedError) throw this.feedError;
  }

  async flush(): Promise<void> {
    while (this.pendingPromises.size > 0 || (!this.feedError && this.bufferedFrames.has(this.nextFrame))) {
      this.pumpContiguous();
      if (this.pendingPromises.size === 0) break;
      await Promise.allSettled([...this.pendingPromises]);
      if (this.feedError) throw this.feedError;
    }
    if (this.feedError) throw this.feedError;
  }

  finish(): void {
    if (this.feedError) throw this.feedError;
    if (this.completedCount < this.totalFrames) {
      throw createError(ErrorCode.CC4010, {
        frame: this.nextFrame,
        reason: `Missing frame ${this.nextFrame} in encoder stream (completed ${this.completedCount} of ${this.totalFrames})`,
      });
    }
  }
}

export class AsyncQueue<T> {
  private queue: T[] = [];
  private waiters: ((val: IteratorResult<T>) => void)[] = [];
  private spaceWaiters: (() => void)[] = [];
  private readonly maxSize: number;
  private closed = false;

  constructor(maxSize = Infinity) {
    this.maxSize = maxSize;
  }

  push(item: T): void {
    if (this.closed) return;
    const waiter = this.waiters.shift();
    if (waiter) waiter({ value: item, done: false });
    else this.queue.push(item);
  }

  async enqueue(item: T): Promise<void> {
    if (this.closed) return;
    while (!this.closed && this.queue.length >= this.maxSize && this.waiters.length === 0) {
      await new Promise<void>((resolve) => this.spaceWaiters.push(resolve));
    }
    this.push(item);
  }

  close(): void {
    this.closed = true;
    for (const waiter of this.waiters) waiter({ value: undefined as unknown as T, done: true });
    this.waiters = [];
    for (const space of this.spaceWaiters) space();
    this.spaceWaiters = [];
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: (): Promise<IteratorResult<T>> => {
        if (this.queue.length > 0) {
          const value = this.queue.shift()!;
          this.spaceWaiters.shift()?.();
          return Promise.resolve({ value, done: false });
        }
        if (this.closed) return Promise.resolve({ value: undefined as unknown as T, done: true });
        return new Promise<IteratorResult<T>>((resolve) => this.waiters.push(resolve));
      },
    };
  }
}
