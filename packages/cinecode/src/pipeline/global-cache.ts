import { createHash } from "node:crypto";
import { CACHE_FORMAT_VERSION } from "../contracts.js";
import {
  CachePartition,
  type DiskCacheRegistration,
  type GlobalCacheEntry,
  type GlobalCacheServiceLike,
  type GlobalCacheStats,
  type GlobalDiskStats,
  type PartitionStats,
} from "./global-cache-partition.js";

export {
  CachePartition,
  type DiskCacheRegistration,
  type GlobalCacheEntry,
  type GlobalCacheStats,
  type GlobalDiskStats,
  type PartitionStats,
};

export interface CacheKeyContract {
  readonly compositionHash: string;
  readonly frameIndex: number;
  readonly geometry: string;
  readonly seed: number;
  readonly rendererVersion: string;
  readonly effectList: readonly string[];
}

/** Generates deterministic cache key from the full contract parameters. */
export function buildContractCacheKey(contract: CacheKeyContract): string {
  const effects = contract.effectList.slice().sort().join(",");
  const canonical = `${contract.compositionHash}::${contract.frameIndex}::${contract.geometry}::${contract.seed}::${contract.rendererVersion}::${effects}`;
  return createHash("sha256").update(canonical).digest("hex");
}

const CANVAS_SUBPARTITIONS = new Set([
  "draw-buffers",
  "render-targets",
  "group-canvases",
  "transition-buffers",
  "transparent-canvases",
  "particle-canvases",
  "noise-textures",
  "video-canvas-pool",
  "chromakey",
  "scaled-surfaces",
  "static-layers",
  "canvases",
]);

function categoryForPartition(partition: string): string {
  const colon = partition.lastIndexOf(":");
  const suffix = colon >= 0 ? partition.slice(colon + 1) : partition;
  if (suffix === "images" || suffix === "video-frames" || suffix === "rgba" || suffix === "3d") {
    return suffix;
  }
  if (CANVAS_SUBPARTITIONS.has(suffix)) return "canvases";
  return "general";
}

/** Single byte-bounded LRU coordinator tracking RAM partitions and disk caches under one global budget. */
export class GlobalCacheService implements GlobalCacheServiceLike {
  private totalMaxBytes: number;
  private totalMaxDiskBytes: number;
  private currentBytes = 0;
  private totalEvictions = 0;
  private readonly partitionLimits = new Map<string, number>();
  private readonly partitionBytes = new Map<string, number>();
  private readonly partitionEvictions = new Map<string, number>();
  private readonly entries = new Map<string, GlobalCacheEntry<unknown>>();
  private readonly lruOrder = new Map<string, boolean>();
  private readonly diskCaches = new Map<string, DiskCacheRegistration>();

  constructor(
    totalMaxBytes: number,
    partitionLimits: Record<string, number> = {},
    maxDiskBytes = 2 * 1024 * 1024 * 1024,
  ) {
    this.totalMaxBytes = Math.max(1024, Math.floor(totalMaxBytes));
    this.totalMaxDiskBytes = Math.max(1024, Math.floor(maxDiskBytes));
    for (const [name, limit] of Object.entries(partitionLimits)) {
      this.partitionLimits.set(name, Math.max(0, Math.floor(limit)));
    }
  }

  get totalBytes(): number {
    return this.currentBytes;
  }

  get maxBytes(): number {
    return this.totalMaxBytes;
  }

  get maxDiskBytes(): number {
    return this.totalMaxDiskBytes;
  }

  setMaxDiskBytes(bytes: number): void {
    this.totalMaxDiskBytes = Math.max(1024, Math.floor(bytes));
  }

  reconfigureBudget(totalMaxBytes: number, partitionLimits?: Record<string, number>): void {
    this.totalMaxBytes = Math.max(1024, Math.floor(totalMaxBytes));
    if (partitionLimits) {
      for (const [name, limit] of Object.entries(partitionLimits)) {
        this.partitionLimits.set(name, Math.max(0, Math.floor(limit)));
      }
    }
    this.evictGlobal();
  }

  registerDiskCache(entry: DiskCacheRegistration): void {
    this.diskCaches.set(entry.name, entry);
  }

