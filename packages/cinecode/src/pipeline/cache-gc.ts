import { readFile, readdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { writeFileAtomic } from "../shared/atomic-fs.js";
import type { FrameCacheIndex } from "./cache.js";
import { objectPath } from "./cache.js";
import { listShardBuckets, loadShardFrames, writeShardFrames } from "./cache-shards.js";

export interface CacheGcOptions {
  readonly cacheDir: string;
  readonly maxSizeBytes?: number;
  readonly maxAgeDays?: number;
  readonly deleteOrphans?: boolean;
  readonly dryRun?: boolean;
  readonly now?: number;
}

export interface CacheGcResult {
  readonly removedObjects: number;
  readonly removedBytes: number;
  readonly removedIndexes: number;
  readonly removedOrphans: number;
  readonly orphanBytes: number;
  readonly retainedBytes: number;
  readonly scannedObjects: number;
  readonly dryRun: boolean;
}

export const DEFAULT_CACHE_MAX_BYTES = 2 * 1024 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
const SIBLING_CACHE_DIRS = ["preprocessed", "chunks", "checkpoints", "tts", "tmp", "media"] as const;

interface IndexFileState {
  readonly path: string;
  readonly hash: string;
  readonly shards: Map<number, Record<string, FrameCacheIndex["frames"][string]>>;
  index: FrameCacheIndex;
  modified: number;
}

async function listIndexFiles(indexDir: string): Promise<string[]> {
  return (await readdir(indexDir).catch(() => [])).filter((file) => file.endsWith(".json"));
}

async function loadIndexFiles(cacheDir: string): Promise<IndexFileState[]> {
  const indexDir = join(cacheDir, "index");
  const files = await listIndexFiles(indexDir);
  const states: IndexFileState[] = [];
  for (const file of files) {
    const path = join(indexDir, file);
    const hash = file.slice(0, -5);
    try {
      const [raw, info] = await Promise.all([readFile(path, "utf-8"), stat(path)]);
      const index = JSON.parse(raw) as FrameCacheIndex;
      if (index.version !== 2 || typeof index.frames !== "object") continue;
      const shards = new Map<number, Record<string, FrameCacheIndex["frames"][string]>>();
      for (const bucket of await listShardBuckets(cacheDir, hash)) {
        const frames = await loadShardFrames(cacheDir, hash, bucket);
        shards.set(bucket, frames);
        Object.assign(index.frames, frames);
      }
      states.push({ path, hash, shards, index, modified: info.mtimeMs });
    // Note: handled: best-effort operation; failure is non-fatal
    } catch {
      // Note: skip unreadable or corrupt cache index entry
      void 0;
    }
  }
  return states;
}

async function writeIndexAtomically(path: string, index: FrameCacheIndex): Promise<void> {
  await writeFileAtomic(path, JSON.stringify(index));
}

async function listSiblingFiles(cacheDir: string): Promise<Array<{ readonly path: string; readonly size: number; readonly mtimeMs: number }>> {
  const out: Array<{ readonly path: string; readonly size: number; readonly mtimeMs: number }> = [];
  const walk = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile()) {
        const st = await stat(fullPath).catch(() => null);
        if (st) out.push({ path: fullPath, size: st.size, mtimeMs: st.mtimeMs });
      }
    }
  };
  for (const sub of SIBLING_CACHE_DIRS) {
    await walk(join(cacheDir, sub));
  }
  return out;
}

async function listObjectFiles(cacheDir: string): Promise<Map<string, { path: string; size: number }>> {
  const objects = new Map<string, { path: string; size: number }>();
  const root = join(cacheDir, "objects");
  const prefixes = await readdir(root, { withFileTypes: true }).catch(() => []);
  for (const prefix of prefixes) {
    if (!prefix.isDirectory()) continue;
    const secondLevel = await readdir(join(root, prefix.name), { withFileTypes: true }).catch(() => []);
    for (const bucket of secondLevel) {
      if (!bucket.isDirectory()) continue;
      const files = await readdir(join(root, prefix.name, bucket.name), { withFileTypes: true }).catch(() => []);
      for (const file of files) {
        if (!file.isFile() || !file.name.endsWith(".raw")) continue;
        const fullPath = join(root, prefix.name, bucket.name, file.name);
        const info = await stat(fullPath).catch(() => null);
        objects.set(file.name.slice(0, -4), { path: fullPath, size: info?.size ?? 0 });
      }
    }
  }
  return objects;
}

