import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

export type TerminationSignal = "SIGINT" | "SIGTERM";

export interface CancellationOptions {
  readonly onCancel: (signal: TerminationSignal) => Promise<void> | void;
  readonly gracePeriodMs?: number;
  readonly exitCodes?: Partial<Record<TerminationSignal, number>>;
  readonly forceExitCode?: number;
  readonly exitProcess?: boolean;
  readonly onForceExit?: (signal: TerminationSignal) => void;
}

export const DEFAULT_SIGNAL_EXIT_CODES: Readonly<Record<TerminationSignal, number>> = {
  SIGINT: 130,
  SIGTERM: 143,
};

export class CancellationController {
  private readonly options: CancellationOptions;
  private installed = false;
  private cancelRequested = false;
  private completing = false;
  private pressCount = 0;
  private readonly handler = (signal: TerminationSignal): void => {
    void this.handleSignal(signal);
  };
  private readonly onSigint = (): void => this.handler("SIGINT");
  private readonly onSigterm = (): void => this.handler("SIGTERM");

  constructor(options: CancellationOptions) {
    this.options = options;
  }

  get cancelled(): boolean {
    return this.cancelRequested;
  }

  install(): void {
    if (this.installed) return;
    this.installed = true;
    process.on("SIGINT", this.onSigint);
    process.on("SIGTERM", this.onSigterm);
  }

  dispose(): void {
    if (!this.installed) return;
    this.installed = false;
    process.off("SIGINT", this.onSigint);
    process.off("SIGTERM", this.onSigterm);
  }

  private async handleSignal(signal: TerminationSignal): Promise<void> {
    this.pressCount += 1;
    if (this.pressCount > 1 || this.completing) {
      this.options.onForceExit?.(signal);
      return;
    }
    this.completing = true;
    await this.cancel(signal);
  }

  async cancel(signal: TerminationSignal = "SIGINT"): Promise<void> {
    if (this.cancelRequested) return;
    this.cancelRequested = true;
    const gracePeriod = Math.max(0, this.options.gracePeriodMs ?? 3000);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolvePromise) => {
      timer = setTimeout(resolvePromise, gracePeriod);
    });
    try {
      await Promise.race([Promise.resolve(this.options.onCancel(signal)), timeout]);
    } catch {
      void 0;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}

export function createCancellationController(options: CancellationOptions): CancellationController {
  return new CancellationController(options);
}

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
  if (options.cacheDir) return join(resolve(options.cacheDir), "tmp");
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

function registerScopedTempDir(dirPath: string): ScopedTempDir {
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

export async function createScopedTempDir(options: ScopedTempDirOptions = {}): Promise<ScopedTempDir> {
  ensureSignalHandlers();
  const dirPath = buildTempDirPath(options);
  await mkdir(dirPath, { recursive: true });
  return registerScopedTempDir(dirPath);
}

export function createScopedTempDirSync(options: ScopedTempDirOptions = {}): ScopedTempDir {
  ensureSignalHandlers();
  const dirPath = buildTempDirPath(options);
  mkdirSync(dirPath, { recursive: true });
  return registerScopedTempDir(dirPath);
}
