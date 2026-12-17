import { createHash } from "node:crypto";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { createError, ErrorCode } from "../errors/index.js";
import { recordDegradation } from "../errors/degradations.js";
import { writeFileAtomic } from "../shared/atomic-fs.js";
import { compressChunkPayloadAsync, decompressChunkPayloadAsync } from "./chunk-compression.js";
import { deriveCacheKey } from "./cache-identity.js";
import { getGlobalCacheService } from "./global-cache.js";
import {
  DEFAULT_CACHE_DIR_LIMIT_BYTES,
  runCacheGarbageCollection,
  type RenderCacheGcOptions as CacheGcOptions,
  type RenderCacheGcResult as CacheGcResult,
} from "./cache-gc.js";
import {
  compressFrameBlobAsync,
  computeShardedRenderCacheStats,
  decompressFrameBlobAsync,
  listJsonHashes,
  shardBucketForFrame,
} from "./cache-shards.js";
import {
  collectAllCacheFrameEntries,
  collectReferencedCacheHashes,
  createWriteConcurrencyLimiter,
  ensureCacheBucket,
  ensureCacheIndex,
  flushCacheIndexes,
  flushDeferredLruUpdates,
  indexFileFor,
  invalidateCacheComposition,
  type CacheIndexState,
  type FrameCacheIndex,
  type FrameCacheIndexEntry,
  type RenderCacheEntry,
  type RenderCacheStats,
} from "./cache-index.js";

export type { FrameCacheIndex, FrameCacheIndexEntry, RenderCacheEntry, RenderCacheStats };
export * from "./cache-identity.js";
export {
  DEFAULT_CACHE_DIR_LIMIT_BYTES,
  runCacheGarbageCollection,
  type CacheGcOptions,
  type CacheGcResult,
};
export {
  SHARD_BUCKET_SIZE,
  compressFrameBlob,
  compressFrameBlobAsync,
  decompressFrameBlob,
  decompressFrameBlobAsync,
} from "./cache-shards.js";

export function objectPath(cacheDir: string, hash: string): string {
  return join(cacheDir, "objects", hash.slice(0, 2), hash.slice(2, 4), `${hash}.raw`);
}

export class RenderCache {
  private readonly cacheDir: string;
  private readonly objectsDir: string;
  private readonly indexDir: string;
  private readonly shardsDir: string;
  private readonly indexes = new Map<string, FrameCacheIndex>();
  private readonly shardCache = new Map<string, Map<number, Record<string, FrameCacheIndexEntry>>>();
  private readonly dirtyIndexes = new Set<string>();
  private readonly dirtyShards = new Map<string, Set<number>>();
  private readonly pendingLruShards = new Map<string, Set<number>>();
  private readonly pendingLruIndexes = new Set<string>();
  private readonly withWriteLimit = createWriteConcurrencyLimiter(4);

  constructor(cacheDir: string) {
    this.cacheDir = cacheDir;
    this.objectsDir = join(cacheDir, "objects");
    this.indexDir = join(cacheDir, "index");
    this.shardsDir = join(cacheDir, "shards");
  }

  async initialize(): Promise<void> {
    await mkdir(this.objectsDir, { recursive: true });
    await mkdir(this.indexDir, { recursive: true });
    await mkdir(this.shardsDir, { recursive: true });
    getGlobalCacheService().registerDiskCache({
      name: `render-cache:${this.cacheDir}`,
      cacheDir: this.cacheDir,
      measureBytes: async () => (await this.getStats()).sizeBytes,
      evictToBytes: async (targetBytes) => {
        const res = await this.garbageCollect({ maxSizeBytes: targetBytes });
        return res.bytesReclaimed;
      },
    });
  }

  private state(): CacheIndexState {
    return {
      cacheDir: this.cacheDir,
      indexDir: this.indexDir,
      indexes: this.indexes,
      shardCache: this.shardCache,
      dirtyIndexes: this.dirtyIndexes,
      dirtyShards: this.dirtyShards,
    };
  }

