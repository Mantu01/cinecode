import { Worker } from "node:worker_threads";
import type {
  TypecheckDiagnosticItem,
  TypecheckWorkerRequest,
  TypecheckWorkerResponse,
} from "./typecheck-worker.js";

export type { TypecheckDiagnosticItem };

/** Asynchronous non-blocking host controller for incremental background TypeScript checks. */
export class TypecheckHost {
  private worker: Worker | null = null;
  private reqCounter = 0;
  private latestGeneration = 0;
  private readonly pending = new Map<number, (res: TypecheckWorkerResponse) => void>();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private initializedRoot: string | null = null;

  private ensureWorker(rootDir?: string): Worker {
    if (this.worker) return this.worker;
    const workerUrl = new URL("./typecheck-worker.js", import.meta.url);
    const worker = new Worker(workerUrl, rootDir ? { workerData: { rootDir } } : undefined);
    worker.unref();
    worker.on("message", (res: TypecheckWorkerResponse) => {
      const resolve = this.pending.get(res.id);
      if (resolve) {
        this.pending.delete(res.id);
        resolve(res);
      }
    });
    worker.on("error", () => {
      for (const resolve of this.pending.values()) {
        resolve({ id: -1, ok: true, available: false, diagnostics: [] });
      }
      this.pending.clear();
      this.worker = null;
    });
    this.worker = worker;
    return worker;
  }

  private rpc(req: Omit<TypecheckWorkerRequest, "id">, rootDir?: string): Promise<TypecheckWorkerResponse> {
    if (this.disposed) return Promise.resolve({ id: -1, ok: true, available: false, diagnostics: [] });
    const id = ++this.reqCounter;
    const worker = this.ensureWorker(rootDir);
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      worker.postMessage({ ...req, id } satisfies TypecheckWorkerRequest);
    });
  }

  async checkFiles(
    rootDir: string,
    files: readonly string[],
    virtualMediaDts?: string,
  ): Promise<{ readonly available: boolean; readonly diagnostics: readonly TypecheckDiagnosticItem[]; readonly stale: boolean }> {
    const tsFiles = files.filter((f) => /\.(?:ts|tsx|mts|cts)$/i.test(f));
    if (tsFiles.length === 0 || this.disposed) {
      return { available: true, diagnostics: [], stale: false };
    }
    const gen = ++this.latestGeneration;
    if (this.initializedRoot !== rootDir) {
      this.initializedRoot = rootDir;
      await this.rpc({ kind: "init", rootDir, virtualMediaDts }, rootDir);
    }
    const res = await this.rpc({ kind: "check", files: tsFiles, virtualMediaDts }, rootDir);
    return {
      available: res.available,
      diagnostics: res.diagnostics,
      stale: gen !== this.latestGeneration,
    };
  }

  scheduleCheck(
    rootDir: string,
    files: readonly string[],
    virtualMediaDts: string | undefined,
    onDiagnostics: (result: { readonly diagnostics: readonly TypecheckDiagnosticItem[]; readonly checkedFiles: readonly string[] }) => void,
    delayMs = 80,
  ): void {
    if (this.disposed) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (this.disposed) return;
      void this.checkFiles(rootDir, files, virtualMediaDts).then((res) => {
        if (!res.stale && !this.disposed && res.available) {
          onDiagnostics({ diagnostics: res.diagnostics, checkedFiles: files });
        }
      });
    }, delayMs);
    this.debounceTimer.unref();
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    for (const resolve of this.pending.values()) {
      resolve({ id: -1, ok: true, available: false, diagnostics: [] });
    }
    this.pending.clear();
    const w = this.worker;
    this.worker = null;
    if (w) {
      await w.terminate().catch(() => 0);
    }
  }
}
