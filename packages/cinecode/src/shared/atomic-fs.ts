import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

const RETRY_ERRORS = new Set(["EPERM", "EBUSY", "EACCES"]);
const RETRY_DELAYS_MS = [10, 25, 50, 100] as const;

function isRetryableRenameError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return typeof code === "string" && RETRY_ERRORS.has(code);
}

function uniqueTempPath(targetPath: string): string {
  return join(dirname(targetPath), `.${basename(targetPath)}.${randomUUID()}.tmp`);
}

function sleepSync(ms: number): void {
  const view = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(view, 0, 0, ms);
}

async function renameWithRetry(fromPath: string, toPath: string): Promise<void> {
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      await rename(fromPath, toPath);
      return;
    } catch (error) {
      if (!isRetryableRenameError(error) || attempt >= RETRY_DELAYS_MS.length) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]!));
    }
  }
}

function renameSyncWithRetry(fromPath: string, toPath: string): void {
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      renameSync(fromPath, toPath);
      return;
    } catch (error) {
      if (!isRetryableRenameError(error) || attempt >= RETRY_DELAYS_MS.length) {
        throw error;
      }
      sleepSync(RETRY_DELAYS_MS[attempt]!);
    }
  }
}

/** Atomically writes bytes, string, or scatter-gather buffers via unique temp + retryable rename. */
export async function writeFileAtomic(
  targetPath: string,
  data: string | Uint8Array | readonly Uint8Array[],
  encoding: BufferEncoding = "utf8",
): Promise<void> {
  const dir = dirname(targetPath);
  await mkdir(dir, { recursive: true });
  const tempPath = uniqueTempPath(targetPath);
  try {
    if (Array.isArray(data)) {
      const fh = await open(tempPath, "w");
      try {
        await fh.writev(data as readonly Uint8Array[]);
      } finally {
        await fh.close();
      }
    } else if (typeof data === "string") {
      await writeFile(tempPath, data, encoding);
    } else {
      await writeFile(tempPath, data);
    }
    await renameWithRetry(tempPath, targetPath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** Synchronous atomic file write safe on Windows/POSIX with bounded retry on rename contention. */
export function writeFileAtomicSync(
  targetPath: string,
  data: string | Uint8Array,
  encoding: BufferEncoding = "utf8",
): void {
  const dir = dirname(targetPath);
  mkdirSync(dir, { recursive: true });
  const tempPath = uniqueTempPath(targetPath);
  try {
    if (typeof data === "string") {
      writeFileSync(tempPath, data, encoding);
    } else {
      writeFileSync(tempPath, data);
    }
    renameSyncWithRetry(tempPath, targetPath);
  } catch (error) {
    try {
      rmSync(tempPath, { force: true });
    } catch {
      // Note: best-effort temp file cleanup on atomic write abort
    }
    throw error;
  }
}

/** Serializes a value as pretty JSON and writes it atomically. */
export async function atomicWriteJson(targetPath: string, value: unknown): Promise<void> {
  await writeFileAtomic(targetPath, `${JSON.stringify(value, null, 2)}\n`);
}

/** Synchronous {@link atomicWriteJson} for probes that must finish before exit. */
export function atomicWriteJsonSync(targetPath: string, value: unknown): void {
  writeFileAtomicSync(targetPath, `${JSON.stringify(value, null, 2)}\n`);
}
