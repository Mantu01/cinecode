import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { recordDegradation } from "../errors/degradations.js";
import { writeFileAtomic } from "../shared/atomic-fs.js";
import { normalizeTextLineEndings } from "../shared/path-guard.js";
import {
  flushDirtyShardMap,
  listJsonHashes,
  listShardBuckets,
  loadManifestIndexFile,
  loadShardFrames,
  shardDirPath,
} from "./cache-shards.js";

export interface FrameCacheIndexEntry {
  readonly hash: string;
  readonly size: number;
  readonly access: number;
  readonly chunkIndex?: number;
  readonly offset?: number;
}

export interface FrameCacheIndex {
  readonly version: 2;
  readonly compositionId: string;
  readonly compositionHash: string;
  frames: Record<string, FrameCacheIndexEntry>;
  chunks: Record<string, { readonly frames: readonly number[]; readonly timestamp: number; readonly payloadHash?: string; readonly payloadSize?: number }>;
}

export interface RenderCacheEntry {
  readonly key: string;
  readonly frames: readonly { readonly index: number; readonly length?: number; readonly buffer?: Buffer }[];
  readonly timestamp: number;
  readonly compositionHash: string;
  readonly chunkIndex: number;
}

export interface RenderCacheStats {
  readonly entries: number;
  readonly totalFrames: number;
  readonly sizeBytes: number;
}

export interface CanonicalState {
  opaque: string[];
  ephemeral: string[];
  moduleBacked: boolean;
}

export function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export function digestOf(value: unknown): string {
  return hashText(canonicalJsonString(value));
}

function compareKeys(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function findFunctionValuedProperty(value: unknown, path: string = ""): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "function") return path || "anonymous";
  if (typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const match = findFunctionValuedProperty(value[i], `${path}[${i}]`);
      if (match) return match;
    }
    return null;
  }
  for (const [key, val] of Object.entries(value)) {
    const currentPath = path ? `${path}.${key}` : key;
    const match = findFunctionValuedProperty(val, currentPath);
    if (match) return match;
  }
  return null;
}

function functionIdentity(
  fn: (...args: never[]) => unknown,
  path: string,
  state: CanonicalState,
): { readonly __opaqueFunction: true; readonly name: string; readonly sourceDigest: string } {
  const source = normalizeTextLineEndings(Function.prototype.toString.call(fn));
  const nativeBody = /\{\s*\[native code\]\s*\}/.test(source);
  const label = `${path}:${fn.name || "anonymous"}`;
  state.opaque.push(label);
  if (!state.moduleBacked || nativeBody) state.ephemeral.push(label);
  return { __opaqueFunction: true, name: fn.name || "anonymous", sourceDigest: hashText(source) };
}

export function canonicalize(value: unknown, path: string, state: CanonicalState): unknown {
  if (value === null) return null;
  if (typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number") {
    if (Number.isNaN(value)) return { __num: "NaN" };
    if (value === Infinity) return { __num: "Inf" };
    if (value === -Infinity) return { __num: "-Inf" };
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value === "bigint") return { __bigint: value.toString() };
  if (typeof value === "function") return functionIdentity(value as (...args: never[]) => unknown, path, state);
  if (Array.isArray(value)) return value.map((item, i) => canonicalize(item, `${path}[${i}]`, state));
  if (Buffer.isBuffer(value)) return { __buffer: createHash("sha256").update(value).digest("hex").slice(0, 16), bytes: value.length };
  if (ArrayBuffer.isView(value)) {
    const view = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    return { __view: value.constructor?.name ?? "ArrayBufferView", sha: createHash("sha256").update(view).digest("hex").slice(0, 16) };
  }
  if (value instanceof Date) {
    state.ephemeral.push(`${path}:Date`);
    recordDegradation({ code: "CC1009", what: "non-deterministic Date instance in cache identity", reason: `Date value at ${path}`, instead: "normalized ISO timestamp used" });
    return { __date: Number.isNaN(value.getTime()) ? "invalid" : value.toISOString() };
  }
  if (value instanceof RegExp) return { __regexp: value.source, flags: value.flags };
  if (value instanceof Set) return { __set: [...value].map((item, i) => canonicalize(item, `${path}.Set[${i}]`, state)) };
  if (value instanceof Map) {
    const entries = [...value.entries()].map(([k, v], i) => [canonicalize(k, `${path}.MapKey[${i}]`, state), canonicalize(v, `${path}.MapVal[${i}]`, state)] as const);
    entries.sort((a, b) => compareKeys(JSON.stringify(a[0]), JSON.stringify(b[0])));
    return { __map: entries };
  }
  if (typeof value !== "object") return undefined;
  const sorted: Record<string, unknown> = {};
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record).sort(compareKeys)) {
    if (record[key] === undefined) continue;
    sorted[key] = canonicalize(record[key], path ? `${path}.${key}` : key, state);
  }
  return sorted;
}

export function canonicalJsonString(value: unknown): string {
  return JSON.stringify(canonicalize(value, "", { opaque: [], ephemeral: [], moduleBacked: false }));
}

export function summarizeForHash(composition: unknown): unknown {
  const comp = composition as { rootTimeline?: { tracks?: unknown[] } };
  const tracks = comp?.rootTimeline?.tracks;
  if (!Array.isArray(tracks)) return composition;
  const summarizedTracks = tracks.map((track) => {
    const t = track as { kind?: string; clips?: unknown[] };
    if (t.kind !== "audio" || !Array.isArray(t.clips)) return track;
    return {
      ...t,
      clips: t.clips.map((clip) => {
        const c = clip as { buffer?: { data?: unknown; sampleRate?: number; channels?: number; length?: number } };
        if (!c.buffer) return clip;
        const { data, sampleRate, channels, length } = c.buffer;
        const bytes = ArrayBuffer.isView(data as ArrayBufferView)
          ? Buffer.from((data as ArrayBufferView).buffer, (data as ArrayBufferView).byteOffset, (data as ArrayBufferView).byteLength)
          : Buffer.alloc(0);
        return { ...c, buffer: `sr=${sampleRate},ch=${channels},len=${length},sha=${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}` };
      }),
    };
  });
  return { ...comp, rootTimeline: { ...(comp.rootTimeline as object), tracks: summarizedTracks } };
}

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
