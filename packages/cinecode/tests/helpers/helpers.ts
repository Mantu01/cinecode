import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { resolveBinary } from "../../dist/esm/binary/resolver.js";

/** Creates a temporary directory cleaned up unconditionally after `fn` settles. */
export async function withTempDir<T>(fn: (dir: string) => Promise<T> | T): Promise<T>;
export async function withTempDir<T>(prefix: string, fn: (dir: string) => Promise<T> | T): Promise<T>;
export async function withTempDir<T>(
  prefixOrFn: string | ((dir: string) => Promise<T> | T),
  maybeFn?: (dir: string) => Promise<T> | T,
): Promise<T> {
  const prefix = typeof prefixOrFn === "string" ? prefixOrFn : "cinecode-test-";
  const fn = typeof prefixOrFn === "function" ? prefixOrFn : maybeFn!;
  const dir = await mkdtemp(join(tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Marks the test explicitly skipped when no working ffmpeg binary is available. */
export function requireFfmpeg(t: TestContext): string | null {
  try {
    const resolved = resolveBinary("ffmpeg");
    if (resolved.path && existsSync(resolved.path)) {
      return resolved.path;
    }
  // Note: handled: best-effort operation; failure is non-fatal
  } catch {
    // Note: resolver failure falls through to explicit test skip with reason
  }
  t.skip("requires ffmpeg");
  return null;
}

export interface SeededRng {
  readonly next: () => number;
  readonly float: (min?: number, max?: number) => number;
  readonly int: (minOrMax: number, maxExclusive?: number) => number;
  readonly pick: <T>(values: readonly T[]) => T;
  readonly shuffle: <T>(values: readonly T[]) => T[];
}

export function createSeededRng(seed: number): SeededRng {
  if (!Number.isInteger(seed)) throw new RangeError(`Seed must be an integer, got ${seed}`);
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 0x100000000;
  };
  const float = (min = 0, max = 1): number => min + (max - min) * next();
  const int = (minOrMax: number, maxExclusive?: number): number => {
    const min = maxExclusive === undefined ? 0 : minOrMax;
    const max = maxExclusive === undefined ? minOrMax : maxExclusive;
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
      throw new RangeError(`Invalid int range: [${min}, ${max})`);
    }
    return Math.floor(min + next() * (max - min));
  };
  const pick = <T>(values: readonly T[]): T => {
    if (values.length === 0) throw new RangeError("Cannot pick from an empty array");
    return values[int(values.length)]!;
  };
  const shuffle = <T>(values: readonly T[]): T[] => {
    const copy = [...values];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = int(i + 1);
      const tmp = copy[i]!;
      copy[i] = copy[j]!;
      copy[j] = tmp;
    }
    return copy;
  };
  return { next, float, int, pick, shuffle };
}
