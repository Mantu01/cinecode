import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { chmod, chown, copyFile, mkdir, open, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { ErrorCode } from "../errors/code-enum.js";

const RETRY_ERRORS = new Set(["EPERM", "EBUSY", "EACCES"]);
const RETRY_DELAYS_MS = [10, 25, 50, 100] as const;
const COPY_FALLBACK_ERRORS = new Set(["EXDEV", "EPERM", "ENOTSUP", "EACCES", "EINVAL", "ENOSYS"]);

export interface AtomicWriteOptions {
  readonly fileMode?: number;
  readonly verifyChecksum?: boolean;
  readonly preserveOwnership?: boolean;
  readonly allowCopyFallback?: boolean;
  readonly encoding?: BufferEncoding;
}

export interface AtomicWriteResult {
  readonly outputPath: string;
  readonly checksum: string;
  readonly sizeBytes: number;
  readonly usedCopyFallback: boolean;
}

export class AtomicWriteError extends Error {
  readonly code = ErrorCode.CC4008;
  readonly targetPath: string;
  readonly tempPath: string;

  constructor(targetPath: string, tempPath: string, message: string, options?: { cause?: unknown }) {
    super(`Output write failed: ${targetPath}. ${message}`, options);
    this.name = "AtomicWriteError";
    this.targetPath = targetPath;
    this.tempPath = tempPath;
  }
}

const activeTempFiles = new Set<string>();

function isRetryableRenameError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return typeof code === "string" && RETRY_ERRORS.has(code);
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
      if (!isRetryableRenameError(error) || attempt >= RETRY_DELAYS_MS.length) throw error;
      await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]!));
    }
  }
}

function renameSyncWithRetry(fromPath: string, toPath: string): void {
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      renameSync(fromPath, toPath);
      return;
    } catch (error) {
      if (!isRetryableRenameError(error) || attempt >= RETRY_DELAYS_MS.length) throw error;
      sleepSync(RETRY_DELAYS_MS[attempt]!);
    }
  }
}

export function temporaryPathFor(targetPath: string): string {
  const ext = extname(targetPath);
  const stem = ext ? basename(targetPath, ext) : basename(targetPath);
  return join(dirname(targetPath), `.${stem}.${randomUUID()}.tmp${ext}`);
}

export function registerTempFile(path: string): void {
  activeTempFiles.add(path);
}

export function unregisterTempFile(path: string): void {
  activeTempFiles.delete(path);
}

export function listActiveTempFiles(): readonly string[] {
  return [...activeTempFiles];
}

export async function cleanupTemp(): Promise<void> {
  const files = [...activeTempFiles];
  activeTempFiles.clear();
  await Promise.all(files.map((file) => rm(file, { force: true }).catch(() => undefined)));
}

async function fileChecksum(path: string): Promise<string> {
  const info = await stat(path);
  const hash = createHash("sha256");
  const handle = await open(path, "r");
  try {
    const chunk = Buffer.allocUnsafe(Math.min(1024 * 1024, Math.max(1, info.size)));
    let position = 0;
    while (position < info.size) {
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, position);
      if (bytesRead <= 0) break;
      hash.update(chunk.subarray(0, bytesRead));
      position += bytesRead;
    }
  } finally {
    await handle.close();
  }
  return hash.digest("hex");
}

async function applyMetadata(tempPath: string, targetPath: string, options: AtomicWriteOptions): Promise<void> {
  await chmod(tempPath, options.fileMode ?? 0o644).catch(() => undefined);
  if (options.preserveOwnership === false) return;
  const existing = await stat(targetPath).catch(() => null);
  if (!existing) return;
  await chown(tempPath, existing.uid, existing.gid).catch(() => undefined);
}

