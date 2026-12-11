import { freemem } from "node:os";
import { Worker } from "node:worker_threads";
import type { PreviewImageFormat } from "../server-render.js";
import type { PreviewFrame } from "../types.js";
import type { EffectsPreviewMode, PreviewCameraState, PreviewLayerState } from "../../renderer/preview-engine.js";
import type { ResolutionScale } from "../../renderer/scale.js";
import type { WorkerRpcRequest, WorkerRpcResponse, WorkerSnapshotPayload } from "./worker-types.js";

export interface WorkerHostInitOptions {
  readonly rootDir: string;
  readonly configPath: string;
  readonly readOnly: boolean;
  readonly memoryBudgetMb: number;
  readonly effectsMode?: EffectsPreviewMode;
  readonly prewarmStandby?: boolean;
}

interface WorkerInstance {
  readonly worker: Worker;
  readonly pending: Map<number, (res: WorkerRpcResponse) => void>;
}

const STANDBY_FREE_MEM_THRESHOLD_BYTES = 512 * 1024 * 1024;

/** Manages an isolated HMR Worker thread with atomic swap + terminate heap reclamation. */
export class HmrWorkerHost {
  private active: WorkerInstance | null = null;
  private standby: WorkerInstance | null = null;
  private initOpts: WorkerHostInitOptions | null = null;
  private reqCounter = 0;
  private disposed = false;

  private spawnInstance(): WorkerInstance {
    const workerUrl = new URL("./hmr-worker.js", import.meta.url);
    const worker = new Worker(workerUrl);
    const pending = new Map<number, (res: WorkerRpcResponse) => void>();
    worker.on("message", (res: WorkerRpcResponse) => {
      const resolve = pending.get(res.id);
      if (resolve) {
        pending.delete(res.id);
        resolve(res);
      }
    });
    worker.on("error", () => {
      for (const resolve of pending.values()) {
        resolve({ id: -1, kind: "ack", ok: false });
      }
      pending.clear();
    });
    worker.on("exit", () => {
      for (const resolve of pending.values()) {
        resolve({ id: -1, kind: "ack", ok: false });
      }
      pending.clear();
    });
    return { worker, pending };
  }

  private rpc(instance: WorkerInstance, payload: Record<string, unknown>): Promise<WorkerRpcResponse> {
    if (this.disposed) return Promise.resolve({ id: -1, kind: "ack", ok: false });
    const id = ++this.reqCounter;
    return new Promise((resolve) => {
      instance.pending.set(id, resolve);
      instance.worker.postMessage({ ...payload, id } as WorkerRpcRequest);
    });
  }

  private async maybePrewarmStandby(opts: WorkerHostInitOptions): Promise<void> {
    if (this.disposed || this.standby || opts.prewarmStandby === false) return;
    if (freemem() < STANDBY_FREE_MEM_THRESHOLD_BYTES) return;
    const candidate = this.spawnInstance();
    candidate.worker.unref();
    this.standby = candidate;
    await this.rpc(candidate, {
      kind: "init",
      rootDir: opts.rootDir,
      configPath: opts.configPath,
      readOnly: opts.readOnly,
      memoryBudgetMb: opts.memoryBudgetMb,
      prewarm: true,
    });
  }

  async init(opts: WorkerHostInitOptions): Promise<WorkerSnapshotPayload> {
    this.initOpts = opts;
    const inst = this.standby ?? this.spawnInstance();
    this.standby = null;
    inst.worker.ref();
    this.active = inst;
    const res = await this.rpc(inst, {
      kind: "init",
      rootDir: opts.rootDir,
      configPath: opts.configPath,
      readOnly: opts.readOnly,
      memoryBudgetMb: opts.memoryBudgetMb,
      effectsMode: opts.effectsMode,
    });
    void this.maybePrewarmStandby(opts);
    if (res.kind !== "init") {
      throw new Error("HMR worker failed to initialize.");
    }
    return res.snapshot;
  }

