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
