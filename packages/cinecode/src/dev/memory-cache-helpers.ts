import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import { canonicalPathIdentity } from "../media/paths.js";

export interface MemoryRamEntry {
  readonly kind: "metadata" | "frame" | "audio" | "remote" | "waveform";
  readonly sourceId?: string;
  readonly mtimeMs?: number;
  readonly size?: number;
  readonly bytes: number;
  readonly data: unknown;
}

export function hashMemoryCacheKey(filePath: string, extra = ""): string {
  const identity = canonicalPathIdentity(filePath);
  return createHash("sha256").update(identity).update(extra).digest("hex");
}

export function computeMemoryCacheStats(
  entries: Iterable<MemoryRamEntry>,
  hits: number,
  misses: number,
): { hits: number; misses: number; hitRate: number; frameCount: number; frameBytes: number } {
  const total = hits + misses;
  let frameCount = 0;
  let frameBytes = 0;
  for (const entry of entries) {
    if (entry.kind === "frame") {
      frameCount += 1;
      frameBytes += entry.bytes;
    }
  }
  return { hits, misses, hitRate: total > 0 ? hits / total : 0, frameCount, frameBytes };
}

export function cleanupMemorySpillDir(roTempDir: string | null): void {
  if (!roTempDir) return;
  try {
    rmSync(roTempDir, { recursive: true, force: true });
  } catch {
    // Note: handled: best-effort cleanup of temp read-only spill directory
  }
}
