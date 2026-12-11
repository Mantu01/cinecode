import { createHash } from "node:crypto";
import { unlinkSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomicSync } from "../pipeline/atomic-write.js";
import type { DecodedFrame, DiskEntry, MemoryEntry } from "./decode-types.js";
import { recordFramesFromCache } from "./instrumentation.js";

export class DecodeFrameStore {
  readonly memoryLru = new Map<string, MemoryEntry>();
  readonly diskLru = new Map<string, DiskEntry>();
  private readonly memoryBudgetBytes: number;
  private readonly diskBudgetBytes: number;
  private readonly tempDir: string;

  currentMemoryBytes = 0;
  currentDiskBytes = 0;
  memoryHits = 0;
  diskHits = 0;
  spillCount = 0;
  evictionCount = 0;

  constructor(tempDir: string, memoryBudgetBytes: number, diskBudgetBytes: number) {
    this.tempDir = tempDir;
    this.memoryBudgetBytes = memoryBudgetBytes;
    this.diskBudgetBytes = diskBudgetBytes;
  }

  async tryRead(key: string): Promise<DecodedFrame | undefined> {
    const mem = this.memoryLru.get(key);
    if (mem) {
      this.memoryHits += 1;
      recordFramesFromCache(1, mem.bytes);
      this.memoryLru.delete(key);
      this.memoryLru.set(key, mem);
      return mem.frame;
    }
    const disk = this.diskLru.get(key);
    if (disk) {
      this.diskHits += 1;
      this.diskLru.delete(key);
      this.diskLru.set(key, disk);
      const buffer = await readFile(disk.filePath);
      recordFramesFromCache(1, disk.bytes);
      return { width: disk.width, height: disk.height, format: disk.format, buffer };
    }
    return undefined;
  }

  store(src: string, frameIndex: number, frame: DecodedFrame): void {
    const key = `${src}@${frameIndex}`;
    const bytes = frame.buffer.byteLength;

    if (this.memoryLru.has(key)) {
      this.currentMemoryBytes -= this.memoryLru.get(key)!.bytes;
      this.memoryLru.delete(key);
    }
    if (this.diskLru.has(key)) {
      const diskEntry = this.diskLru.get(key)!;
      this.currentDiskBytes -= diskEntry.bytes;
      this.diskLru.delete(key);
      try {
        unlinkSync(diskEntry.filePath);
      } catch {
        // Note: file may already have been removed
      }
    }

    while (this.currentMemoryBytes + bytes > this.memoryBudgetBytes && this.memoryLru.size > 0) {
      const oldestKey = this.memoryLru.keys().next().value!;
      const oldest = this.memoryLru.get(oldestKey)!;
      this.memoryLru.delete(oldestKey);
      this.currentMemoryBytes -= oldest.bytes;
      this.spillToDisk(oldestKey, oldest.frame);
    }

    this.memoryLru.set(key, { frame, bytes });
    this.currentMemoryBytes += bytes;
  }

  private spillToDisk(key: string, frame: DecodedFrame): void {
    const bytes = frame.buffer.byteLength;
    while (this.currentDiskBytes + bytes > this.diskBudgetBytes && this.diskLru.size > 0) {
      const oldestDiskKey = this.diskLru.keys().next().value!;
      const oldestDisk = this.diskLru.get(oldestDiskKey)!;
      this.diskLru.delete(oldestDiskKey);
      this.currentDiskBytes -= oldestDisk.bytes;
      try {
        unlinkSync(oldestDisk.filePath);
      } catch {
        // Note: file may already have been removed
      }
      this.evictionCount += 1;
    }

    const digest = createHash("sha256").update(key).digest("hex").slice(0, 32);
    const safeName = `spill_${digest}.raw`;
    const filePath = join(this.tempDir, safeName);
    try {
      writeFileAtomicSync(filePath, frame.buffer);
      this.diskLru.set(key, {
        filePath,
        width: frame.width,
        height: frame.height,
        format: frame.format,
        bytes,
      });
      this.currentDiskBytes += bytes;
      this.spillCount += 1;
    } catch {
      // Note: ignore transient spill write error
    }
  }

  clear(): void {
    this.memoryLru.clear();
    this.currentMemoryBytes = 0;
    this.diskLru.clear();
    this.currentDiskBytes = 0;
  }
}
