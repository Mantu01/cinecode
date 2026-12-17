import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { createError, ErrorCode } from "../errors/index.js";
import { recordDegradation } from "../errors/degradations.js";
import { writeFileAtomic } from "../shared/atomic-fs.js";
import type { FrameCacheIndex, FrameCacheIndexEntry } from "./cache-index.js";

const deflateRawAsync = promisify(zlib.deflateRaw);
const inflateRawAsync = promisify(zlib.inflateRaw);

export const SHARD_BUCKET_SIZE = 64;

const BLOB_MAGIC = Buffer.from("CCF2", "ascii");
const BLOB_HEADER_BYTES = 13;
const BLOB_RAW = 0;
const BLOB_DEFLATE = 1;
const MIN_BLOB_COMPRESS_BYTES = 1024;

export interface ShardFileData {
  readonly version: 1;
  readonly bucket: number;
  frames: Record<string, FrameCacheIndexEntry>;
}

export function shardBucketForFrame(frameIndex: number): number {
  return Math.floor(Math.max(0, frameIndex) / SHARD_BUCKET_SIZE);
}

export function shardDirPath(cacheDir: string, compositionHash: string): string {
  return join(cacheDir, "shards", compositionHash);
}

export function shardFilePath(cacheDir: string, compositionHash: string, bucket: number): string {
  return join(shardDirPath(cacheDir, compositionHash), `${bucket}.json`);
}

export async function listShardBuckets(cacheDir: string, compositionHash: string): Promise<number[]> {
  const entries = await readdir(shardDirPath(cacheDir, compositionHash)).catch(() => []);
  return entries
    .filter((f) => f.endsWith(".json"))
    .map((f) => Number.parseInt(f.slice(0, -5), 10))
    .filter((n) => Number.isInteger(n) && n >= 0)
    .sort((a, b) => a - b);
}

export async function loadShardFrames(
  cacheDir: string,
  compositionHash: string,
  bucket: number,
): Promise<Record<string, FrameCacheIndexEntry>> {
  try {
    const raw = await readFile(shardFilePath(cacheDir, compositionHash, bucket), "utf-8");
    const parsed = JSON.parse(raw) as Partial<ShardFileData>;
    if (parsed && parsed.version === 1 && parsed.frames && typeof parsed.frames === "object") {
      return parsed.frames;
    }
  } catch {
    // Note: handled: missing or corrupt shard starts clean
  }
  return {};
}

export async function writeShardFrames(
  cacheDir: string,
  compositionHash: string,
  bucket: number,
  frames: Record<string, FrameCacheIndexEntry>,
): Promise<void> {
  const dir = shardDirPath(cacheDir, compositionHash);
  await mkdir(dir, { recursive: true });
  const payload: ShardFileData = { version: 1, bucket, frames };
  await writeFileAtomic(shardFilePath(cacheDir, compositionHash, bucket), JSON.stringify(payload));
}

function checksum32(buf: Buffer): number {
  return createHash("sha256").update(buf).digest().readUInt32BE(0);
}

/** Fast-compresses individual cached frame payloads with magic, raw length, and 32-bit digest header. */
export function compressFrameBlob(buffer: Buffer): Buffer {
  let codec = BLOB_RAW;
  let body = buffer;
  if (buffer.length >= MIN_BLOB_COMPRESS_BYTES) {
    try {
      const deflated = zlib.deflateRawSync(buffer, { level: 1 });
      if (deflated.length + BLOB_HEADER_BYTES < buffer.length) {
        codec = BLOB_DEFLATE;
        body = deflated;
      }
    } catch {
      // Note: handled: fallback keeps uncompressed frame buffer intact
    }
  }
  const out = Buffer.allocUnsafe(BLOB_HEADER_BYTES + body.length);
  BLOB_MAGIC.copy(out, 0);
  out.writeUInt8(codec, 4);
  out.writeUInt32BE(buffer.length, 5);
  out.writeUInt32BE(checksum32(buffer), 9);
  body.copy(out, BLOB_HEADER_BYTES);
  return out;
}

/** Asynchronously fast-compresses a frame payload without blocking the event loop. */
export async function compressFrameBlobAsync(buffer: Buffer): Promise<Buffer> {
  let codec = BLOB_RAW;
  let body = buffer;
  if (buffer.length >= MIN_BLOB_COMPRESS_BYTES) {
    try {
      const deflated = await deflateRawAsync(buffer, { level: 3 });
      if (deflated.length + BLOB_HEADER_BYTES < buffer.length) {
        codec = BLOB_DEFLATE;
        body = deflated;
      }
    } catch {
      // Note: handled: fallback keeps uncompressed frame buffer intact
    }
  }
  const out = Buffer.allocUnsafe(BLOB_HEADER_BYTES + body.length);
  BLOB_MAGIC.copy(out, 0);
  out.writeUInt8(codec, 4);
  out.writeUInt32BE(buffer.length, 5);
  out.writeUInt32BE(checksum32(buffer), 9);
  body.copy(out, BLOB_HEADER_BYTES);
  return out;
}