  async applyChanges(params: {
    readonly files: readonly string[];
    readonly mediaFiles?: readonly string[];
    readonly pluginFiles?: readonly string[];
    readonly sourceFiles?: readonly string[];
    readonly configFiles?: readonly string[];
  }): Promise<WorkerSnapshotPayload> {
    if (!this.active) {
      throw new Error("HMR worker is not running.");
    }
    const res = await this.rpc(this.active, { kind: "changes", ...params });
    if (res.kind !== "changes") {
      throw new Error("HMR worker dropped change request.");
    }
    return res.snapshot;
  }

  async recycle(nextOpts?: Partial<WorkerHostInitOptions>): Promise<WorkerSnapshotPayload> {
    const merged: WorkerHostInitOptions = {
      ...(this.initOpts ?? { rootDir: process.cwd(), configPath: "", readOnly: true, memoryBudgetMb: 512 }),
      ...nextOpts,
    };
    this.initOpts = merged;
    const oldActive = this.active;
    const nextInst = this.standby ?? this.spawnInstance();
    this.standby = null;
    nextInst.worker.ref();

    const initRes = await this.rpc(nextInst, {
      kind: "init",
      rootDir: merged.rootDir,
      configPath: merged.configPath,
      readOnly: merged.readOnly,
      memoryBudgetMb: merged.memoryBudgetMb,
      effectsMode: merged.effectsMode,
    });
    if (initRes.kind !== "init") {
      await nextInst.worker.terminate().catch(() => 0);
      throw new Error("Replacement HMR worker failed to boot.");
    }

    this.active = nextInst;
    if (oldActive) {
      await this.rpc(oldActive, { kind: "dispose" }).catch(() => undefined);
      await oldActive.worker.terminate().catch(() => 0);
    }
    void this.maybePrewarmStandby(merged);
    return initRes.snapshot;
  }

  async renderPreview(params: {
    readonly nodeId: string;
    readonly frame: number;
    readonly scale: ResolutionScale;
    readonly camera?: PreviewCameraState;
    readonly effectsMode: EffectsPreviewMode;
    readonly layerState?: PreviewLayerState;
    readonly format: PreviewImageFormat;
    readonly quality: number;
    readonly seed: number;
    readonly requestSeq?: number;
  }): Promise<PreviewFrame> {
    if (!this.active) throw new Error("HMR worker is not initialized.");
    const res = await this.rpc(this.active, { kind: "render", ...params });
    if (res.kind !== "render") throw new Error("Render canceled or worker recycled.");
    if (!res.ok || !res.frame) {
      const err = new Error(res.error?.message ?? "Preview render failed") as Error & { code?: string; overlay?: unknown };
      if (res.error?.code) err.code = res.error.code;
      if (res.error?.overlay) err.overlay = res.error.overlay;
      throw err;
    }
    const buf = res.arrayBuffer ? Buffer.from(res.arrayBuffer) : res.frame.buffer;
    return { ...res.frame, buffer: buf };
  }

  abortRender(requestSeq: number): void {
    if (!this.active || this.disposed) return;
    this.active.worker.postMessage({ id: ++this.reqCounter, kind: "abort", requestSeq } satisfies WorkerRpcRequest);
  }

  async getStats(): Promise<{ rssBytes: number; heapUsed: number; graphRevision: number; pooledEngineCount: number } | null> {
    if (!this.active || this.disposed) return null;
    const res = await this.rpc(this.active, { kind: "stats" });
    return res.kind === "stats" ? res : null;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    const instances = [this.active, this.standby].filter((i): i is WorkerInstance => i !== null);
    this.active = null;
    this.standby = null;
    for (const inst of instances) {
      try {
        await Promise.race([
          this.rpc(inst, { kind: "dispose" }),
          new Promise<void>((r) => setTimeout(r, 250)),
        ]);
      } catch {
        // Note: handled: force terminate right below
      }
      await inst.worker.terminate().catch(() => 0);
    }
  }
}
