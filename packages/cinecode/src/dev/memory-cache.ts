import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CachedAudioResult, FrameCacheKeyOptions, MediaMetadata } from "../media/cache.js";
import { getGlobalCacheService } from "../pipeline/global-cache.js";
import { canonicalPathIdentity } from "../media/paths.js";
import { LruCache } from "../shared/lru-cache.js";
import {
  cleanupMemorySpillDir,
  computeMemoryCacheStats,
  hashMemoryCacheKey,
  type MemoryRamEntry,
} from "./cache-helpers.js";

export const DEFAULT_DEV_MEMORY_BUDGET_MB = 512;
const DEFAULT_MAX_RAM_ENTRIES = 2048;

type RamEntry = MemoryRamEntry;

/** Bounded in-memory cache implementing MediaCache semantics with zero project-tree disk writes. */
export class MemoryCacheBackend {
  private readonly maxBytes: number;
  private readonly entries: LruCache<string, RamEntry>;
  private readonly keysBySource = new Map<string, Set<string>>();
  private readonly spillFiles = new Map<string, { path: string; bytes: number }>();
  private hits = 0;
  private misses = 0;
  private roTempDir: string | null = null;
  private syncingFromGlobal = false;

  constructor(memoryBudgetMb: number = DEFAULT_DEV_MEMORY_BUDGET_MB, maxEntries: number = DEFAULT_MAX_RAM_ENTRIES) {
    const safeMb = Number.isFinite(memoryBudgetMb) && memoryBudgetMb >= 16 ? memoryBudgetMb : DEFAULT_DEV_MEMORY_BUDGET_MB;
    this.maxBytes = Math.round(safeMb * 1024 * 1024);
    this.entries = new LruCache<string, RamEntry>({
      maxEntries,
      maxBytes: this.maxBytes,
      sizeOf: (entry) => entry.bytes,
      onEvict: (key, entry) => this.untrackKey(key, entry),
    });
  }

  async initialize(): Promise<void> {
    // Note: strictly RAM-only in read-only mode; never creates .cinecode directories on disk
  }

  private hashKey(filePath: string, extra = ""): string {
    return hashMemoryCacheKey(filePath, extra);
  }

  private trackSource(sourceId: string | undefined, key: string): void {
    if (!sourceId) return;
    let set = this.keysBySource.get(sourceId);
    if (!set) {
      set = new Set();
      this.keysBySource.set(sourceId, set);
    }
    set.add(key);
  }

  private untrackKey(key: string, entry: RamEntry): void {
    if (entry.sourceId) {
      const set = this.keysBySource.get(entry.sourceId);
      if (set) {
        set.delete(key);
        if (set.size === 0) this.keysBySource.delete(entry.sourceId);
      }
    }
    if (!this.syncingFromGlobal) {
      this.syncingFromGlobal = true;
      try {
        getGlobalCacheService().delete("preview-ram", key);
      } finally {
        this.syncingFromGlobal = false;
      }
    }
    const spill = this.spillFiles.get(key);
    if (spill) {
      this.spillFiles.delete(key);
      void rm(spill.path, { force: true }).catch(() => undefined);
    }
  }

  private setEntry(key: string, entry: RamEntry): void {
    this.entries.set(key, entry);
    if (!this.entries.has(key)) return;
    this.trackSource(entry.sourceId, key);
    getGlobalCacheService().set("preview-ram", key, entry.kind, entry.bytes, {
      suppressReplaceEvict: true,
      onEvict: () => {
        if (!this.syncingFromGlobal) {
          this.syncingFromGlobal = true;
          try {
            this.entries.delete(key);
          } finally {
            this.syncingFromGlobal = false;
          }
        }
      },
    });
  }

  private touchEntry(key: string): RamEntry | undefined {
    const entry = this.entries.get(key);
    if (entry) getGlobalCacheService().get("preview-ram", key);
    return entry;
  }

  private async ensureRoTempDir(): Promise<string> {
    if (!this.roTempDir) {
      this.roTempDir = join(tmpdir(), `cinecode-ro-${process.pid}-${Date.now().toString(36)}`);
      await mkdir(this.roTempDir, { recursive: true });
    }
    return this.roTempDir;
  }

  async getRoTempDir(): Promise<string> {
    return this.ensureRoTempDir();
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
    return `frame:${this.hashKey(filePath, `|m=${mtime}|s=${size}|w=${w}|h=${h}|f=${pixFmt}|i=${frameIndex}`)}`;
  }

  async getMetadata(filePath: string): Promise<MediaMetadata | null> {
    const fileStat = await stat(filePath).catch(() => null);
    if (!fileStat) {
      this.misses += 1;
      return null;
    }
    const key = `meta:${this.hashKey(filePath)}`;
    const entry = this.touchEntry(key);
    if (entry && entry.mtimeMs === fileStat.mtimeMs && entry.size === fileStat.size) {
      this.hits += 1;
      return entry.data as MediaMetadata;
    }
    this.misses += 1;
    return null;
  }

  async setMetadata(filePath: string, metadata: MediaMetadata): Promise<void> {
    const fileStat = await stat(filePath).catch(() => null);
    if (!fileStat) return;
    const sourceId = canonicalPathIdentity(filePath);
    const key = `meta:${this.hashKey(filePath)}`;
    const serializedBytes = Buffer.byteLength(JSON.stringify(metadata), "utf8");
    this.setEntry(key, {
      kind: "metadata",
      sourceId,
      mtimeMs: fileStat.mtimeMs,
      size: fileStat.size,
      bytes: serializedBytes,
      data: metadata,
    });
  }

