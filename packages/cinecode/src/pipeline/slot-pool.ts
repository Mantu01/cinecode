import { createError, ErrorCode } from "../errors/index.js";
import { createPixelBufferPool, type PixelBufferPool } from "../renderer/buffer-pool.js";

export const SLOT_FREE = 0;
export const SLOT_FILLED = 1;
export const SLOT_IN_USE = 2;

export interface SlotPoolDescriptor {
  readonly slotCount: number;
  readonly frameBytes: number;
  readonly header: SharedArrayBuffer;
  readonly buffers: readonly SharedArrayBuffer[];
}

export class SharedSlotPool {
  readonly slotCount: number;
  readonly frameBytes: number;
  readonly shared: boolean;
  private readonly pool: PixelBufferPool | null;
  private readonly slots: readonly Buffer[];
  private readonly headerSab: SharedArrayBuffer | null;
  private readonly states: Int32Array;
  private readonly releaseWaiters: (() => void)[] = [];

  constructor(options: {
    readonly width: number;
    readonly height: number;
    readonly slotCount?: number;
    readonly shared?: boolean;
    readonly bytesPerPixel?: 4 | 8;
  }) {
    this.slotCount = Math.max(1, options.slotCount ?? 4);
    this.shared = options.shared !== false;
    this.pool = createPixelBufferPool({
      width: options.width,
      height: options.height,
      capacity: this.slotCount,
      shared: this.shared,
      bytesPerPixel: options.bytesPerPixel,
    });
    this.frameBytes = this.pool.bufferSize;
    const buffers: Buffer[] = [];
    for (let i = 0; i < this.slotCount; i += 1) {
      buffers.push(this.pool.acquire());
    }
    this.slots = buffers;
    // Note: trailing Int32 words store [releaseEpoch, disposedFlag] for lock-free Atomics.waitAsync wakeups
    const headerWords = this.slotCount + 2;
    this.headerSab = this.shared ? new SharedArrayBuffer(headerWords * 4) : null;
    this.states = this.headerSab ? new Int32Array(this.headerSab) : new Int32Array(headerWords);
  }

  static fromDescriptor(desc: SlotPoolDescriptor): WorkerSlotView {
    return new WorkerSlotView(desc);
  }

  getDescriptor(): SlotPoolDescriptor {
    if (!this.headerSab) {
      throw createError(ErrorCode.CC7005, { reason: "SlotPoolDescriptor requires shared: true" });
    }
    return {
      slotCount: this.slotCount,
      frameBytes: this.frameBytes,
      header: this.headerSab,
      buffers: this.slots.map((b) => b.buffer as SharedArrayBuffer),
    };
  }

  get totalBytes(): number {
    return this.slotCount * this.frameBytes;
  }

  tryAcquireFree(): number {
    for (let i = 0; i < this.slotCount; i += 1) {
      if (this.shared) {
        if (Atomics.compareExchange(this.states, i, SLOT_FREE, SLOT_IN_USE) === SLOT_FREE) {
          return i;
        }
      } else if (this.states[i] === SLOT_FREE) {
        this.states[i] = SLOT_IN_USE;
        return i;
      }
    }
    return -1;
  }

  async acquireFree(isCancelled?: () => boolean): Promise<number> {
    while (!isCancelled?.()) {
      const idx = this.tryAcquireFree();
      if (idx >= 0) return idx;
      await new Promise<void>((resolve) => {
        this.releaseWaiters.push(resolve);
      });
    }
    return -1;
  }

  markFilled(slotIndex: number): void {
    if (this.shared) {
      Atomics.store(this.states, slotIndex, SLOT_FILLED);
      Atomics.notify(this.states, slotIndex);
    } else {
      this.states[slotIndex] = SLOT_FILLED;
    }
  }

  markInUse(slotIndex: number): void {
    if (this.shared) {
      Atomics.store(this.states, slotIndex, SLOT_IN_USE);
    } else {
      this.states[slotIndex] = SLOT_IN_USE;
    }
  }

  release(slotIndex: number): void {
    if (slotIndex < 0 || slotIndex >= this.slotCount) return;
    if (this.shared) {
      Atomics.store(this.states, slotIndex, SLOT_FREE);
      Atomics.notify(this.states, slotIndex, 1);
      Atomics.add(this.states, this.slotCount, 1);
      Atomics.notify(this.states, this.slotCount);
    } else {
      this.states[slotIndex] = SLOT_FREE;
    }
    const waiter = this.releaseWaiters.shift();
    if (waiter) waiter();
  }

  freeCount(): number {
    return this.slotCount - this.inUseCount();
  }

  releaseAll(): void {
    for (let i = 0; i < this.slotCount; i += 1) {
      this.release(i);
    }
  }

  view(slotIndex: number): Buffer {
    return this.slots[slotIndex]!;
  }