/** Asynchronously decompresses a `CCF2` frame blob after checksum verification. */
function parseBlobMeta(stored: Buffer, expectedSize?: number): { codec: number; rawLen: number; expectedCsum: number; body: Buffer } | null {
  if (stored.length >= BLOB_HEADER_BYTES && stored.subarray(0, 4).equals(BLOB_MAGIC)) {
    return {
      codec: stored.readUInt8(4),
      rawLen: stored.readUInt32BE(5),
      expectedCsum: stored.readUInt32BE(9),
      body: stored.subarray(BLOB_HEADER_BYTES),
    };
  }
  if (expectedSize !== undefined && stored.length < expectedSize) {
    throw createError(ErrorCode.CC4007, { path: "cache-shard", reason: `Cached raw frame truncated (${stored.length} < ${expectedSize})` });
  }
  return null;
}

function verifyBlobPayload(raw: Buffer, rawLen: number, expectedCsum: number, expectedSize?: number): Buffer {
  if (raw.length !== rawLen || (expectedSize !== undefined && raw.length !== expectedSize)) {
    throw createError(ErrorCode.CC4007, { path: "cache-shard", reason: `Cached frame blob size mismatch (${raw.length} !== ${expectedSize ?? rawLen})` });
  }
  if (checksum32(raw) !== expectedCsum) {
    throw createError(ErrorCode.CC4007, { path: "cache-shard", reason: "Cached frame blob checksum mismatch" });
  }
  return raw;
}

/** Async version of `decompressFrameBlob` so chunk pre-warms stay off the event loop. */
export async function decompressFrameBlobAsync(stored: Buffer, expectedSize?: number): Promise<Buffer> {
  const meta = parseBlobMeta(stored, expectedSize);
  if (!meta) return stored;
  let raw: Buffer;
  if (meta.codec === BLOB_RAW) raw = meta.body;
  else if (meta.codec === BLOB_DEFLATE) raw = await inflateRawAsync(meta.body);
  else throw createError(ErrorCode.CC4007, { path: "cache-shard", reason: `Unsupported cached frame blob codec ${meta.codec}` });
  return verifyBlobPayload(raw, meta.rawLen, meta.expectedCsum, expectedSize);
}

/** Decompresses a `CCF2` frame blob (or returns legacy raw buffers unchanged) after checksum verification. */
export function decompressFrameBlob(stored: Buffer, expectedSize?: number): Buffer {
  const meta = parseBlobMeta(stored, expectedSize);
  if (!meta) return stored;
  let raw: Buffer;
  if (meta.codec === BLOB_RAW) raw = meta.body;
  else if (meta.codec === BLOB_DEFLATE) raw = zlib.inflateRawSync(meta.body);
  else throw createError(ErrorCode.CC4007, { path: "cache-shard", reason: `Unsupported cached frame blob codec ${meta.codec}` });
  return verifyBlobPayload(raw, meta.rawLen, meta.expectedCsum, expectedSize);
}

export async function flushDirtyShardMap(
  cacheDir: string,
  shardCache: Map<string, Map<number, Record<string, FrameCacheIndexEntry>>>,
  dirtyShards: Map<string, Set<number>>,
): Promise<void> {
  const writes: Promise<void>[] = [];
  for (const [compHash, buckets] of dirtyShards) {
    const compShards = shardCache.get(compHash);
    if (!compShards) continue;
    for (const bucket of buckets) {
      const frames = compShards.get(bucket);
      if (frames) writes.push(writeShardFrames(cacheDir, compHash, bucket, frames));
    }
  }
  dirtyShards.clear();
  await Promise.all(writes);
}

export async function computeShardedRenderCacheStats(
  cacheDir: string,
  hashes: readonly string[],
  loadEntries: (hash: string) => Promise<readonly FrameCacheIndexEntry[]>,
  objectPathFn: (dir: string, objHash: string) => string,
): Promise<{ entries: number; totalFrames: number; sizeBytes: number }> {
  let totalFrames = 0;
  let sizeBytes = 0;
  const seen = new Set<string>();
  for (const hash of hashes) {
    const entries = await loadEntries(hash);
    totalFrames += entries.length;
    for (const entry of entries) seen.add(entry.hash);
  }
  for (const objHash of seen) {
    const info = await stat(objectPathFn(cacheDir, objHash)).catch(() => null);
    if (info) sizeBytes += info.size;
  }
  return { entries: hashes.length, totalFrames, sizeBytes };
}

export async function loadManifestIndexFile(
  path: string,
  compositionHash: string,
  compositionId: string,
): Promise<FrameCacheIndex> {
  try {
    const raw = await readFile(path, "utf-8");
    const parsed = JSON.parse(raw) as FrameCacheIndex;
    if (parsed.version === 2 && typeof parsed.frames === "object") return parsed;
    recordDegradation({
      code: "CC4007",
      what: "render cache index ignored",
      reason: `unsupported index version ${String((parsed as { version?: unknown }).version)}`,
      input: path,
      instead: "frames are recomputed for this composition",
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      recordDegradation({
        code: "CC4007",
        what: "render cache index unreadable",
        reason: error instanceof Error ? error.message : String(error),
        input: path,
        instead: "frames are recomputed for this composition",
      });
    }
  }
  return { version: 2, compositionId, compositionHash, frames: {}, chunks: {} };
}

export async function listJsonHashes(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).filter((file) => file.endsWith(".json"));
  } catch (error) {
    recordDegradation({
      code: "CC4007",
      what: "render cache index directory unreadable",
      reason: error instanceof Error ? error.message : String(error),
      input: dir,
      instead: "cache statistics and invalidation act on an empty index",
    });
    return [];
  }
}
