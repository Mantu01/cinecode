export interface LruCacheOptions<K, V> {
  readonly maxEntries?: number;
  readonly maxBytes?: number;
  readonly sizeOf?: (value: V) => number;
  readonly onEvict?: (key: K, value: V) => void;
}

export class LruCache<K, V> {
  private readonly map = new Map<K, V>();
  private readonly sizes = new Map<K, number>();
  private bytes = 0;
  private evictions = 0;
  private readonly maxEntries: number;
  private maxBytes: number;
  private readonly sizeOf: (value: V) => number;
  private readonly onEvict?: (key: K, value: V) => void;

  constructor(options: LruCacheOptions<K, V> = {}) {
    this.maxEntries = options.maxEntries ?? Number.POSITIVE_INFINITY;
    this.maxBytes = options.maxBytes ?? Number.POSITIVE_INFINITY;
    this.sizeOf = options.sizeOf ?? (() => 0);
    this.onEvict = options.onEvict;
  }

  get size(): number {
    return this.map.size;
  }

  get byteSize(): number {
    return this.bytes;
  }

  get evictionCount(): number {
    return this.evictions;
  }

  get limitBytes(): number {
    return this.maxBytes;
  }

  setMaxBytes(maxBytes: number): void {
    this.maxBytes = Math.max(0, maxBytes);
    this.evict();
  }

  peek(key: K): V | undefined {
    return this.map.get(key);
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  get(key: K): V | undefined {
    const value = this.map.get(key);
    if (value !== undefined) {
      this.map.delete(key);
      this.map.set(key, value);
    }
    return value;
  }

  set(key: K, value: V, explicitBytes?: number): void {
    const previous = this.map.get(key);
    if (previous !== undefined) {
      this.bytes -= this.sizes.get(key) ?? 0;
      this.map.delete(key);
      this.sizes.delete(key);
      if (previous !== value) {
        this.onEvict?.(key, previous);
      }
    }
    const itemBytes = explicitBytes ?? this.sizeOf(value);
    this.map.set(key, value);
    this.sizes.set(key, itemBytes);
    this.bytes += itemBytes;
    this.evict();
  }

  delete(key: K, notify = true): boolean {
    const value = this.map.get(key);
    if (value === undefined) return false;
    this.bytes -= this.sizes.get(key) ?? 0;
    this.map.delete(key);
    this.sizes.delete(key);
    if (notify) this.onEvict?.(key, value);
    return true;
  }

  clear(notify = true): void {
    if (notify && this.onEvict) {
      for (const [key, value] of this.map) {
        this.onEvict(key, value);
      }
    }
    this.map.clear();
    this.sizes.clear();
    this.bytes = 0;
  }

  keys(): IterableIterator<K> {
    return this.map.keys();
  }

  values(): IterableIterator<V> {
    return this.map.values();
  }

  entries(): IterableIterator<[K, V]> {
    return this.map.entries();
  }

  private evict(): void {
    while ((this.map.size > this.maxEntries || this.bytes > this.maxBytes) && this.map.size > 0) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      const value = this.map.get(oldest);
      this.bytes -= this.sizes.get(oldest) ?? 0;
      this.map.delete(oldest);
      this.sizes.delete(oldest);
      this.evictions += 1;
      if (value !== undefined) this.onEvict?.(oldest, value);
    }
  }
}

export function enforceMapLruBounds<K, V>(
  map: Map<K, V>,
  maxEntries: number,
  maxBytes: number,
  sizeOf: (value: V) => number,
  onEvict?: (key: K, value: V, itemBytes: number) => void,
): number {
  let bytes = 0;
  for (const v of map.values()) bytes += sizeOf(v);
  while ((map.size > maxEntries || bytes > maxBytes) && map.size > 0) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    const value = map.get(oldest)!;
    const itemBytes = sizeOf(value);
    bytes -= itemBytes;
    map.delete(oldest);
    onEvict?.(oldest, value, itemBytes);
  }
  return bytes;
}
