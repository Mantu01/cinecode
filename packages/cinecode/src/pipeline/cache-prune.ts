import { dirname } from "node:path";
import type { FrameCacheIndex } from "./cache-types.js";
import { collectFrameCacheGarbage } from "./cache-gc.js";

export const DEFAULT_CACHE_DIR_LIMIT_BYTES = 2 * 1024 * 1024 * 1024;

export interface CacheGcOptions {
  readonly maxSizeBytes?: number;
  readonly maxAgeMs?: number;
}

export interface CacheGcResult {
  readonly bytesReclaimed: number;
  readonly filesDeleted: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Unified RenderCache garbage collector delegating to `collectFrameCacheGarbage`. */
export async function runCacheGarbageCollection(context: {
  readonly objectsDir: string;
  readonly indexDir: string;
  readonly indexPath: (hash: string) => string;
  readonly listIndexFiles: () => Promise<string[]>;
  readonly loadIndex: (hash: string) => Promise<FrameCacheIndex>;
  readonly invalidate: (hash: string) => Promise<void>;
  readonly options?: CacheGcOptions;
}): Promise<CacheGcResult> {
  const { objectsDir, options = {} } = context;
  const cacheDir = dirname(objectsDir);
  const maxAgeDays = options.maxAgeMs !== undefined && options.maxAgeMs > 0
    ? options.maxAgeMs / MS_PER_DAY
    : undefined;

  const result = await collectFrameCacheGarbage({
    cacheDir,
    maxSizeBytes: options.maxSizeBytes ?? DEFAULT_CACHE_DIR_LIMIT_BYTES,
    maxAgeDays,
    deleteOrphans: true,
  });

  return {
    bytesReclaimed: result.removedBytes + result.orphanBytes,
    filesDeleted: result.removedObjects + result.removedIndexes + result.removedOrphans,
  };
}
