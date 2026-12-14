import { CACHE_FORMAT_VERSION } from "../contracts.js";

export interface GlobalCacheEntry<T = unknown> {
  readonly partition: string;
  readonly key: string;
  readonly value: T;
  readonly byteSize: number;
  readonly formatVersion: number;
  lastAccessed: number;
  readonly onEvict?: (key: string, value: T) => void;
}

export interface GlobalCacheStats {
  readonly totalBytes: number;
  readonly maxBytes: number;
  readonly totalEntries: number;
  readonly evictions: number;
  readonly partitions: Record<string, { entries: number; bytes: number; evictions: number; maxBytes?: number }>;
}

export interface PartitionStats {
  readonly name: string;
  readonly entries: number;
  readonly bytes: number;
  readonly maxBytes: number;
  readonly evictions: number;
}

export interface DiskCacheRegistration {
  readonly name: string;
  readonly cacheDir: string;
  readonly maxBytes?: number;
  readonly measureBytes: () => Promise<number> | number;
  readonly evictToBytes: (targetBytes: number) => Promise<number> | number;
}

export interface GlobalDiskStats {
  readonly totalDiskBytes: number;
  readonly maxDiskBytes: number;
  readonly caches: Record<string, { readonly cacheDir: string; readonly bytes: number; readonly maxBytes?: number }>;
}

export interface GlobalCacheServiceLike {
  readonly maxBytes: number;
  get<T = unknown>(partition: string, key: string, expectedFormatVersion?: number): { hit: boolean; value?: T; note?: string };
  has(partition: string, key: string): boolean;
  set<T = unknown>(
    partition: string,
    key: string,
    value: T,
    byteSize: number,
    options?: { formatVersion?: number; onEvict?: (key: string, value: T) => void; suppressReplaceEvict?: boolean },
  ): void;
  delete(partition: string, key: string): boolean;
  clear(partition?: string): void;
  stats(): GlobalCacheStats;
}

export class CachePartition<K = string, V = unknown> {
  constructor(
    private readonly service: GlobalCacheServiceLike,
    readonly name: string,
    private readonly sizeOf: (value: V) => number = () => 1,
  ) {}

  get size(): number {
    const stats = this.service.stats();
    return stats.partitions[this.name]?.entries ?? 0;
  }

  get byteSize(): number {
    return this.service.stats().partitions[this.name]?.bytes ?? 0;
  }

  get(key: K): V | undefined {
    const res = this.service.get<V>(this.name, String(key));
    return res.hit ? res.value : undefined;
  }

  getWithCheck(key: K, expectedFormatVersion = CACHE_FORMAT_VERSION): { hit: boolean; value?: V; note?: string } {
    return this.service.get<V>(this.name, String(key), expectedFormatVersion);
  }

  has(key: K): boolean {
    return this.service.has(this.name, String(key));
  }

  set(key: K, value: V, options?: { formatVersion?: number; onEvict?: (key: string, value: V) => void }): void {
    const bytes = this.sizeOf(value);
    this.service.set<V>(this.name, String(key), value, bytes, options);
  }

  delete(key: K): boolean {
    return this.service.delete(this.name, String(key));
  }

  clear(): void {
    this.service.clear(this.name);
  }

  stats(): PartitionStats {
    const globalStats = this.service.stats();
    const p = globalStats.partitions[this.name];
    return {
      name: this.name,
      entries: p?.entries ?? 0,
      bytes: p?.bytes ?? 0,
      maxBytes: p?.maxBytes ?? this.service.maxBytes,
      evictions: p?.evictions ?? 0,
    };
  }
}