  async getFrame(filePath: string, frameIndex: number, options?: FrameCacheKeyOptions): Promise<Buffer | null> {
    const fileStat = await stat(filePath).catch(() => null);
    if (!fileStat) {
      this.misses += 1;
      return null;
    }
    const key = this.frameVariantKey(filePath, frameIndex, fileStat, options);
    const entry = this.touchEntry(key);
    if (entry) {
      this.hits += 1;
      if (Buffer.isBuffer(entry.data)) return entry.data;
      const spill = this.spillFiles.get(key);
      if (spill) {
        try {
          return await readFile(spill.path);
        } catch {
          return null;
        }
      }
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
    const buffers: Buffer[] = [];
    for (let i = 0; i < count; i += 1) {
      const buf = await this.getFrame(filePath, startFrame + i, options);
      if (!buf) return null;
      buffers.push(buf);
    }
    return buffers;
  }

  async setFrame(
    filePath: string,
    frameIndex: number,
    buffer: Buffer,
    options?: FrameCacheKeyOptions,
  ): Promise<void> {
    const fileStat = await stat(filePath).catch(() => null);
    if (!fileStat) return;
    const sourceId = canonicalPathIdentity(filePath);
    const key = this.frameVariantKey(filePath, frameIndex, fileStat, options);
    if (buffer.length > Math.max(1024 * 1024, Math.floor(this.maxBytes * 0.25))) {
      const dir = await this.ensureRoTempDir();
      const spillPath = join(dir, `${key.replace(/[^a-zA-Z0-9_-]/g, "_")}.bin`);
      await writeFile(spillPath, buffer);
      this.spillFiles.set(key, { path: spillPath, bytes: buffer.length });
      this.setEntry(key, { kind: "frame", sourceId, bytes: 128, data: null });
      return;
    }
    this.setEntry(key, { kind: "frame", sourceId, bytes: buffer.length, data: buffer });
  }

  async getAudioBuffer(filePath: string, sampleRate: number, channels: number): Promise<CachedAudioResult | null> {
    const fileStat = await stat(filePath).catch(() => null);
    if (!fileStat) {
      this.misses += 1;
      return null;
    }
    const key = `audio:${this.hashKey(filePath, `|audio|sr=${sampleRate}|ch=${channels}`)}`;
    const entry = this.touchEntry(key);
    if (entry && entry.mtimeMs === fileStat.mtimeMs && entry.size === fileStat.size) {
      this.hits += 1;
      return entry.data as CachedAudioResult;
    }
    this.misses += 1;
    return null;
  }

  async setAudioBuffer(filePath: string, sampleRate: number, channels: number, entryData: CachedAudioResult): Promise<void> {
    const fileStat = await stat(filePath).catch(() => null);
    if (!fileStat) return;
    const sourceId = canonicalPathIdentity(filePath);
    const key = `audio:${this.hashKey(filePath, `|audio|sr=${sampleRate}|ch=${channels}`)}`;
    this.setEntry(key, {
      kind: "audio",
      sourceId,
      mtimeMs: fileStat.mtimeMs,
      size: fileStat.size,
      bytes: entryData.buffer.length,
      data: entryData,
    });
  }

  getWaveform<T>(key: string): T | null {
    const entry = this.touchEntry(`wf:${key}`);
    if (!entry) return null;
    return entry.data as T;
  }

  setWaveform<T>(key: string, value: T, sourcePath?: string): void {
    const bytes = Buffer.byteLength(JSON.stringify(value), "utf8");
    const sourceId = sourcePath ? canonicalPathIdentity(sourcePath) : undefined;
    this.setEntry(`wf:${key}`, { kind: "waveform", sourceId, bytes, data: value });
  }

  async evictSource(filePath: string): Promise<void> {
    const sourceId = canonicalPathIdentity(filePath);
    const keys = [...(this.keysBySource.get(sourceId) ?? [])];
    for (const key of keys) {
      this.entries.delete(key);
    }
  }

  async clear(): Promise<void> {
    this.syncingFromGlobal = true;
    try {
      this.entries.clear();
    } finally {
      this.syncingFromGlobal = false;
    }
    getGlobalCacheService().clear("preview-ram");
    this.keysBySource.clear();
    this.hits = 0;
    this.misses = 0;
    for (const spill of this.spillFiles.values()) {
      await rm(spill.path, { force: true }).catch(() => undefined);
    }
    this.spillFiles.clear();
  }

  async pruneMissingSources(): Promise<number> {
    return 0;
  }

  remoteFilePath(uri: string): string {
    return `memory://remote/${this.hashKey(uri)}`;
  }

  async getRemote(uri: string): Promise<Buffer | null> {
    const entry = this.touchEntry(`remote:${this.hashKey(uri)}`);
    if (entry) {
      this.hits += 1;
      return entry.data as Buffer;
    }
    this.misses += 1;
    return null;
  }

  async setRemote(uri: string, buffer: Buffer): Promise<string> {
    const key = `remote:${this.hashKey(uri)}`;
    this.setEntry(key, { kind: "remote", bytes: buffer.length, data: buffer });
    return this.remoteFilePath(uri);
  }

  getStats(): { hits: number; misses: number; hitRate: number; frameCount: number; frameBytes: number } {
    return computeMemoryCacheStats(this.entries.values(), this.hits, this.misses);
  }

  dispose(): void {
    this.syncingFromGlobal = true;
    try {
      this.entries.clear();
    } finally {
      this.syncingFromGlobal = false;
    }
    getGlobalCacheService().clear("preview-ram");
    this.keysBySource.clear();
    this.spillFiles.clear();
    cleanupMemorySpillDir(this.roTempDir);
    this.roTempDir = null;
  }
}

export function createMemoryCacheBackend(memoryBudgetMb: number = DEFAULT_DEV_MEMORY_BUDGET_MB): MemoryCacheBackend {
  return new MemoryCacheBackend(memoryBudgetMb);
}
