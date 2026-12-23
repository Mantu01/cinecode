import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "../shared/atomic-fs.js";
import { getGlobalCacheService } from "../pipeline/global-cache.js";

const DEFAULT_VOICE_CACHE_DIR = join(".cinecode", "cache", "tts");
const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface VoiceCacheEntry {
  readonly voiceId: string;
  readonly buffer: Buffer;
  readonly cachedAt: number;
  readonly ttlMs: number;
}

interface StoredVoiceMetadata {
  readonly voiceId: string;
  readonly cachedAt: number;
  readonly ttlMs: number;
  readonly size: number;
  readonly sampleRate?: number;
}

function voiceEntryKey(voiceId: string): string {
  const safeSlug = voiceId.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 48);
  const digest = createHash("sha256").update(voiceId).digest("hex").slice(0, 16);
  return `${safeSlug || "voice"}-${digest}`;
}

export function resolveTtsCacheDir(cacheDir?: string): string {
  return cacheDir ? join(cacheDir, "tts") : DEFAULT_VOICE_CACHE_DIR;
}

export class VoiceCache {
  constructor(private readonly dir: string = DEFAULT_VOICE_CACHE_DIR) {}

  private pathsFor(voiceId: string): { readonly binPath: string; readonly metaPath: string } {
    const key = voiceEntryKey(voiceId);
    return {
      binPath: join(this.dir, `${key}.f32`),
      metaPath: join(this.dir, `${key}.meta.json`),
    };
  }

  async get(voiceId: string): Promise<Buffer | null> {
    const entry = await this.getWithMeta(voiceId);
    return entry ? entry.buffer : null;
  }

  async getWithMeta(voiceId: string): Promise<{ readonly buffer: Buffer; readonly sampleRate: number } | null> {
    const { binPath, metaPath } = this.pathsFor(voiceId);
    const metaRaw = await readFile(metaPath, "utf8").catch(() => null);
    if (!metaRaw) return null;
    let meta: StoredVoiceMetadata;
    try {
      meta = JSON.parse(metaRaw) as StoredVoiceMetadata;
    } catch { // Note: handled: optional value absent; caller handles the fallback
      return null;
    }
    if (Date.now() - meta.cachedAt > meta.ttlMs) {
      await Promise.all([
        rm(binPath, { force: true }).catch(() => undefined),
        rm(metaPath, { force: true }).catch(() => undefined),
      ]);
      return null;
    }
    const buffer = await readFile(binPath).catch(() => null);
    return buffer ? { buffer, sampleRate: meta.sampleRate ?? 48000 } : null;
  }

  private registered = false;

  async set(voiceId: string, buffer: Buffer, ttlMs: number = DEFAULT_TTL_MS, sampleRate = 48000): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const { binPath, metaPath } = this.pathsFor(voiceId);
    const meta: StoredVoiceMetadata = {
      voiceId,
      cachedAt: Date.now(),
      ttlMs,
      size: buffer.byteLength,
      sampleRate,
    };
    await writeFileAtomic(binPath, buffer);
    await writeFileAtomic(metaPath, JSON.stringify(meta));
    if (!this.registered) {
      this.registered = true;
      getGlobalCacheService().registerDiskCache({
        name: `tts-voices:${this.dir}`,
        cacheDir: this.dir,
        measureBytes: async () => (await this.status()).sizeBytes,
        evictToBytes: (targetBytes) => this.evictToBytes(targetBytes),
      });
    }
  }

  async evictToBytes(targetBytes: number): Promise<number> {
    const files = await readdir(this.dir).catch(() => []);
    const records: Array<{ path: string; metaPath: string; mtimeMs: number; size: number }> = [];
    let total = 0;
    for (const file of files) {
      if (!file.endsWith(".f32") && !file.endsWith(".wav")) continue;
      const binPath = join(this.dir, file);
      const info = await stat(binPath).catch(() => null);
      if (!info?.isFile()) continue;
      total += info.size;
      records.push({
        path: binPath,
        metaPath: binPath.replace(/\.(f32|wav)$/, ".meta.json"),
        mtimeMs: info.mtimeMs,
        size: info.size,
      });
    }
    records.sort((a, b) => a.mtimeMs - b.mtimeMs);
    let reclaimed = 0;
    for (const rec of records) {
      if (total <= targetBytes) break;
      await Promise.all([
        rm(rec.path, { force: true }).catch(() => undefined),
        rm(rec.metaPath, { force: true }).catch(() => undefined),
      ]);
      total -= rec.size;
      reclaimed += rec.size;
    }
    return reclaimed;
  }

  async purge(): Promise<void> {
    await rm(this.dir, { recursive: true, force: true }).catch(() => undefined);
  }

  async status(): Promise<{ count: number; sizeBytes: number }> {
    const files = await readdir(this.dir).catch(() => []);
    let count = 0;
    let sizeBytes = 0;
    for (const file of files) {
      const info = await stat(join(this.dir, file)).catch(() => null);
      if (!info?.isFile()) continue;
      if (file.endsWith(".f32") || file.endsWith(".wav")) count += 1;
      sizeBytes += info.size;
    }
    return { count, sizeBytes };
  }
}

export function createVoiceCache(cacheDir?: string): VoiceCache {
  return new VoiceCache(resolveTtsCacheDir(cacheDir));
}

export const voiceCache = new VoiceCache();
