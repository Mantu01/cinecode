import { randomUUID } from "node:crypto";
import { mkdir, open, rm, type FileHandle } from "node:fs/promises";
import { join } from "node:path";

const DEFAULT_IN_MEMORY_CAP_BYTES = 32 * 1024 * 1024;

/**
 * Bounded frame spool for two-pass encoding: caches frames in RAM up to a tight
 * cap and spills overflow sequentially to a binary file so Pass 2 streams
 * straight to FFmpeg without re-rendering frames.
 */
export class FrameSpool {
  private readonly cacheDir: string;
  private readonly memoryCapBytes: number;
  private readonly memoryFrames: Buffer[] = [];
  private memoryBytes = 0;
  private frameCount = 0;
  private spoolPath: string | null = null;
  private writeHandle: FileHandle | null = null;
  private spilled = false;

  constructor(cacheDir: string, memoryCapBytes = DEFAULT_IN_MEMORY_CAP_BYTES) {
    this.cacheDir = cacheDir;
    this.memoryCapBytes = Math.max(1024 * 1024, memoryCapBytes);
  }

  get count(): number {
    return this.frameCount;
  }

  async append(buffer: Buffer): Promise<void> {
    this.frameCount += 1;
    if (!this.spilled && this.memoryBytes + buffer.byteLength <= this.memoryCapBytes) {
      this.memoryFrames.push(Buffer.from(buffer));
      this.memoryBytes += buffer.byteLength;
      return;
    }
    if (!this.spilled) {
      await this.spillToDisk();
    }
    await this.writeRecord(this.writeHandle!, buffer);
  }

  private async spillToDisk(): Promise<void> {
    this.spilled = true;
    await mkdir(this.cacheDir, { recursive: true });
    this.spoolPath = join(this.cacheDir, `two-pass-frames-${randomUUID().slice(0, 8)}.spool`);
    this.writeHandle = await open(this.spoolPath, "w");
    for (const frame of this.memoryFrames) {
      await this.writeRecord(this.writeHandle, frame);
    }
    this.memoryFrames.length = 0;
    this.memoryBytes = 0;
  }

  private async writeRecord(handle: FileHandle, payload: Buffer): Promise<void> {
    const header = Buffer.allocUnsafe(4);
    header.writeUInt32LE(payload.byteLength, 0);
    await handle.writev([header, payload]);
  }

  async *[Symbol.asyncIterator](): AsyncIterableIterator<Buffer> {
    if (!this.spilled) {
      for (const frame of this.memoryFrames) {
        yield frame;
      }
      return;
    }
    if (this.writeHandle) {
      await this.writeHandle.close();
      this.writeHandle = null;
    }
    if (!this.spoolPath) return;
    const readHandle = await open(this.spoolPath, "r");
    const header = Buffer.allocUnsafe(4);
    let offset = 0;
    try {
      for (let i = 0; i < this.frameCount; i += 1) {
        const hdr = await readHandle.read(header, 0, 4, offset);
        if (hdr.bytesRead < 4) break;
        offset += 4;
        const length = header.readUInt32LE(0);
        const payload = Buffer.allocUnsafe(length);
        let filled = 0;
        while (filled < length) {
          const chunk = await readHandle.read(payload, filled, length - filled, offset);
          if (chunk.bytesRead === 0) break;
          filled += chunk.bytesRead;
          offset += chunk.bytesRead;
        }
        yield payload;
      }
    } finally {
      await readHandle.close().catch(() => undefined);
    }
  }

  async dispose(): Promise<void> {
    this.memoryFrames.length = 0;
    this.memoryBytes = 0;
    if (this.writeHandle) {
      await this.writeHandle.close().catch(() => undefined);
      this.writeHandle = null;
    }
    if (this.spoolPath) {
      await rm(this.spoolPath, { force: true }).catch(() => undefined);
      this.spoolPath = null;
    }
  }
}
