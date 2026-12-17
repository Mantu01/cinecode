import { LruCache } from "../shared/lru-cache.js";

export interface FrameCacheOptions {
  readonly maxEntries?: number;
  readonly maxBytes?: number;
}

export interface FrameCacheStats {
  readonly entries: number;
  readonly bytes: number;
  readonly hits: number;
  readonly misses: number;
  readonly evictions: number;
}

const DEFAULT_MAX_ENTRIES = 256;
const DEFAULT_MAX_BYTES = 128 * 1024 * 1024;

export interface FrameCacheKeyParts {
  readonly source: string;
  readonly timestamp: number;
  readonly format: string;
  readonly width?: number;
  readonly height?: number;
}

export function frameCacheKey(parts: FrameCacheKeyParts): string {
  const rounded = Math.round(parts.timestamp * 1000) / 1000;
  return [parts.source, rounded, parts.format, parts.width ?? 0, parts.height ?? 0].join("|");
}

export class FrameCache {
  private readonly lru: LruCache<string, { value: Buffer; accessed: number }>;
  private readonly maxBytes: number;
  private readonly inFlight = new Map<string, Promise<Buffer>>();
  private hits = 0;
  private misses = 0;

  constructor(options: FrameCacheOptions = {}) {
    const maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
    this.maxBytes = Math.max(1, options.maxBytes ?? DEFAULT_MAX_BYTES);
    this.lru = new LruCache({
      maxEntries,
      maxBytes: this.maxBytes,
      sizeOf: (entry) => entry.value.length,
    });
  }

  get(key: string): Buffer | undefined {
    const entry = this.lru.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    entry.accessed = Date.now();
    this.hits += 1;
    return entry.value;
  }

  set(key: string, value: Buffer): void {
    if (value.length > this.maxBytes) return;
    this.lru.set(key, { value, accessed: Date.now() });
  }

  async getOrLoad(key: string, loader: () => Promise<Buffer>): Promise<Buffer> {
    const cached = this.get(key);
    if (cached) return cached;
    const pending = this.inFlight.get(key);
    if (pending) return pending;
    const task = loader().then((buffer) => {
      this.set(key, buffer);
      return buffer;
    }).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, task);
    return task;
  }

  delete(key: string): void {
    this.lru.delete(key);
  }

  clear(): void {
    this.lru.clear();
    this.inFlight.clear();
  }

  getStats(): FrameCacheStats {
    return {
      entries: this.lru.size,
      bytes: this.lru.byteSize,
      hits: this.hits,
      misses: this.misses,
      evictions: this.lru.evictionCount,
    };
  }
}

let activeDefaultFrameCache: FrameCache | null = null;

export function frameCache(options: FrameCacheOptions = {}): FrameCache {
  return new FrameCache(options);
}

export function defaultFrameCache(): FrameCache {
  if (!activeDefaultFrameCache) activeDefaultFrameCache = new FrameCache();
  return activeDefaultFrameCache;
}

export function resetFrameCache(): void {
  activeDefaultFrameCache = null;
}