  private indexPath(compositionHash: string): string {
    return indexFileFor(this.indexDir, compositionHash);
  }

  private loadIndex(compositionHash: string, compositionId = "unknown"): Promise<FrameCacheIndex> {
    return ensureCacheIndex(this.state(), compositionHash, compositionId);
  }

  private loadBucket(compositionHash: string, bucket: number): Promise<Record<string, FrameCacheIndexEntry>> {
    return ensureCacheBucket(this.state(), compositionHash, bucket);
  }

  private markDirty(compositionHash: string): void {
    this.dirtyIndexes.add(compositionHash);
  }

  private markShardDirty(compositionHash: string, frameIndex: number): void {
    const bucket = shardBucketForFrame(frameIndex);
    let set = this.dirtyShards.get(compositionHash);
    if (!set) {
      set = new Set();
      this.dirtyShards.set(compositionHash, set);
    }
    set.add(bucket);
  }

  private markLruBatch(compositionHash: string, frameIndex?: number): void {
    if (frameIndex !== undefined) {
      let set = this.pendingLruShards.get(compositionHash);
      if (!set) {
        set = new Set();
        this.pendingLruShards.set(compositionHash, set);
      }
      set.add(shardBucketForFrame(frameIndex));
    } else {
      this.pendingLruIndexes.add(compositionHash);
    }
  }

  async flushIndexes(): Promise<void> {
    await flushCacheIndexes(this.state());
  }

  /** Flushes deferred read-hit LRU timestamps and closes pending index updates on shutdown. */
  async flushLruUpdates(): Promise<void> {
    await flushDeferredLruUpdates(this.state(), this.pendingLruIndexes, this.pendingLruShards);
  }

  async close(): Promise<void> {
    await this.flushLruUpdates();
    getGlobalCacheService().unregisterDiskCache(`render-cache:${this.cacheDir}`);
  }

  private async lookupFrameEntry(compositionHash: string, frameIndex: number): Promise<{
    readonly index: FrameCacheIndex;
    readonly bucket: Record<string, FrameCacheIndexEntry>;
    readonly entry: FrameCacheIndexEntry | undefined;
  }> {
    const index = await this.loadIndex(compositionHash);
    const bucketNum = shardBucketForFrame(frameIndex);
    const bucket = await this.loadBucket(compositionHash, bucketNum);
    const key = String(frameIndex);
    const entry = bucket[key] ?? index.frames[key];
    return { index, bucket, entry };
  }

  async getFrame(compositionHash: string, frameIndex: number): Promise<Buffer | null> {
    const { index, bucket, entry } = await this.lookupFrameEntry(compositionHash, frameIndex);
    if (!entry) return null;
    if (entry.chunkIndex !== undefined) {
      const chunkEntry = index.chunks[String(entry.chunkIndex)];
      if (chunkEntry?.payloadHash === entry.hash) {
        const chunkFrames = await this.getChunk(compositionHash, entry.chunkIndex);
        const hit = chunkFrames?.find((item) => item.index === frameIndex);
        if (hit) {
          bucket[String(frameIndex)] = { ...entry, access: Date.now() };
          this.markLruBatch(compositionHash, frameIndex);
          return hit.buffer;
        }
        return null;
      }
    }
    const frameKey = String(frameIndex);
    try {
      const framePath = objectPath(this.cacheDir, entry.hash);
      const payload = await readFile(framePath);
      if (entry.offset !== undefined && entry.offset + entry.size > payload.length) {
        throw createError(ErrorCode.CC4007, { path: framePath, reason: `cached frame ${frameIndex} truncated` });
      }
      const frameData = entry.offset !== undefined
        ? payload.subarray(entry.offset, entry.offset + entry.size)
        : await decompressFrameBlobAsync(payload, entry.size);
      bucket[frameKey] = { ...entry, access: Date.now() };
      this.markLruBatch(compositionHash, frameIndex);
      return frameData;
    } catch (error) {
      delete bucket[frameKey];
      delete index.frames[frameKey];
      this.markShardDirty(compositionHash, frameIndex);
      recordDegradation({ code: "CC4007", what: "cached frame discarded", reason: error instanceof Error ? error.message : String(error), input: objectPath(this.cacheDir, entry.hash), instead: "the frame is re-rendered" });
      return null;
    }
  }