async function copyVerifyDelete(tempPath: string, targetPath: string): Promise<string> {
  const staging = join(dirname(targetPath), `.${basename(targetPath)}.${randomUUID()}.staged`);
  await copyFile(tempPath, staging);
  const [sourceChecksum, stagedChecksum] = await Promise.all([fileChecksum(tempPath), fileChecksum(staging)]);
  if (sourceChecksum !== stagedChecksum) {
    await rm(staging, { force: true });
    throw new AtomicWriteError(targetPath, tempPath, "Cross-volume copy verification failed; target left untouched");
  }
  try {
    await renameWithRetry(staging, targetPath);
  } catch (error) {
    const backup = join(dirname(targetPath), `.${basename(targetPath)}.${randomUUID()}.bak`);
    const backedUp = await renameWithRetry(targetPath, backup).then(() => true).catch(() => false);
    if (!backedUp) {
      await rm(staging, { force: true }).catch(() => undefined);
      throw error;
    }
    try {
      await renameWithRetry(staging, targetPath);
      await rm(backup, { force: true }).catch(() => undefined);
    } catch (swapError) {
      await renameWithRetry(backup, targetPath).catch(() => undefined);
      await rm(staging, { force: true }).catch(() => undefined);
      throw swapError;
    }
  }
  await rm(tempPath, { force: true });
  return stagedChecksum;
}

export async function promoteTempFile(
  tempPath: string,
  targetPath: string,
  options: AtomicWriteOptions = {},
): Promise<AtomicWriteResult> {
  await mkdir(dirname(targetPath), { recursive: true });
  await applyMetadata(tempPath, targetPath, options);
  const checksum = options.verifyChecksum === false ? "" : await fileChecksum(tempPath);
  let usedCopyFallback = false;
  try {
    await renameWithRetry(tempPath, targetPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? "";
    if (options.allowCopyFallback === false || !COPY_FALLBACK_ERRORS.has(code)) {
      throw new AtomicWriteError(targetPath, tempPath, `Atomic rename failed: ${code || String(error)}`, { cause: error });
    }
    usedCopyFallback = true;
    await copyVerifyDelete(tempPath, targetPath).catch((fallbackError: unknown) => {
      throw new AtomicWriteError(targetPath, tempPath, "Cross-device promotion failed", { cause: fallbackError });
    });
  }
  unregisterTempFile(tempPath);
  const info = await stat(targetPath);
  return { outputPath: targetPath, checksum, sizeBytes: info.size, usedCopyFallback };
}

export async function withAtomicOutput(
  targetPath: string,
  writer: (tempPath: string) => Promise<void>,
  options: AtomicWriteOptions = {},
): Promise<AtomicWriteResult> {
  const resolvedTarget = resolve(targetPath);
  await mkdir(dirname(resolvedTarget), { recursive: true });
  const tempPath = temporaryPathFor(resolvedTarget);
  registerTempFile(tempPath);
  try {
    await writer(tempPath);
    return await promoteTempFile(tempPath, resolvedTarget, options);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    unregisterTempFile(tempPath);
    throw error;
  }
}

/** Atomically writes string, bytes, or vector buffers with retryable rename and cross-volume fallback. */
export async function writeFileAtomic(
  targetPath: string,
  data: string | Uint8Array | readonly Uint8Array[],
  encodingOrOptions: BufferEncoding | AtomicWriteOptions = {},
): Promise<AtomicWriteResult> {
  const options: AtomicWriteOptions =
    typeof encodingOrOptions === "string" ? { encoding: encodingOrOptions } : encodingOrOptions;
  const encoding = options.encoding ?? "utf8";
  return withAtomicOutput(
    targetPath,
    async (tempPath) => {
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
    },
    options,
  );
}

/** Synchronous atomic file write safe on Windows/POSIX with bounded retry on rename contention. */
export function writeFileAtomicSync(
  targetPath: string,
  data: string | Uint8Array,
  encoding: BufferEncoding = "utf8",
): void {
  const dir = dirname(targetPath);
  mkdirSync(dir, { recursive: true });
  const tempPath = temporaryPathFor(targetPath);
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

export async function pruneTemp(directory: string): Promise<number> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  let removed = 0;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.startsWith(".") || !/\.tmp(?:\.[^.]+)?$/.test(entry.name)) continue;
    await rm(join(directory, entry.name), { force: true }).catch(() => undefined);
    removed += 1;
  }
  return removed;
}

export async function isSameVolume(first: string, second: string): Promise<boolean> {
  const [left, right] = await Promise.all([
    stat(dirname(resolve(first))).catch(() => null),
    stat(dirname(resolve(second))).catch(() => null),
  ]);
  if (!left || !right) return false;
  return left.dev === right.dev;
}