function pruneIndexReferences(index: FrameCacheIndex, drop: (hash: string, frameKey: string) => boolean): boolean {
  let changed = false;
  for (const [frameKey, entry] of Object.entries(index.frames)) {
    if (!drop(entry.hash, frameKey)) continue;
    delete index.frames[frameKey];
    changed = true;
  }
  if (changed) {
    for (const [chunkKey, chunk] of Object.entries(index.chunks)) {
      const remaining = chunk.frames.filter((frameIndex) => index.frames[String(frameIndex)] !== undefined);
      if (remaining.length === chunk.frames.length) continue;
      if (remaining.length === 0) delete index.chunks[chunkKey];
      else index.chunks[chunkKey] = { ...chunk, frames: remaining };
    }
  }
  return changed;
}

export async function collectFrameCacheGarbage(options: CacheGcOptions): Promise<CacheGcResult> {
  const now = options.now ?? Date.now();
  const maxSizeBytes = options.maxSizeBytes ?? DEFAULT_CACHE_MAX_BYTES;
  const maxAgeDays = options.maxAgeDays;
  const dryRun = options.dryRun === true;
  const states = await loadIndexFiles(options.cacheDir);

  const objects = await listObjectFiles(options.cacheDir);
  const accessByHash = new Map<string, number>();
  const sizeByHash = new Map<string, number>();
  for (const state of states) {
    for (const entry of Object.values(state.index.frames)) {
      accessByHash.set(entry.hash, Math.max(accessByHash.get(entry.hash) ?? 0, entry.access));
      if (!sizeByHash.has(entry.hash)) {
        sizeByHash.set(entry.hash, objects.get(entry.hash)?.size ?? entry.size);
      }
    }
    for (const chunk of Object.values(state.index.chunks)) {
      if (!chunk.payloadHash) continue;
      accessByHash.set(chunk.payloadHash, Math.max(accessByHash.get(chunk.payloadHash) ?? 0, chunk.timestamp));
      sizeByHash.set(chunk.payloadHash, objects.get(chunk.payloadHash)?.size ?? chunk.payloadSize ?? 0);
    }
  }

  const evicted = new Set<string>();
  let removedIndexes = 0;

  if (maxAgeDays !== undefined) {
    const cutoff = now - maxAgeDays * DAY_MS;
    for (const state of states) {
      const referenced = Object.values(state.index.frames);
      const chunks = Object.values(state.index.chunks);
      const framesStale = referenced.length === 0 || referenced.every((entry) => entry.access < cutoff);
      const chunksStale = chunks.length === 0 || chunks.every((chunk) => chunk.timestamp < cutoff);
      if (!framesStale || !chunksStale) continue;
      for (const entry of referenced) {
        const lastAccess = accessByHash.get(entry.hash) ?? 0;
        if (lastAccess < cutoff) evicted.add(entry.hash);
      }
      for (const chunk of chunks) {
        if (!chunk.payloadHash) continue;
        const lastAccess = accessByHash.get(chunk.payloadHash) ?? 0;
        if (lastAccess < cutoff) evicted.add(chunk.payloadHash);
      }
      removedIndexes += 1;
      if (!dryRun) {
        await rm(state.path, { force: true });
        await rm(join(options.cacheDir, "shards", state.hash), { recursive: true, force: true }).catch(() => undefined);
      }
      state.index.frames = {};
      state.index.chunks = {};
    }
  }

  const referencedBytes = [...sizeByHash.entries()]
    .filter(([hash]) => !evicted.has(hash))
    .reduce((sum, [, size]) => sum + size, 0);

  if (referencedBytes > maxSizeBytes) {
    const candidates = [...accessByHash.entries()]
      .filter(([hash]) => !evicted.has(hash))
      .sort((left, right) => left[1] - right[1]);
    let remaining = referencedBytes;
    for (const [hash] of candidates) {
      if (remaining <= maxSizeBytes) break;
      evicted.add(hash);
      remaining -= sizeByHash.get(hash) ?? 0;
    }
  }

  let removedObjects = 0;
  let removedBytes = 0;
  for (const hash of evicted) {
    const entry = objects.get(hash);
    if (!entry) continue;
    removedObjects += 1;
    removedBytes += entry.size;
    if (!dryRun) await rm(entry.path, { force: true });
  }

  let removedOrphans = 0;
  let orphanBytes = 0;
  if (options.deleteOrphans === true) {
    const activeHashes = new Set<string>();
    for (const state of states) {
      for (const entry of Object.values(state.index.frames)) activeHashes.add(entry.hash);
      for (const chunk of Object.values(state.index.chunks)) if (chunk.payloadHash) activeHashes.add(chunk.payloadHash);
    }
    for (const [hash, entry] of objects) {
      if (!activeHashes.has(hash) && !evicted.has(hash)) {
        removedOrphans += 1;
        orphanBytes += entry.size;
        if (!dryRun) await rm(entry.path, { force: true });
      }
    }
  }

  if (evicted.size > 0) {
    const reloaded = await loadIndexFiles(options.cacheDir);
    for (const state of reloaded) {
      let shardChanged = false;
      for (const [bucket, bucketFrames] of state.shards) {
        let bucketDirty = false;
        for (const [fk, entry] of Object.entries(bucketFrames)) {
          if (evicted.has(entry.hash)) {
            delete bucketFrames[fk];
            bucketDirty = true;
            shardChanged = true;
          }
        }
        if (bucketDirty && !dryRun) {
          await writeShardFrames(options.cacheDir, state.hash, bucket, bucketFrames);
        }
      }
      const changed = pruneIndexReferences(state.index, (hash) => evicted.has(hash));
      if ((changed || shardChanged) && !dryRun) {
        const cleanManifest: FrameCacheIndex = { ...state.index, frames: {} };
        await writeIndexAtomically(state.path, state.shards.size > 0 ? cleanManifest : state.index);
      }
    }
  }

  let retainedBytes = 0;
  let scannedObjects = 0;
  for (const [hash, entry] of objects) {
    scannedObjects += 1;
    if (evicted.has(hash)) continue;
    retainedBytes += entry.size;
    void hash;
  }

  const removedSiblingPaths = new Set<string>();
  const siblingFiles = await listSiblingFiles(options.cacheDir);
  if (maxAgeDays !== undefined) {
    const cutoff = now - maxAgeDays * DAY_MS;
    for (const file of siblingFiles) {
      if (file.mtimeMs >= cutoff) continue;
      removedObjects += 1;
      removedBytes += file.size;
      removedSiblingPaths.add(file.path);
      if (!dryRun) await rm(file.path, { force: true }).catch(() => undefined);
    }
  }
  const activeSiblings = siblingFiles.filter((file) => !removedSiblingPaths.has(file.path));
  let totalRetained = retainedBytes + activeSiblings.reduce((sum, f) => sum + f.size, 0);
  if (totalRetained > maxSizeBytes) {
    for (const file of [...activeSiblings].sort((a, b) => a.mtimeMs - b.mtimeMs)) {
      if (totalRetained <= maxSizeBytes) break;
      totalRetained -= file.size;
      removedObjects += 1;
      removedBytes += file.size;
      if (!dryRun) await rm(file.path, { force: true }).catch(() => undefined);
    }
  }
  retainedBytes = Math.max(0, totalRetained);

  return { removedObjects, removedBytes, removedIndexes, removedOrphans, orphanBytes, retainedBytes, scannedObjects, dryRun };
}

