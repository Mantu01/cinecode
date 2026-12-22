import { createHash } from "node:crypto";
import { readFile, rm, stat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { writeFileAtomic } from "../shared/atomic-fs.js";
import { getGlobalCacheService } from "../pipeline/global-cache.js";
import { MediaFrameLru, mediaFrameLegacyPath, mediaFrameShardedPath } from "./lru.js";
import { canonicalPathIdentity } from "./paths.js";
import {
  computeRemoteFilePath,
  getCachedAudioBuffer,
  getCachedRemoteBuffer,
  safeMkdir,
  setCachedAudioBuffer,
  setCachedRemoteBuffer,
  type CachedAudioResult,
} from "./cache-helpers.js";
export type { CachedAudioResult };

const deflateRawAsync = promisify(zlib.deflateRaw);
const inflateRawAsync = promisify(zlib.inflateRaw);
const CCMC_MAGIC = Buffer.from("CCMC", "ascii");
const CCMC_VERSION = 2;
const CCMC_HEADER_BYTES = 10;
const CCMC_CODEC_RAW = 0;
const CCMC_CODEC_DEFLATE = 1;
const MIN_MEDIA_FRAME_COMPRESS_BYTES = 1024;

async function encodeMediaFrameBlob(raw: Buffer): Promise<Buffer> {
  if (raw.length < MIN_MEDIA_FRAME_COMPRESS_BYTES) return raw;
  try {
    const deflated = await deflateRawAsync(raw, { level: 3 });
    if (deflated.length + CCMC_HEADER_BYTES >= raw.length) return raw;
    const out = Buffer.allocUnsafe(CCMC_HEADER_BYTES + deflated.length);
    CCMC_MAGIC.copy(out, 0);
    out.writeUInt8(CCMC_VERSION, 4);
    out.writeUInt8(CCMC_CODEC_DEFLATE, 5);
    out.writeUInt32BE(raw.length, 6);
    deflated.copy(out, CCMC_HEADER_BYTES);
    return out;
  } catch {
    // Note: handled: compression failure keeps raw frame buffer usable
    return raw;
  }
}

async function decodeMediaFrameBlob(stored: Buffer): Promise<Buffer | null> {
  if (stored.length >= CCMC_HEADER_BYTES && stored.subarray(0, 4).equals(CCMC_MAGIC)) {
    const version = stored.readUInt8(4);
    const codec = stored.readUInt8(5);
    const rawLength = stored.readUInt32BE(6);
    if (version !== CCMC_VERSION) return null;
    const body = stored.subarray(CCMC_HEADER_BYTES);
    try {
      const raw = codec === CCMC_CODEC_DEFLATE
        ? await inflateRawAsync(body)
        : codec === CCMC_CODEC_RAW
          ? body
          : null;
      return raw && raw.length === rawLength ? raw : null;
    } catch {
      // Note: handled: corrupt compressed media frame treated as cache miss
      return null;
    }
  }
  return stored;
}

export interface MediaMetadata {
  readonly duration: number;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly hasAudio: boolean;
  readonly sampleRate?: number;
  readonly channels?: number;
  readonly videoCodec?: string;
  readonly audioCodec?: string;
  readonly pixelFormat?: string;
  readonly keyframes?: readonly number[];
}

export interface CacheEntry<T> {
  readonly key: string;
  readonly value: T;
  readonly timestamp: number;
  readonly fileMtime: number;
  readonly fileSize: number;
  readonly sourcePath?: string;
}

export interface FrameCacheKeyOptions {
  readonly width?: number;
  readonly height?: number;
  readonly pixFmt?: string;
  readonly mtimeMs?: number;
  readonly size?: number;
}

const DEFAULT_MAX_FRAMES = 2048;
const DEFAULT_MAX_FRAME_BYTES = 512 * 1024 * 1024;

export class MediaCache {
  private readonly cacheDir: string;
  private readonly metadataDir: string;
  private readonly frameDir: string;
  private readonly audioDir: string;
  private readonly remoteDir: string;
  private readonly frameLru: MediaFrameLru;
  private hits = 0;
  private misses = 0;
  private metadataDirReady = false;

  constructor(cacheDir: string, maxFrames = DEFAULT_MAX_FRAMES, maxFrameBytes = DEFAULT_MAX_FRAME_BYTES) {
    this.cacheDir = cacheDir;
    this.metadataDir = join(cacheDir, "metadata");
    this.frameDir = join(cacheDir, "frames");
    this.audioDir = join(cacheDir, "audio");
    this.remoteDir = join(cacheDir, "remote");
    this.frameLru = new MediaFrameLru(this.frameDir, maxFrames, maxFrameBytes);
  }

  async initialize(): Promise<void> {
    await safeMkdir(this.metadataDir);
    this.metadataDirReady = true;
    await safeMkdir(this.frameDir);
    await safeMkdir(this.audioDir);
    await safeMkdir(this.remoteDir);
    await this.frameLru.load();
    getGlobalCacheService().registerDiskCache({
      name: `media-cache:${this.cacheDir}`,
      cacheDir: this.cacheDir,
      measureBytes: () => this.frameLru.bytes,
      evictToBytes: (targetBytes) => this.frameLru.evictToBytes(targetBytes),
    });
  }

  private getCacheKey(filePath: string, extra: string = ""): string {
    const identity = canonicalPathIdentity(filePath);
    return createHash("sha256").update(identity).update(extra).digest("hex");
  }

  private frameVariantKey(
    filePath: string,
    frameIndex: number,
    fileStat: { mtimeMs: number; size: number },
    options?: FrameCacheKeyOptions,
  ): string {
    const mtime = options?.mtimeMs ?? fileStat.mtimeMs;
    const size = options?.size ?? fileStat.size;
    const w = options?.width ?? 0;
    const h = options?.height ?? 0;
    const pixFmt = options?.pixFmt ?? "rgba";
    return this.getCacheKey(filePath, `|m=${mtime}|s=${size}|w=${w}|h=${h}|f=${pixFmt}|i=${frameIndex}`);
  }

  async getMetadata(filePath: string): Promise<MediaMetadata | null> {
    const fileStat = await stat(filePath).catch(() => null);
    if (!fileStat) return null;

    const key = this.getCacheKey(filePath);
    const cachePath = join(this.metadataDir, `${key}.json`);
    try {
      const content = await readFile(cachePath, "utf-8");
      const entry: CacheEntry<MediaMetadata> = JSON.parse(content);
      if (entry.fileMtime === fileStat.mtimeMs && entry.fileSize === fileStat.size) {
        this.hits += 1;
        return entry.value;
      }
    } catch { // Note: handled: optional value absent; caller handles the fallback
      this.misses += 1;
      return null;
    }
    this.misses += 1;
    return null;
  }

  async setMetadata(filePath: string, metadata: MediaMetadata): Promise<void> {
    if (!this.metadataDirReady) {
      await safeMkdir(this.metadataDir);
      this.metadataDirReady = true;
    }
    const fileStat = await stat(filePath);
    const key = this.getCacheKey(filePath);
    const cachePath = join(this.metadataDir, `${key}.json`);
    const entry: CacheEntry<MediaMetadata> = {
      key,
      value: metadata,
      timestamp: Date.now(),
      fileMtime: fileStat.mtimeMs,
      fileSize: fileStat.size,
      sourcePath: filePath,
    };
    await writeFileAtomic(cachePath, JSON.stringify(entry));
  }

  private async readCachedFrameByKey(key: string, sourceId: string): Promise<Buffer | null> {
    const shardedPath = mediaFrameShardedPath(this.frameDir, key);
    const legacyPath = mediaFrameLegacyPath(this.frameDir, key);
    for (const candidate of [shardedPath, legacyPath]) {
      try {
        const stored = await readFile(candidate);
        const decoded = await decodeMediaFrameBlob(stored);
        if (!decoded) {
          await rm(candidate, { force: true }).catch(() => undefined);
          return null;
        }
        this.frameLru.touch(key, stored.length, sourceId);
        return decoded;
      } catch {
        // Note: handled: try fallback legacy frame path before treating as miss
      }
    }
    return null;
  }

  async getFrame(filePath: string, frameIndex: number, options?: FrameCacheKeyOptions): Promise<Buffer | null> {
    const fileStat = await stat(filePath).catch(() => null);
    if (!fileStat) return null;

    const sourceId = canonicalPathIdentity(filePath);
    const key = this.frameVariantKey(filePath, frameIndex, fileStat, options);
    const frame = await this.readCachedFrameByKey(key, sourceId);
    if (frame) {
      this.hits += 1;
      return frame;
    }
    this.misses += 1;
    return null;
  }

  async getBatchFrames(
    filePath: string,
    startFrame: number,
    count: number,
    options?: FrameCacheKeyOptions,
  ): Promise<Buffer[] | null> {
    const fileStat = await stat(filePath).catch(() => null);
    if (!fileStat) return null;
    const sourceId = canonicalPathIdentity(filePath);
    const buffers: Buffer[] = [];
    for (let i = 0; i < count; i++) {
      const frameIndex = startFrame + i;
      const key = this.frameVariantKey(filePath, frameIndex, fileStat, options);
      const frame = await this.readCachedFrameByKey(key, sourceId);
      if (!frame) return null;
      buffers.push(frame);
    }
    return buffers;
  }

  async setFrame(
    filePath: string,
    frameIndex: number,
    buffer: Buffer,
    options?: FrameCacheKeyOptions,
  ): Promise<void> {
    const fileStat = await stat(filePath);
    const sourceId = canonicalPathIdentity(filePath);
    const key = this.frameVariantKey(filePath, frameIndex, fileStat, options);
    const encoded = await encodeMediaFrameBlob(buffer);
    await writeFileAtomic(mediaFrameShardedPath(this.frameDir, key), encoded);
    this.frameLru.touch(key, encoded.length, sourceId);
    await this.frameLru.evictIfNeeded();
  }

  async getAudioBuffer(filePath: string, sampleRate: number, channels: number): Promise<CachedAudioResult | null> {
    const key = this.getCacheKey(filePath, `|audio|sr=${sampleRate}|ch=${channels}`);
    const out = await getCachedAudioBuffer(this.audioDir, key, filePath);
    if (out.hit) this.hits += 1;
    else this.misses += 1;
    return out.result;
  }

  async setAudioBuffer(filePath: string, sampleRate: number, channels: number, entry: CachedAudioResult): Promise<void> {
    const key = this.getCacheKey(filePath, `|audio|sr=${sampleRate}|ch=${channels}`);
    await setCachedAudioBuffer(this.audioDir, key, filePath, entry);
  }

  async evictSource(filePath: string): Promise<void> {
    await rm(join(this.metadataDir, `${this.getCacheKey(filePath)}.json`), { force: true });
    const sourceId = canonicalPathIdentity(filePath);
    for (const key of this.frameLru.getSourceKeys(sourceId)) {
      this.frameLru.deleteKey(key);
      await Promise.all([
        rm(mediaFrameShardedPath(this.frameDir, key), { force: true }),
        rm(mediaFrameLegacyPath(this.frameDir, key), { force: true }),
      ]);
    }
    await this.frameLru.flush();
  }

  async clear(): Promise<void> {
    await Promise.all([
      rm(this.metadataDir, { recursive: true, force: true }),
      rm(this.frameDir, { recursive: true, force: true }),
      rm(this.audioDir, { recursive: true, force: true }),
      rm(this.remoteDir, { recursive: true, force: true }),
    ]);
    await safeMkdir(this.metadataDir);
    await safeMkdir(this.frameDir);
    await safeMkdir(this.audioDir);
    await safeMkdir(this.remoteDir);
    this.frameLru.clear();
    this.hits = 0;
    this.misses = 0;
  }

  /** Removes metadata entries whose source file no longer exists. */
  async pruneMissingSources(): Promise<number> {
    let removed = 0;
    const files = await readdir(this.metadataDir).catch(() => [] as string[]);
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      const cachePath = join(this.metadataDir, file);
      const raw = await readFile(cachePath, "utf-8").catch(() => null);
      if (raw === null) continue;
      let entry: CacheEntry<MediaMetadata>;
      try {
        entry = JSON.parse(raw) as CacheEntry<MediaMetadata>;
      } catch {
        await rm(cachePath, { force: true });
        removed += 1;
        continue;
      }
      if (!entry.sourcePath) continue;
      const source = await stat(entry.sourcePath).catch(() => null);
      if (source) continue;
      await rm(cachePath, { force: true });
      removed += 1;
    }
    return removed;
  }

  private getRemoteKey(uri: string): string {
    return createHash("sha256").update(uri).digest("hex");
  }

  remoteFilePath(uri: string): string {
    return computeRemoteFilePath(this.remoteDir, this.getRemoteKey(uri), uri);
  }

  async getRemote(uri: string): Promise<Buffer | null> {
    const buffer = await getCachedRemoteBuffer(this.remoteDir, this.getRemoteKey(uri), uri);
    if (buffer) this.hits += 1;
    else this.misses += 1;
    return buffer;
  }

  async setRemote(uri: string, buffer: Buffer): Promise<string> {
    return setCachedRemoteBuffer(this.remoteDir, this.getRemoteKey(uri), uri, buffer);
  }

  getStats(): { hits: number; misses: number; hitRate: number; frameCount: number; frameBytes: number } {
    const total = this.hits + this.misses;
    return {
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? this.hits / total : 0,
      frameCount: this.frameLru.size,
      frameBytes: this.frameLru.bytes,
    };
  }

  close(): void {
    getGlobalCacheService().unregisterDiskCache(`media-cache:${this.cacheDir}`);
  }
}

export function createMediaCache(cacheDir: string): MediaCache {
  return new MediaCache(cacheDir);
}
