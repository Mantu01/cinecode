import { createError, ErrorCode } from "../errors/index.js";

export interface FrameRingBufferOptions {
  readonly frameBytes: number;
  readonly capacity?: number;
}

export interface FrameRingBufferStats {
  readonly frameBytes: number;
  readonly capacity: number;
  readonly available: number;
  readonly inUse: number;
}

export class FrameRingBuffer {
  private readonly frameBytes: number;
  private readonly capacity: number;
  private readonly freeBuffers: Buffer[] = [];
  private readonly inUse = new Set<Buffer>();
  private capacityShadow = 0;

  constructor(options: FrameRingBufferOptions) {
    if (options.frameBytes <= 0) {
      throw createError(ErrorCode.CC2201, { bytes: options.frameBytes });
    }
    this.frameBytes = options.frameBytes;
    this.capacity = Math.max(1, options.capacity ?? 16);
    for (let i = 0; i < this.capacity; i += 1) {
      this.freeBuffers.push(Buffer.allocUnsafe(this.frameBytes));
    }
  }

  acquire(): Buffer {
    const buffer = this.freeBuffers.pop();
    if (buffer) {
      this.inUse.add(buffer);
      return buffer;
    }
    const overflow = Buffer.allocUnsafe(this.frameBytes);
    this.capacityShadow += 1;
    this.inUse.add(overflow);
    return overflow;
  }

  release(buffer: Buffer): void {
    if (!this.inUse.delete(buffer)) return;
    this.freeBuffers.push(buffer);
  }

  get size(): number {
    return this.freeBuffers.length;
  }

  get bufferLength(): number {
    return this.frameBytes;
  }

  getStats(): FrameRingBufferStats {
    return {
      frameBytes: this.frameBytes,
      capacity: this.capacity + this.capacityShadow,
      available: this.freeBuffers.length,
      inUse: this.inUse.size,
    };
  }

  dispose(): void {
    this.freeBuffers.length = 0;
    this.inUse.clear();
  }
}

export function streamingFrameBuffer(width: number, height: number, capacity = 16, bitDepth: 8 | 10 = 8): FrameRingBuffer {
  return new FrameRingBuffer({ frameBytes: width * height * (bitDepth === 10 ? 8 : 4), capacity });
}