  unregisterDiskCache(name: string): boolean {
    return this.diskCaches.delete(name);
  }

  async diskStats(): Promise<GlobalDiskStats> {
    const caches: Record<string, { readonly cacheDir: string; readonly bytes: number; readonly maxBytes?: number }> = {};
    let totalDiskBytes = 0;
    for (const [name, reg] of this.diskCaches) {
      const bytes = Math.max(0, await reg.measureBytes());
      totalDiskBytes += bytes;
      caches[name] = {
        cacheDir: reg.cacheDir,
        bytes,
        ...(reg.maxBytes !== undefined ? { maxBytes: reg.maxBytes } : {}),
      };
    }
    return { totalDiskBytes, maxDiskBytes: this.totalMaxDiskBytes, caches };
  }

  async enforceDiskBudget(
    maxDiskBytes = this.totalMaxDiskBytes,
  ): Promise<{ readonly reclaimedBytes: number; readonly afterBytes: number }> {
    const limit = Math.max(0, Math.floor(maxDiskBytes));
    const current = await this.diskStats();
    if (current.totalDiskBytes <= limit) {
      return { reclaimedBytes: 0, afterBytes: current.totalDiskBytes };
    }
    const ratio = limit === 0 ? 0 : limit / current.totalDiskBytes;
    let reclaimed = 0;
    for (const reg of this.diskCaches.values()) {
      const curBytes = current.caches[reg.name]?.bytes ?? 0;
      const target = Math.floor(curBytes * ratio);
      reclaimed += Math.max(0, await reg.evictToBytes(target));
    }
    const after = await this.diskStats();
    return { reclaimedBytes: reclaimed, afterBytes: after.totalDiskBytes };
  }

  get size(): number {
    return this.entries.size;
  }

  has(partition: string, key: string): boolean {
    return this.entries.has(`${partition}::${key}`);
  }

  /** Gets entry; validates format version and refuses stale incompatible entries with a note. */
  get<T = unknown>(
    partition: string,
    key: string,
    expectedFormatVersion = CACHE_FORMAT_VERSION,
  ): { hit: boolean; value?: T; note?: string } {
    const fullKey = `${partition}::${key}`;
    const entry = this.entries.get(fullKey);
    if (!entry) return { hit: false };
    if (entry.formatVersion !== expectedFormatVersion) {
      return {
        hit: false,
        note: `[CC7106] Incompatible cache format version ${entry.formatVersion} (expected ${expectedFormatVersion}); entry refused`,
      };
    }
    entry.lastAccessed = Date.now();
    this.lruOrder.delete(fullKey);
    this.lruOrder.set(fullKey, true);
    return { hit: true, value: entry.value as T };
  }

  set<T = unknown>(
    partition: string,
    key: string,
    value: T,
    byteSize: number,
    options: {
      formatVersion?: number;
      onEvict?: (key: string, value: T) => void;
      suppressReplaceEvict?: boolean;
    } = {},
  ): void {
    const fullKey = `${partition}::${key}`;
    const size = Math.max(0, Math.floor(byteSize));
    const formatVersion = options.formatVersion ?? CACHE_FORMAT_VERSION;
    const existing = this.entries.get(fullKey);
    if (existing) {
      this.entries.delete(fullKey);
      this.lruOrder.delete(fullKey);
      this.currentBytes -= existing.byteSize;
      this.partitionBytes.set(partition, Math.max(0, (this.partitionBytes.get(partition) ?? 0) - existing.byteSize));
      if (options.suppressReplaceEvict !== true) existing.onEvict?.(existing.key, existing.value);
    }
    const entry: GlobalCacheEntry<unknown> = {
      partition,
      key,
      value,
      byteSize: size,
      formatVersion,
      lastAccessed: Date.now(),
      onEvict: options.onEvict ? (k, v) => options.onEvict!(k, v as T) : undefined,
    };
    this.entries.set(fullKey, entry);
    this.lruOrder.set(fullKey, true);
    this.currentBytes += size;
    this.partitionBytes.set(partition, (this.partitionBytes.get(partition) ?? 0) + size);

    const pLimit = this.partitionLimits.get(partition) ?? this.partitionLimits.get(categoryForPartition(partition));
    if (pLimit !== undefined && (this.partitionBytes.get(partition) ?? 0) > pLimit) {
      this.evictPartition(partition, pLimit);
    }
    this.evictGlobal();
  }

