import { rm } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "../shared/atomic-fs.js";
import type { FrameCacheIndex, FrameCacheIndexEntry } from "./cache-types.js";
import {
  flushDirtyShardMap,
  listJsonHashes,
  listShardBuckets,
  loadManifestIndexFile,
  loadShardFrames,
  shardDirPath,
} from "./cache-shards.js";

export interface CacheIndexState {
  readonly cacheDir: string;
  readonly indexDir: string;
  readonly indexes: Map<string, FrameCacheIndex>;
  readonly shardCache: Map<string, Map<number, Record<string, FrameCacheIndexEntry>>>;
  readonly dirtyIndexes: Set<string>;
  readonly dirtyShards: Map<string, Set<number>>;
}

export function indexFileFor(indexDir: string, compositionHash: string): string {
  return join(indexDir, `${compositionHash}.json`);
}

export async function ensureCacheIndex(
  state: CacheIndexState,
  compositionHash: string,
  compositionId = "unknown",
): Promise<FrameCacheIndex> {
  const cached = state.indexes.get(compositionHash);
  if (cached) return cached;
  const index = await loadManifestIndexFile(indexFileFor(state.indexDir, compositionHash), compositionHash, compositionId);
  state.indexes.set(compositionHash, index);
  return index;
}

export async function ensureCacheBucket(
  state: CacheIndexState,
  compositionHash: string,
  bucket: number,
): Promise<Record<string, FrameCacheIndexEntry>> {
  let compShards = state.shardCache.get(compositionHash);
  if (!compShards) {
    compShards = new Map();
    state.shardCache.set(compositionHash, compShards);
  }
  const cached = compShards.get(bucket);
  if (cached) return cached;
  const loaded = await loadShardFrames(state.cacheDir, compositionHash, bucket);
  compShards.set(bucket, loaded);
  return loaded;
}

export async function flushCacheIndexes(state: CacheIndexState): Promise<void> {
  const hashes = [...state.dirtyIndexes];
  state.dirtyIndexes.clear();
  await Promise.all([
    flushDirtyShardMap(state.cacheDir, state.shardCache, state.dirtyShards),
    ...hashes.map(async (hash) => {
      const index = state.indexes.get(hash);
      if (!index) return;
      await writeFileAtomic(indexFileFor(state.indexDir, hash), JSON.stringify(index));
    }),
  ]);
}

export async function collectAllCacheFrameEntries(
  state: CacheIndexState,
  compositionHash: string,
): Promise<FrameCacheIndexEntry[]> {
  const index = await ensureCacheIndex(state, compositionHash);
  const out = new Map<string, FrameCacheIndexEntry>(Object.entries(index.frames));
  const diskBuckets = await listShardBuckets(state.cacheDir, compositionHash);
  const memBuckets = state.shardCache.get(compositionHash)?.keys() ?? [];
  for (const bucketNum of new Set([...diskBuckets, ...memBuckets])) {
    const bucket = await ensureCacheBucket(state, compositionHash, bucketNum);
    for (const [k, v] of Object.entries(bucket)) out.set(k, v);
  }
  return [...out.values()];
}

export async function collectReferencedCacheHashes(state: CacheIndexState): Promise<Set<string>> {
  const hashes = new Set<string>();
  for (const file of await listJsonHashes(state.indexDir)) {
    const hash = file.slice(0, -5);
    const index = await ensureCacheIndex(state, hash);
    for (const entry of await collectAllCacheFrameEntries(state, hash)) hashes.add(entry.hash);
    for (const chunk of Object.values(index.chunks)) {
      if (chunk.payloadHash) hashes.add(chunk.payloadHash);
    }
  }
  return hashes;
}

export async function invalidateCacheComposition(
  state: CacheIndexState,
  compositionHash: string,
  objectPathFn: (dir: string, objHash: string) => string,
): Promise<void> {
  const index = await ensureCacheIndex(state, compositionHash);
  const entries = await collectAllCacheFrameEntries(state, compositionHash);
  const hashes = new Set(entries.map((entry) => entry.hash));
  for (const chunk of Object.values(index.chunks)) {
    if (chunk.payloadHash) hashes.add(chunk.payloadHash);
  }
  state.indexes.delete(compositionHash);
  state.shardCache.delete(compositionHash);
  state.dirtyIndexes.delete(compositionHash);
  state.dirtyShards.delete(compositionHash);
  await rm(indexFileFor(state.indexDir, compositionHash), { force: true });
  await rm(shardDirPath(state.cacheDir, compositionHash), { recursive: true, force: true });
  const remaining = await collectReferencedCacheHashes(state);
  for (const hash of hashes) {
    if (remaining.has(hash)) continue;
    await rm(objectPathFn(state.cacheDir, hash), { force: true });
  }
}

export function createWriteConcurrencyLimiter(maxConcurrent = 4): <T>(fn: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiters: Array<() => void> = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= maxConcurrent) {
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    active += 1;
    try {
      return await fn();
    } finally {
      active -= 1;
      const next = waiters.shift();
      if (next) next();
    }
  };
}

export async function flushDeferredLruUpdates(
  state: CacheIndexState,
  pendingIndexes: Set<string>,
  pendingShards: Map<string, Set<number>>,
): Promise<void> {
  for (const hash of pendingIndexes) state.dirtyIndexes.add(hash);
  for (const [hash, buckets] of pendingShards) {
    for (const bucket of buckets) {
      let set = state.dirtyShards.get(hash);
      if (!set) {
        set = new Set();
        state.dirtyShards.set(hash, set);
      }
      set.add(bucket);
    }
  }
  pendingIndexes.clear();
  pendingShards.clear();
  await flushCacheIndexes(state);
}
