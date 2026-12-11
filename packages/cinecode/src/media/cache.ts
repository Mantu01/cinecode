import { createHash } from "node:crypto";
import { mkdir, readFile, rm, stat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "../pipeline/atomic-write.js";
import { MediaFrameLru } from "./media-lru.js";
import { canonicalPathIdentity } from "./paths.js";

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

export interface CachedAudioResult {
  readonly buffer: Buffer;
  readonly duration: number;
  readonly originalSampleRate: number;
  readonly originalChannels: number;
}

const DEFAULT_MAX_FRAMES = 2048;
const DEFAULT_MAX_FRAME_BYTES = 1024 * 1024 * 1024;

async function safeMkdir(dir: string): Promise<void> {
  for (let i = 0; i < 5; i++) {
    try {
      await mkdir(dir, { recursive: true });
      return;
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === "EPERM" && i < 4) {
        await new Promise((r) => setTimeout(r, 25 * (i + 1)));
        continue;
      }
      throw err;
    }
  }
}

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

  async getFrame(filePath: string, frameIndex: number, options?: FrameCacheKeyOptions): Promise<Buffer | null> {
    const fileStat = await stat(filePath).catch(() => null);
    if (!fileStat) return null;

    const sourceId = canonicalPathIdentity(filePath);
    const key = this.frameVariantKey(filePath, frameIndex, fileStat, options);
    const cachePath = join(this.frameDir, `${key}.bin`);
    try {
      const buffer = await readFile(cachePath);
      this.frameLru.touch(key, buffer.length, sourceId);
      this.hits += 1;
      return buffer;
    } catch { // Note: handled: optional value absent; caller handles the fallback
      this.misses += 1;
      return null;
    }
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
      try {
        const buffer = await readFile(join(this.frameDir, `${key}.bin`));
        this.frameLru.touch(key, buffer.length, sourceId);
        buffers.push(buffer);
      } catch {
        return null;
      }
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
    await writeFileAtomic(join(this.frameDir, `${key}.bin`), buffer);
    this.frameLru.touch(key, buffer.length, sourceId);
    await this.frameLru.evictIfNeeded();
  }

  async getAudioBuffer(
    filePath: string,
    sampleRate: number,
    channels: number,
  ): Promise<CachedAudioResult | null> {
    const fileStat = await stat(filePath).catch(() => null);
    if (!fileStat) return null;
    const key = this.getCacheKey(filePath, `|audio|sr=${sampleRate}|ch=${channels}`);
    const metaPath = join(this.audioDir, `${key}.json`);
    const dataPath = join(this.audioDir, `${key}.f32`);
    try {
      const rawMeta = await readFile(metaPath, "utf8");
      const meta = JSON.parse(rawMeta) as {
        readonly fileMtime: number;
        readonly fileSize: number;
        readonly duration: number;
        readonly originalSampleRate: number;
        readonly originalChannels: number;
      };
      if (meta.fileMtime !== fileStat.mtimeMs || meta.fileSize !== fileStat.size) {
        this.misses += 1;
        return null;
      }
      const buffer = await readFile(dataPath);
      this.hits += 1;
      return {
        buffer,
        duration: meta.duration,
        originalSampleRate: meta.originalSampleRate,
        originalChannels: meta.originalChannels,
      };
    } catch {
      this.misses += 1;
      return null;
    }
  }

  async setAudioBuffer(
    filePath: string,
    sampleRate: number,
    channels: number,
    entry: CachedAudioResult,
  ): Promise<void> {
    const fileStat = await stat(filePath);
    await safeMkdir(this.audioDir);
    const key = this.getCacheKey(filePath, `|audio|sr=${sampleRate}|ch=${channels}`);
    const metaPath = join(this.audioDir, `${key}.json`);
    const dataPath = join(this.audioDir, `${key}.f32`);
    await writeFileAtomic(dataPath, entry.buffer);
    await writeFileAtomic(
      metaPath,
      JSON.stringify({
        fileMtime: fileStat.mtimeMs,
        fileSize: fileStat.size,
        duration: entry.duration,
        originalSampleRate: entry.originalSampleRate,
        originalChannels: entry.originalChannels,
      }),
    );
  }

  async evictSource(filePath: string): Promise<void> {
    await rm(join(this.metadataDir, `${this.getCacheKey(filePath)}.json`), { force: true });
    const sourceId = canonicalPathIdentity(filePath);
    for (const key of this.frameLru.getSourceKeys(sourceId)) {
      this.frameLru.deleteKey(key);
      await rm(join(this.frameDir, `${key}.bin`), { force: true });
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

  remoteFilePath(uri: string): string {
    const key = this.getCacheKey(uri);
    const match = /\.([A-Za-z0-9]{1,8})(?:[?#].*)?$/.exec(uri);
    const extension = match ? match[1]!.toLowerCase() : "bin";
    return join(this.remoteDir, `${key}.${extension}`);
  }

  async getRemote(uri: string): Promise<Buffer | null> {
    try {
      const buffer = await readFile(this.remoteFilePath(uri));
      this.hits += 1;
      return buffer;
    } catch { // Note: handled: optional value absent; caller handles the fallback
      this.misses += 1;
      return null;
    }
  }

  async setRemote(uri: string, buffer: Buffer): Promise<string> {
    const path = this.remoteFilePath(uri);
    await safeMkdir(this.remoteDir);
    await writeFileAtomic(path, buffer);
    return path;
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
}

export function createMediaCache(cacheDir: string): MediaCache {
  return new MediaCache(cacheDir);
}