  delete(partition: string, key: string): boolean {
    const fullKey = `${partition}::${key}`;
    const entry = this.entries.get(fullKey);
    if (!entry) return false;
    this.entries.delete(fullKey);
    this.lruOrder.delete(fullKey);
    this.currentBytes -= entry.byteSize;
    this.partitionBytes.set(partition, Math.max(0, (this.partitionBytes.get(partition) ?? 0) - entry.byteSize));
    entry.onEvict?.(entry.key, entry.value);
    return true;
  }

  private evictEntry(fullKey: string, entry: GlobalCacheEntry<unknown>): void {
    this.entries.delete(fullKey);
    this.lruOrder.delete(fullKey);
    this.currentBytes -= entry.byteSize;
    const pBytes = this.partitionBytes.get(entry.partition) ?? 0;
    this.partitionBytes.set(entry.partition, Math.max(0, pBytes - entry.byteSize));
    this.partitionEvictions.set(entry.partition, (this.partitionEvictions.get(entry.partition) ?? 0) + 1);
    this.totalEvictions += 1;
    entry.onEvict?.(entry.key, entry.value);
  }

  private evictGlobal(): void {
    while (this.currentBytes > this.totalMaxBytes && this.lruOrder.size > 0) {
      const oldestKey = this.lruOrder.keys().next().value;
      if (!oldestKey) break;
      const entry = this.entries.get(oldestKey);
      if (!entry) {
        this.lruOrder.delete(oldestKey);
        continue;
      }
      this.evictEntry(oldestKey, entry);
    }
  }

  private evictPartition(partition: string, targetBytes: number): void {
    for (const fullKey of this.lruOrder.keys()) {
      if ((this.partitionBytes.get(partition) ?? 0) <= targetBytes) break;
      const entry = this.entries.get(fullKey);
      if (entry && entry.partition === partition) this.evictEntry(fullKey, entry);
    }
  }

  clear(partition?: string): void {
    if (partition) {
      for (const entry of [...this.entries.values()]) {
        if (entry.partition === partition) this.delete(partition, entry.key);
      }
    } else {
      for (const entry of this.entries.values()) entry.onEvict?.(entry.key, entry.value);
      this.entries.clear();
      this.lruOrder.clear();
      this.currentBytes = 0;
      this.partitionBytes.clear();
    }
  }

  stats(): GlobalCacheStats {
    const partitions: Record<string, { entries: number; bytes: number; evictions: number; maxBytes?: number }> = {};
    for (const entry of this.entries.values()) {
      if (!partitions[entry.partition]) {
        partitions[entry.partition] = {
          entries: 0,
          bytes: this.partitionBytes.get(entry.partition) ?? 0,
          evictions: this.partitionEvictions.get(entry.partition) ?? 0,
          maxBytes: this.partitionLimits.get(entry.partition),
        };
      }
      partitions[entry.partition]!.entries++;
    }
    return {
      totalBytes: this.currentBytes,
      maxBytes: this.totalMaxBytes,
      totalEntries: this.entries.size,
      evictions: this.totalEvictions,
      partitions,
    };
  }

  createPartition<K = string, V = unknown>(name: string, sizeOf?: (value: V) => number, maxBytes?: number): CachePartition<K, V> {
    if (maxBytes !== undefined) this.partitionLimits.set(name, maxBytes);
    return new CachePartition<K, V>(this, name, sizeOf);
  }
}

let defaultGlobalCacheService: GlobalCacheService | null = null;

export function getGlobalCacheService(totalBudget?: number): GlobalCacheService {
  if (!defaultGlobalCacheService) {
    defaultGlobalCacheService = new GlobalCacheService(totalBudget ?? 256 * 1024 * 1024);
  } else if (totalBudget !== undefined && defaultGlobalCacheService.maxBytes !== totalBudget) {
    defaultGlobalCacheService.reconfigureBudget(totalBudget);
  }
  return defaultGlobalCacheService;
}

export function setGlobalCacheService(service: GlobalCacheService | null): void {
  defaultGlobalCacheService = service;
}