  async hasFrame(compositionHash: string, frameIndex: number): Promise<boolean> {
    const { entry } = await this.lookupFrameEntry(compositionHash, frameIndex);
    return entry !== undefined;
  }

  async setFrame(
    compositionHash: string,
    frameIndex: number,
    hash: string,
    buffer: Buffer,
    chunkIndex?: number,
  ): Promise<void> {
    const index = await this.loadIndex(compositionHash);
    const hadManifestFile = this.indexes.has(compositionHash);
    const target = objectPath(this.cacheDir, hash);
    await this.withWriteLimit(async () => {
      const blob = await compressFrameBlobAsync(buffer);
      await writeFileAtomic(target, blob);
    });
    const bucket = await this.loadBucket(compositionHash, shardBucketForFrame(frameIndex));
    bucket[String(frameIndex)] = {
      hash,
      size: buffer.length,
      access: Date.now(),
      ...(chunkIndex === undefined ? {} : { chunkIndex }),
    };
    this.markShardDirty(compositionHash, frameIndex);
    if (!hadManifestFile || Object.keys(index.chunks).length === 0) {
      this.markDirty(compositionHash);
    }
  }

  frameKey(compositionHash: string, frameIndex: number, seed = 0, descriptorHash?: string): string {
    if (descriptorHash !== undefined) return descriptorHash;
    return deriveCacheKey({ compositionHash, frameIndex, seed });
  }

  async hasChunk(compositionHash: string, chunkIndex: number): Promise<boolean> {
    const index = await this.loadIndex(compositionHash);
    return index.chunks[String(chunkIndex)] !== undefined;
  }

  async getChunk(
    compositionHash: string,
    chunkIndex: number,
  ): Promise<ReadonlyArray<{ index: number; buffer: Buffer }> | null> {
    const index = await this.loadIndex(compositionHash);
    const chunk = index.chunks[String(chunkIndex)];
    if (!chunk) return null;
    if (chunk.payloadHash) {
      try {
        const chunkPath = objectPath(this.cacheDir, chunk.payloadHash);
        const payload = await readFile(chunkPath);
        if (chunk.payloadSize !== undefined && payload.length !== chunk.payloadSize) {
          throw createError(ErrorCode.CC4007, { path: chunkPath, reason: `cached chunk size mismatch (${payload.length} !== ${chunk.payloadSize})` });
        }
        if (createHash("sha256").update(payload).digest("hex") !== chunk.payloadHash) {
          throw createError(ErrorCode.CC4007, { path: chunkPath, reason: `cached chunk checksum mismatch for ${chunk.payloadHash}` });
        }
        const frames = await decompressChunkPayloadAsync(payload);
        const now = Date.now();
        index.chunks[String(chunkIndex)] = { ...chunk, timestamp: now };
        for (const frame of frames) {
          const bucket = await this.loadBucket(compositionHash, shardBucketForFrame(frame.index));
          const prev = bucket[String(frame.index)] ?? index.frames[String(frame.index)];
          if (prev) {
            bucket[String(frame.index)] = { ...prev, access: now };
            this.markLruBatch(compositionHash, frame.index);
          }
        }
        this.markLruBatch(compositionHash);
        return frames;
      } catch (error) {
        recordDegradation({
          code: "CC4007",
          what: "cached chunk discarded",
          reason: error instanceof Error ? error.message : String(error),
          input: objectPath(this.cacheDir, chunk.payloadHash),
          instead: "the chunk is re-rendered",
        });
        return null;
      }
    }
    const frames: { index: number; buffer: Buffer }[] = [];
    for (const frameIndex of chunk.frames) {
      const buffer = await this.getFrame(compositionHash, frameIndex);
      if (!buffer) return null;
      frames.push({ index: frameIndex, buffer });
    }
    if (frames.length !== chunk.frames.length) return null;
    return frames;
  }

