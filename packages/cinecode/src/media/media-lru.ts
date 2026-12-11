import { readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "../pipeline/atomic-write.js";

export interface MediaLruRecord {
  readonly size: number;
  readonly sourceId?: string;
}

const INDEX_FILENAME = "meta.json";

/** O(1) LRU index for cached decoded media frames backed by atomic `meta.json` persistence. */
export class MediaFrameLru {
  private readonly indexPath: string;
  private readonly frameDir: string;
  private readonly maxFrames: number;
  private readonly maxBytes: number;
  private readonly entries = new Map<string, MediaLruRecord>();
  private readonly keysBySource = new Map<string, Set<string>>();
  private totalBytes = 0;
  private dirty = false;

  constructor(frameDir: string, maxFrames: number, maxBytes: number) {
    this.frameDir = frameDir;
    this.indexPath = join(frameDir, INDEX_FILENAME);
    this.maxFrames = maxFrames;
    this.maxBytes = maxBytes;
  }

  get bytes(): number {
    return this.totalBytes;
  }

  get size(): number {
    return this.entries.size;
  }

  async load(): Promise<void> {
    this.entries.clear();
    this.keysBySource.clear();
    this.totalBytes = 0;
    try {
      const raw = await readFile(this.indexPath, "utf8");
      const parsed = JSON.parse(raw) as { readonly order?: ReadonlyArray<readonly [string, MediaLruRecord]> };
      if (Array.isArray(parsed.order)) {
        for (const [key, rec] of parsed.order) {
          if (typeof key !== "string" || !rec || typeof rec.size !== "number") continue;
          this.entries.set(key, rec);
          this.totalBytes += Math.max(0, rec.size);
          if (rec.sourceId) this.trackSource(rec.sourceId, key);
        }
        return;
      }
    } catch {
      // Note: fallback to directory scan if meta.json does not exist yet
    }
    const files = await import("node:fs/promises")
      .then((fs) => fs.readdir(this.frameDir))
      .catch(() => [] as string[]);
    for (const file of files.sort()) {
      if (!file.endsWith(".bin")) continue;
      const key = file.slice(0, -4);
      const st = await stat(join(this.frameDir, file)).catch(() => null);
      const size = st?.size ?? 0;
      this.entries.set(key, { size });
      this.totalBytes += size;
    }
  }

  private trackSource(sourceId: string, key: string): void {
    let set = this.keysBySource.get(sourceId);
    if (!set) {
      set = new Set();
      this.keysBySource.set(sourceId, set);
    }
    set.add(key);
  }

  touch(key: string, size?: number, sourceId?: string): void {
    const prev = this.entries.get(key);
    const nextSize = size ?? prev?.size ?? 0;
    const nextSource = sourceId ?? prev?.sourceId;
    if (prev) {
      this.totalBytes = Math.max(0, this.totalBytes - prev.size);
      this.entries.delete(key);
    }
    this.entries.set(key, { size: nextSize, ...(nextSource ? { sourceId: nextSource } : {}) });
    this.totalBytes += nextSize;
    if (nextSource) this.trackSource(nextSource, key);
    this.dirty = true;
  }

  getSourceKeys(sourceId: string): readonly string[] {
    const set = this.keysBySource.get(sourceId);
    return set ? [...set] : [];
  }

  deleteKey(key: string): number {
    const prev = this.entries.get(key);
    if (!prev) return 0;
    this.entries.delete(key);
    this.totalBytes = Math.max(0, this.totalBytes - prev.size);
    if (prev.sourceId) {
      const set = this.keysBySource.get(prev.sourceId);
      set?.delete(key);
      if (set && set.size === 0) this.keysBySource.delete(prev.sourceId);
    }
    this.dirty = true;
    return prev.size;
  }

  async evictIfNeeded(): Promise<void> {
    while (this.entries.size > this.maxFrames || (this.maxBytes > 0 && this.totalBytes > this.maxBytes && this.entries.size > 0)) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey) break;
      this.deleteKey(oldestKey);
      await rm(join(this.frameDir, `${oldestKey}.bin`), { force: true }).catch(() => undefined);
    }
    if (this.dirty) {
      await this.flush();
    }
  }

  async flush(): Promise<void> {
    if (!this.dirty) return;
    this.dirty = false;
    await writeFileAtomic(this.indexPath, JSON.stringify({ order: [...this.entries.entries()] }));
  }

  clear(): void {
    this.entries.clear();
    this.keysBySource.clear();
    this.totalBytes = 0;
    this.dirty = false;
  }
}
