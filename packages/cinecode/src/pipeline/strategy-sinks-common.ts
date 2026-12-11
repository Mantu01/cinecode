import { createCanvas } from "@napi-rs/canvas";
import type { EncoderResult } from "../encoder/index.js";

export interface FrameSink {
  addFrame(buffer: Buffer, index?: number): Promise<void>;
  finish(): Promise<EncoderResult>;
  cancel?(): Promise<void>;
}

export class AsyncQueue<T> {
  private queue: T[] = [];
  private waiters: ((val: IteratorResult<T>) => void)[] = [];
  private closed = false;

  push(item: T): void {
    if (this.closed) return;
    const waiter = this.waiters.shift();
    if (waiter) waiter({ value: item, done: false });
    else this.queue.push(item);
  }

  close(): void {
    this.closed = true;
    for (const waiter of this.waiters) waiter({ value: undefined as unknown as T, done: true });
    this.waiters = [];
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: (): Promise<IteratorResult<T>> => {
        if (this.queue.length > 0) return Promise.resolve({ value: this.queue.shift()!, done: false });
        if (this.closed) return Promise.resolve({ value: undefined as unknown as T, done: true });
        return new Promise<IteratorResult<T>>((resolve) => this.waiters.push(resolve));
      },
    };
  }
}

export function rgbaToPng(buffer: Buffer, width: number, height: number): Buffer {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const imgData = ctx.createImageData(width, height);
  imgData.data.set(new Uint8ClampedArray(buffer.buffer, buffer.byteOffset, buffer.byteLength));
  ctx.putImageData(imgData, 0, 0);
  return canvas.toBuffer("image/png");
}