export async function pruneStaleEntries(
  cacheDir: string,
  maxAgeDays: number,
  options: Omit<CacheGcOptions, "cacheDir" | "maxAgeDays"> = {},
): Promise<CacheGcResult> {
  return collectFrameCacheGarbage({ ...options, cacheDir, maxAgeDays });
}

export async function enforceCacheQuota(
  cacheDir: string,
  maxSizeBytes: number,
  options: Omit<CacheGcOptions, "cacheDir" | "maxSizeBytes"> = {},
): Promise<CacheGcResult> {
  return collectFrameCacheGarbage({ ...options, cacheDir, maxSizeBytes });
}

export function formatCacheGcResult(result: CacheGcResult): string {
  const megabytes = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(2)}MB`;
  const prefix = result.dryRun ? "would remove" : "removed";
  return `${prefix} ${result.removedObjects} object(s) (${megabytes(result.removedBytes)}), ${result.removedIndexes} stale index file(s); retained ${megabytes(result.retainedBytes)} across ${result.scannedObjects} object(s)`;
}

export function objectFilePath(cacheDir: string, hash: string): string {
  return objectPath(cacheDir, hash);
}

export const DEFAULT_CACHE_DIR_LIMIT_BYTES = DEFAULT_CACHE_MAX_BYTES;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface RenderCacheGcOptions {
  readonly maxSizeBytes?: number;
  readonly maxAgeMs?: number;
}

export interface RenderCacheGcResult {
  readonly bytesReclaimed: number;
  readonly filesDeleted: number;
}

export async function runCacheGarbageCollection(context: {
  readonly objectsDir: string;
  readonly options?: RenderCacheGcOptions;
}): Promise<RenderCacheGcResult> {
  const cacheDir = dirname(context.objectsDir);
  const maxAgeDays = context.options?.maxAgeMs !== undefined && context.options.maxAgeMs > 0
    ? context.options.maxAgeMs / MS_PER_DAY
    : undefined;
  const result = await collectFrameCacheGarbage({
    cacheDir,
    maxSizeBytes: context.options?.maxSizeBytes ?? DEFAULT_CACHE_DIR_LIMIT_BYTES,
    maxAgeDays,
    deleteOrphans: true,
  });
  return {
    bytesReclaimed: result.removedBytes + result.orphanBytes,
    filesDeleted: result.removedObjects + result.removedIndexes + result.removedOrphans,
  };
}
