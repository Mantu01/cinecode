import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

export interface ScopedTempDirOptions {
  readonly cacheDir?: string;
  readonly projectRoot?: string;
  readonly prefix?: string;
  readonly jobId?: string;
}

export interface ScopedTempDir {
  readonly path: string;
  readonly cleanup: () => Promise<void>;
  readonly cleanupSync: () => void;
}

const activeTempDirs = new Set<string>();
let signalHandlersRegistered = false;

function cleanupAllActiveTempDirsSync(): void {
  for (const dir of activeTempDirs) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Note: best-effort cleanup during process exit
    }
  }
  activeTempDirs.clear();
}

function ensureSignalHandlers(): void {
  if (signalHandlersRegistered) return;
  signalHandlersRegistered = true;
  process.once("exit", cleanupAllActiveTempDirsSync);
  process.once("SIGINT", () => {
    cleanupAllActiveTempDirsSync();
    process.exit(130);
  });
  process.once("SIGTERM", () => {
    cleanupAllActiveTempDirsSync();
    process.exit(143);
  });
}

export function resolveProjectTempRoot(options: Pick<ScopedTempDirOptions, "cacheDir" | "projectRoot"> = {}): string {
  if (options.cacheDir) {
    return join(resolve(options.cacheDir), "tmp");
  }
  const root = options.projectRoot ? resolve(options.projectRoot) : process.cwd();
  return join(root, ".cinecode", "cache", "tmp");
}

function buildTempDirPath(options: ScopedTempDirOptions): string {
  const tempRoot = resolveProjectTempRoot(options);
  const job = (options.jobId ?? randomUUID().slice(0, 8)).replace(/[^a-zA-Z0-9_-]/g, "_");
  const prefix = (options.prefix ?? "work").replace(/[^a-zA-Z0-9_-]/g, "_");
  const unique = randomUUID().slice(0, 6);
  return join(tempRoot, `${job}-${prefix}-${unique}`);
}

/** Creates a project-scoped temporary directory under `<cacheDir>/tmp/` with cleanup guards. */
export async function createScopedTempDir(options: ScopedTempDirOptions = {}): Promise<ScopedTempDir> {
  ensureSignalHandlers();
  const dirPath = buildTempDirPath(options);
  await mkdir(dirPath, { recursive: true });
  activeTempDirs.add(dirPath);

  const cleanupSync = (): void => {
    activeTempDirs.delete(dirPath);
    try {
      rmSync(dirPath, { recursive: true, force: true });
    } catch {
      // Note: ignore concurrent cleanup errors
    }
  };

  const cleanup = async (): Promise<void> => {
    activeTempDirs.delete(dirPath);
    await rm(dirPath, { recursive: true, force: true }).catch(() => undefined);
  };

  return { path: dirPath, cleanup, cleanupSync };
}

/** Synchronous variant of `createScopedTempDir` for constructors that cannot await. */
export function createScopedTempDirSync(options: ScopedTempDirOptions = {}): ScopedTempDir {
  ensureSignalHandlers();
  const dirPath = buildTempDirPath(options);
  mkdirSync(dirPath, { recursive: true });
  activeTempDirs.add(dirPath);

  const cleanupSync = (): void => {
    activeTempDirs.delete(dirPath);
    try {
      rmSync(dirPath, { recursive: true, force: true });
    } catch {
      // Note: ignore concurrent cleanup errors
    }
  };

  const cleanup = async (): Promise<void> => {
    activeTempDirs.delete(dirPath);
    await rm(dirPath, { recursive: true, force: true }).catch(() => undefined);
  };

  return { path: dirPath, cleanup, cleanupSync };
}
