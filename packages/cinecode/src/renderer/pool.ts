import { createCanvas, createContext } from "./composite/engine.js";
import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import { getGlobalCacheService, type GlobalCacheService } from "../pipeline/global-cache.js";
import { LruCache } from "../shared/lru-cache.js";

/**
 * Canvas and RGBA buffer pooling keyed by resolution. Pooled canvases are
 * cleared before reuse so no state leaks between frames. The pool is a plain
 * factory — no mutable singleton — so deterministic renderers can each own
 * their own pool instance.
 */

export interface CanvasPoolEntry {
  readonly canvas: Canvas;
  readonly ctx: SKRSContext2D;
}

export interface CanvasAcquireOptions {
  readonly dirty?: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

export interface CanvasPool {
  acquire(width: number, height: number, options?: CanvasAcquireOptions): CanvasPoolEntry;
  release(entry: CanvasPoolEntry): void;
  clear(): void;
  readonly size: number;
}

export function clearRegion(
  ctx: SKRSContext2D,
  region: { x: number; y: number; width: number; height: number },
): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(region.x, region.y, region.width, region.height);
  ctx.restore();
}

export function createCanvasPool(maxPerSize = 4): CanvasPool {
  const free = new Map<string, CanvasPoolEntry[]>();
  const live = new Set<CanvasPoolEntry>();
  const key = (width: number, height: number): string => `${width}x${height}`;

  const pool: CanvasPool = {
    acquire(width, height, options) {
      const k = key(width, height);
      const bucket = free.get(k);
      const reused = bucket?.pop();
      if (reused) {
        live.add(reused);
        reused.canvas.width = width;
        reused.canvas.height = height;
        if (options?.dirty) clearRegion(reused.ctx, options.dirty);
        else reused.ctx.clearRect(0, 0, width, height);
        return reused;
      }
      const canvas = createCanvas(width, height);
      const entry: CanvasPoolEntry = { canvas, ctx: createContext(canvas) };
      live.add(entry);
      return entry;
    },
    release(entry) {
      if (!live.delete(entry)) return;
      const k = key(entry.canvas.width, entry.canvas.height);
      const bucket = free.get(k) ?? [];
      if (bucket.length < maxPerSize) {
        bucket.push(entry);
        free.set(k, bucket);
      }
    },
    clear() {
      free.clear();
      live.clear();
    },
    get size() {
      let total = 0;
      for (const bucket of free.values()) total += bucket.length;
      return total;
    },
  };

  return pool;
}

export interface CacheStats {
  readonly name: string;
  readonly entries: number;
  readonly bytes: number;
  readonly maxBytes: number;
  readonly evictions: number;
}

/**
 * Byte-bounded least-recently-used cache. Reads refresh entry order, so a
 * canvas used every frame survives while one-off resolution buffers drain.
 * Stats expose bytes, entries and eviction count so a render can prove its
 * caches are bounded and shrink after a job.
 */
export class ByteBoundedCache<K, V> {
  private readonly lru: LruCache<K, V>;
  private readonly onEvict: ((key: K, value: V) => void) | undefined;
  private readonly globalService?: GlobalCacheService;
  private isEvictingFromGlobal = false;

  constructor(
    private readonly name: string,
    private readonly maxBytes: number,
    private readonly sizeOf: (value: V) => number,
    onEvict?: (key: K, value: V) => void,
    globalService?: GlobalCacheService,
  ) {
    this.onEvict = onEvict;
    this.globalService = globalService ?? getGlobalCacheService();
    this.lru = new LruCache<K, V>({
      maxBytes,
      sizeOf,
      onEvict: (key, value) => {
        if (!this.isEvictingFromGlobal) {
          this.globalService?.delete(this.name, String(key));
        }
        this.onEvict?.(key, value);
      },
    });
    registerByteCache(this);
  }

  get size(): number {
    return this.lru.size;
  }

  get byteSize(): number {
    return this.lru.byteSize;
  }

  get(key: K): V | undefined {
    const value = this.lru.get(key);
    if (value !== undefined) {
      this.globalService?.get(this.name, String(key));
    }
    return value;
  }

  has(key: K): boolean {
    return this.lru.has(key);
  }

  set(key: K, value: V): void {
    const hadKey = this.lru.has(key);
    if (hadKey) {
      this.isEvictingFromGlobal = true;
      try {
        this.globalService?.delete(this.name, String(key));
      } finally {
        this.isEvictingFromGlobal = false;
      }
    }
    this.lru.set(key, value);
    if (this.lru.has(key)) {
      this.globalService?.set(this.name, String(key), value, this.sizeOf(value), {
        suppressReplaceEvict: true,
        onEvict: () => {
          if (!this.isEvictingFromGlobal) {
            this.isEvictingFromGlobal = true;
            try {
              this.lru.delete(key);
            } finally {
              this.isEvictingFromGlobal = false;
            }
          }
        },
      });
    }
  }

  delete(key: K): boolean {
    return this.lru.delete(key);
  }

  clear(): void {
    this.lru.clear();
    this.globalService?.clear(this.name);
  }

  dispose(): void {
    this.clear();
    unregisterByteCache(this);
  }

  keys(): IterableIterator<K> {
    return this.lru.keys();
  }

  values(): IterableIterator<V> {
    return this.lru.values();
  }

  stats(): CacheStats {
    return {
      name: this.name,
      entries: this.lru.size,
      bytes: this.lru.byteSize,
      maxBytes: this.maxBytes,
      evictions: this.lru.evictionCount,
    };
  }
}

const byteCacheRegistry: { stats(): CacheStats }[] = [];

function registerByteCache(cache: { stats(): CacheStats }): void {
  byteCacheRegistry.push(cache);
}

/** A disposed job's caches stop counting toward the live job totals. */
export function unregisterByteCache(cache: { stats(): CacheStats }): void {
  const index = byteCacheRegistry.indexOf(cache);
  if (index >= 0) byteCacheRegistry.splice(index, 1);
}

/** Every renderer cache with its current bytes, limit and eviction count. */
export function rendererStats(): readonly CacheStats[] {
  return byteCacheRegistry.map((cache) => cache.stats());
}

export function evictOldest<K, V>(map: Map<K, V>, maxSize: number): void {
  if (map.size >= maxSize) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
}

export function evictOldestWithDispose<K, V extends { dispose?: () => void }>(map: Map<K, V>, maxSize: number): void {
  while (map.size >= maxSize) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    const value = map.get(firstKey);
    map.delete(firstKey);
    try {
      value?.dispose?.();
    // Note: handled: best-effort operation; failure is non-fatal
    } catch {
      // Note: best-effort disposal
    }
  }
}
