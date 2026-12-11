import { createHash } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CachedAudioResult, FrameCacheKeyOptions, MediaMetadata } from "../media/cache.js";
import { canonicalPathIdentity } from "../media/paths.js";

export const DEFAULT_DEV_MEMORY_BUDGET_MB = 512;
const DEFAULT_MAX_RAM_ENTRIES = 2048;

interface RamEntry {
  readonly kind: "metadata" | "frame" | "audio" | "remote" | "waveform";
  readonly sourceId?: string;
  readonly mtimeMs?: number;
  readonly size?: number;
  readonly bytes: number;
  readonly data: unknown;
}

/** Bounded in-memory cache implementing MediaCache semantics with zero project-tree disk writes. */
export class MemoryCacheBackend {
  private readonly maxBytes: number;
  private readonly maxEntries: number;
  private readonly entries = new Map<string, RamEntry>();
  private readonly keysBySource = new Map<string, Set<string>>();
  private readonly spillFiles = new Map<string, { path: string; bytes: number }>();
  private totalBytes = 0;
  private hits = 0;
  private misses = 0;
  private roTempDir: string | null = null;

  constructor(memoryBudgetMb: number = DEFAULT_DEV_MEMORY_BUDGET_MB, maxEntries: number = DEFAULT_MAX_RAM_ENTRIES) {
    const safeMb = Number.isFinite(memoryBudgetMb) && memoryBudgetMb >= 16 ? memoryBudgetMb : DEFAULT_DEV_MEMORY_BUDGET_MB;
    this.maxBytes = Math.round(safeMb * 1024 * 1024);
    this.maxEntries = maxEntries;
  }

  async initialize(): Promise<void> {
    // Note: strictly RAM-only in read-only mode; never creates .cinecode directories on disk
  }

  private hashKey(filePath: string, extra = ""): string {
    const identity = canonicalPathIdentity(filePath);
    return createHash("sha256").update(identity).update(extra).digest("hex");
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
    this.totalBytes = Math.max(0, this.totalBytes - entry.bytes);
    const spill = this.spillFiles.get(key);
    if (spill) {
      this.spillFiles.delete(key);
      void rm(spill.path, { force: true }).catch(() => undefined);
    }
  }

  private setEntry(key: string, entry: RamEntry): void {
    const prev = this.entries.get(key);
    if (prev) {
      this.entries.delete(key);
      this.untrackKey(key, prev);
    }
    this.entries.set(key, entry);
    this.totalBytes += entry.bytes;
    this.trackSource(entry.sourceId, key);
    this.evictIfNeeded();
  }

  private touchEntry(key: string): RamEntry | undefined {
    const existing = this.entries.get(key);
    if (!existing) return undefined;
    this.entries.delete(key);
    this.entries.set(key, existing);
    return existing;
  }

  private evictIfNeeded(): void {
    while (this.entries.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      const oldestKey = this.entries.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldest) this.untrackKey(oldestKey, oldest);
    }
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
      const existing = this.entries.get(key);
      this.entries.delete(key);
      if (existing) this.untrackKey(key, existing);
    }
  }

  async clear(): Promise<void> {
    this.entries.clear();
    this.keysBySource.clear();
    this.totalBytes = 0;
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
    const total = this.hits + this.misses;
    let frameCount = 0;
    let frameBytes = 0;
    for (const entry of this.entries.values()) {
      if (entry.kind === "frame") {
        frameCount += 1;
        frameBytes += entry.bytes;
      }
    }
    return {
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? this.hits / total : 0,
      frameCount,
      frameBytes,
    };
  }

  dispose(): void {
    this.entries.clear();
    this.keysBySource.clear();
    this.spillFiles.clear();
    this.totalBytes = 0;
    if (this.roTempDir) {
      try {
        rmSync(this.roTempDir, { recursive: true, force: true });
      } catch {
        // Note: handled: best-effort cleanup of temp read-only spill directory
      }
      this.roTempDir = null;
    }
  }
}

export function createMemoryCacheBackend(memoryBudgetMb: number = DEFAULT_DEV_MEMORY_BUDGET_MB): MemoryCacheBackend {
  return new MemoryCacheBackend(memoryBudgetMb);
}