  inUseCount(): number {
    let count = 0;
    for (let i = 0; i < this.slotCount; i += 1) {
      const state = this.shared ? Atomics.load(this.states, i) : this.states[i]!;
      if (state !== SLOT_FREE) count += 1;
    }
    return count;
  }

  dispose(): void {
    if (this.shared) {
      Atomics.store(this.states, this.slotCount + 1, 1);
      Atomics.add(this.states, this.slotCount, 1);
      Atomics.notify(this.states, this.slotCount);
    }
    if (this.pool) {
      for (const buf of this.slots) this.pool.release(buf);
      this.pool.dispose();
    }
    while (this.releaseWaiters.length > 0) {
      const waiter = this.releaseWaiters.shift();
      waiter?.();
    }
  }
}

export class WorkerSlotView {
  readonly slotCount: number;
  readonly frameBytes: number;
  private readonly states: Int32Array;
  private readonly slots: readonly Buffer[];
  private readonly notifyIndex: number;
  private readonly disposedIndex: number;
  private readonly portWaiters: Array<() => void> = [];
  private portCleanup: (() => void) | null = null;

  constructor(desc: SlotPoolDescriptor) {
    this.slotCount = desc.slotCount;
    this.frameBytes = desc.frameBytes;
    this.states = new Int32Array(desc.header);
    this.slots = desc.buffers.map((sab) => Buffer.from(sab, 0, desc.frameBytes));
    this.notifyIndex = desc.slotCount;
    this.disposedIndex = desc.slotCount + 1;
  }

  attachPort(port: {
    on(event: "message", listener: (msg: unknown) => void): unknown;
    off?(event: "message", listener: (msg: unknown) => void): unknown;
  }): void {
    this.portCleanup?.();
    const onMessage = (msg: unknown): void => {
      if (typeof msg === "object" && msg !== null && (msg as { type?: string }).type === "slot-freed") {
        this.notifyFreed();
      }
    };
    port.on("message", onMessage);
    this.portCleanup = () => {
      port.off?.("message", onMessage);
    };
  }

  notifyFreed(): void {
    while (this.portWaiters.length > 0) {
      this.portWaiters.shift()?.();
    }
  }

  dispose(): void {
    this.portCleanup?.();
    this.portCleanup = null;
    this.notifyFreed();
  }

  private isDisposed(): boolean {
    return this.states.length > this.disposedIndex && Atomics.load(this.states, this.disposedIndex) === 1;
  }

  tryAcquireFree(): number {
    for (let i = 0; i < this.slotCount; i += 1) {
      if (Atomics.compareExchange(this.states, i, SLOT_FREE, SLOT_IN_USE) === SLOT_FREE) {
        return i;
      }
    }
    return -1;
  }

  async acquireFree(isCancelled?: () => boolean): Promise<number> {
    const waitAsyncFn = (Atomics as {
      waitAsync?: (
        typedArray: Int32Array,
        index: number,
        value: number,
        timeout?: number,
      ) => { readonly async: boolean; readonly value: Promise<"ok" | "not-equal" | "timed-out"> | "not-equal" | "timed-out" };
    }).waitAsync;

    while (!isCancelled?.() && !this.isDisposed()) {
      const epoch = this.states.length > this.notifyIndex ? Atomics.load(this.states, this.notifyIndex) : 0;
      const idx = this.tryAcquireFree();
      if (idx >= 0) return idx;
      if (isCancelled?.() || this.isDisposed()) return -1;

      if (typeof waitAsyncFn === "function" && this.states.length > this.notifyIndex) {
        const waitResult = waitAsyncFn(this.states, this.notifyIndex, epoch, isCancelled ? 100 : undefined);
        if (waitResult.async) {
          let portCb: (() => void) | null = null;
          const portSignal = new Promise<void>((resolve) => {
            portCb = resolve;
            this.portWaiters.push(resolve);
          });
          try {
            await Promise.race([waitResult.value, portSignal]);
          } finally {
            if (portCb) {
              const pos = this.portWaiters.indexOf(portCb);
              if (pos >= 0) this.portWaiters.splice(pos, 1);
            }
          }
        }
      } else {
        await new Promise<void>((resolve) => {
          const onSignal = (): void => {
            clearTimeout(timer);
            resolve();
          };
          const timer = setTimeout(() => {
            const pos = this.portWaiters.indexOf(onSignal);
            if (pos >= 0) this.portWaiters.splice(pos, 1);
            resolve();
          }, 50);
          this.portWaiters.push(onSignal);
        });
      }
    }
    return -1;
  }

  markFilled(slotIndex: number): void {
    Atomics.store(this.states, slotIndex, SLOT_FILLED);
    Atomics.notify(this.states, slotIndex);
  }

  view(slotIndex: number): Buffer {
    return this.slots[slotIndex]!;
  }
}