  async setChunk(
    compositionHash: string,
    chunkIndex: number,
    frames: readonly { readonly index: number; readonly buffer: Buffer }[],
  ): Promise<void> {
    const index = await this.loadIndex(compositionHash);
    const { storedPayload, payloadHash } = await this.withWriteLimit(async () => {
      const payload = await compressChunkPayloadAsync(frames);
      const hash = createHash("sha256").update(payload).digest("hex");
      await writeFileAtomic(objectPath(this.cacheDir, hash), payload);
      return { storedPayload: payload, payloadHash: hash };
    });

    const storedFrames: number[] = [];
    const now = Date.now();
    for (const frame of frames) {
      const bucket = await this.loadBucket(compositionHash, shardBucketForFrame(frame.index));
      bucket[String(frame.index)] = { hash: payloadHash, size: frame.buffer.length, access: now, chunkIndex };
      this.markShardDirty(compositionHash, frame.index);
      storedFrames.push(frame.index);
    }
    index.chunks[String(chunkIndex)] = {
      frames: storedFrames,
      timestamp: now,
      payloadHash,
      payloadSize: storedPayload.length,
    };
    this.markDirty(compositionHash);
  }

  /** Records a chunk whose frames were already written with `setFrame`. */
  async markChunk(compositionHash: string, chunkIndex: number, frameIndexes: readonly number[]): Promise<void> {
    const index = await this.loadIndex(compositionHash);
    index.chunks[String(chunkIndex)] = {
      frames: [...frameIndexes].sort((left, right) => left - right),
      timestamp: Date.now(),
    };
    this.markDirty(compositionHash);
  }

  indexFilePath(compositionHash: string): string {
    return this.indexPath(compositionHash);
  }

  private collectAllFrameEntries(compositionHash: string): Promise<FrameCacheIndexEntry[]> {
    return collectAllCacheFrameEntries(this.state(), compositionHash);
  }

  referencedHashes(): Promise<Set<string>> {
    return collectReferencedCacheHashes(this.state());
  }

  private async listIndexFiles(): Promise<string[]> {
    return listJsonHashes(this.indexDir);
  }

  async invalidate(compositionHash: string): Promise<void> {
    await invalidateCacheComposition(this.state(), compositionHash, objectPath);
  }

  async clear(): Promise<void> {
    this.indexes.clear();
    this.shardCache.clear();
    this.dirtyIndexes.clear();
    this.dirtyShards.clear();
    this.pendingLruIndexes.clear();
    this.pendingLruShards.clear();
    await rm(this.objectsDir, { recursive: true, force: true });
    await rm(this.indexDir, { recursive: true, force: true });
    await rm(this.shardsDir, { recursive: true, force: true });
    await mkdir(this.objectsDir, { recursive: true });
    await mkdir(this.indexDir, { recursive: true });
    await mkdir(this.shardsDir, { recursive: true });
  }

  async getStats(): Promise<RenderCacheStats> {
    const diskHashes = (await this.listIndexFiles()).map((file) => file.slice(0, -5));
    const hashes = Array.from(new Set([...diskHashes, ...this.indexes.keys()]));
    return computeShardedRenderCacheStats(this.cacheDir, hashes, (h) => this.collectAllFrameEntries(h), objectPath);
  }

  async garbageCollect(options: CacheGcOptions = {}): Promise<CacheGcResult> {
    return runCacheGarbageCollection({
      objectsDir: this.objectsDir,
      options,
    });
  }
}

export function createRenderCache(cacheDir: string): RenderCache {
  return new RenderCache(cacheDir);
}
