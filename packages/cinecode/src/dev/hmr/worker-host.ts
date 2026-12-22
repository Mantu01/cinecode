import { freemem } from "node:os";
import { Worker } from "node:worker_threads";
import type { Composition } from "../../core/types/index.js";
import { createError, ErrorCode } from "../../errors/index.js";
import type { PreviewImageFormat } from "../server-render.js";
import type { PreviewFrame } from "../types.js";
import type { EffectsPreviewMode, PreviewCameraState, PreviewLayerState } from "../../renderer/preview-engine.js";
import type { ResolutionScale } from "../../renderer/engine-types.js";
import type { PreviewOnionSkinConfig, WorkerRpcRequest, WorkerRpcResponse, WorkerSnapshotPayload } from "./worker-types.js";

export interface WorkerHostInitOptions {
  readonly rootDir: string;
  readonly configPath: string;
  readonly readOnly: boolean;
  readonly memoryBudgetMb: number;
  readonly mediaDir?: string;
  readonly sourceDir?: string;
  readonly effectsMode?: EffectsPreviewMode;
  readonly entryFile?: string;
  readonly prewarmStandby?: boolean;
}

interface PendingRpcEntry {
  readonly resolve: (res: WorkerRpcResponse) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

interface WorkerInstance {
  readonly worker: Worker;
  readonly pending: Map<number, PendingRpcEntry>;
}

const STANDBY_FREE_MEM_THRESHOLD_BYTES = 512 * 1024 * 1024;
const DEFAULT_RPC_TIMEOUT_MS = 30_000;

export interface WorkerAssetResult {
  readonly contentType?: string;
  readonly buffer?: Buffer;
  readonly text?: string;
  readonly json?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

/** Manages an isolated HMR Worker thread with atomic swap + terminate heap reclamation. */
export class HmrWorkerHost {
  private active: WorkerInstance | null = null;
  private standby: WorkerInstance | null = null;
  private initOpts: WorkerHostInitOptions | null = null;
  private reqCounter = 0;
  private disposed = false;

  private spawnInstance(opts?: Partial<WorkerHostInitOptions>): WorkerInstance {
    const workerUrl = new URL("./worker.js", import.meta.url);
    const workerData = opts?.rootDir
      ? { rootDir: opts.rootDir, mediaDir: opts.mediaDir, sourceDir: opts.sourceDir, readOnly: opts.readOnly }
      : undefined;
    const worker = new Worker(workerUrl, workerData ? { workerData } : undefined);
    const pending = new Map<number, PendingRpcEntry>();
    const inst: WorkerInstance = { worker, pending };
    const settleAllPending = (reason: string): void => {
      if (this.active === inst) this.active = null;
      if (this.standby === inst) this.standby = null;
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.resolve({ id: -1, kind: "ack", ok: false, error: reason });
      }
      pending.clear();
    };
    worker.on("message", (res: WorkerRpcResponse) => {
      const entry = pending.get(res.id);
      if (entry) {
        pending.delete(res.id);
        clearTimeout(entry.timer);
        entry.resolve(res);
      }
    });
    worker.on("error", (err) => {
      settleAllPending(`HMR worker error: ${err instanceof Error ? err.message : String(err)}`);
    });
    worker.on("exit", (code) => {
      settleAllPending(`HMR worker exited with code ${code}`);
    });
    return inst;
  }

  private rpc(instance: WorkerInstance, payload: Record<string, unknown>, timeoutMs = DEFAULT_RPC_TIMEOUT_MS): Promise<WorkerRpcResponse> {
    if (this.disposed) return Promise.resolve({ id: -1, kind: "ack", ok: false, error: "HMR worker host disposed" });
    const id = ++this.reqCounter;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (instance.pending.delete(id)) {
          resolve({ id, kind: "ack", ok: false, error: `HMR worker RPC '${String(payload.kind ?? "unknown")}' timed out after ${timeoutMs}ms` });
        }
      }, timeoutMs);
      instance.pending.set(id, { resolve, timer });
      instance.worker.postMessage({ ...payload, id } as WorkerRpcRequest);
    });
  }

  private async maybePrewarmStandby(opts: WorkerHostInitOptions): Promise<void> {
    if (this.disposed || this.standby || opts.prewarmStandby === false) return;
    if (freemem() < STANDBY_FREE_MEM_THRESHOLD_BYTES) return;
    const candidate = this.spawnInstance(opts);
    candidate.worker.unref();
    this.standby = candidate;
    await this.rpc(candidate, {
      kind: "init",
      rootDir: opts.rootDir,
      configPath: opts.configPath,
      readOnly: opts.readOnly,
      memoryBudgetMb: opts.memoryBudgetMb,
      mediaDir: opts.mediaDir,
      sourceDir: opts.sourceDir,
      prewarm: true,
    });
  }

  async init(opts: WorkerHostInitOptions): Promise<WorkerSnapshotPayload> {
    this.initOpts = opts;
    const inst = this.standby ?? this.spawnInstance(opts);
    this.standby = null;
    inst.worker.ref();
    this.active = inst;
    const res = await this.rpc(
      inst,
      {
        kind: "init",
        rootDir: opts.rootDir,
        configPath: opts.configPath,
        readOnly: opts.readOnly,
        memoryBudgetMb: opts.memoryBudgetMb,
        mediaDir: opts.mediaDir,
        sourceDir: opts.sourceDir,
        effectsMode: opts.effectsMode,
        entryFile: opts.entryFile,
      },
      90_000,
    );
    void this.maybePrewarmStandby(opts);
    if (res.kind !== "init") {
      const detail = res.kind === "ack" && res.error ? `: ${res.error}` : "";
      throw createError(ErrorCode.CC4010, { frame: 0, reason: `HMR worker failed to initialize${detail}` });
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
      throw createError(ErrorCode.CC4010, { frame: 0, reason: "HMR worker is not running." });
    }
    const res = await this.rpc(this.active, { kind: "changes", ...params });
    if (res.kind !== "changes") {
      throw createError(ErrorCode.CC4010, { frame: 0, reason: "HMR worker dropped change request." });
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
    const nextInst = this.standby ?? this.spawnInstance(merged);
    this.standby = null;
    nextInst.worker.ref();

    const initRes = await this.rpc(nextInst, {
      kind: "init",
      rootDir: merged.rootDir,
      configPath: merged.configPath,
      entryFile: merged.entryFile,
      readOnly: merged.readOnly,
      memoryBudgetMb: merged.memoryBudgetMb,
      mediaDir: merged.mediaDir,
      sourceDir: merged.sourceDir,
      effectsMode: merged.effectsMode,
    });
    if (initRes.kind !== "init") {
      await nextInst.worker.terminate().catch(() => 0);
      throw createError(ErrorCode.CC4010, { frame: 0, reason: "Replacement HMR worker failed to boot." });
    }
    if (!initRes.snapshot.valid && oldActive) {
      await nextInst.worker.terminate().catch(() => 0);
      return initRes.snapshot;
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
    readonly onionSkin?: PreviewOnionSkinConfig;
  }): Promise<PreviewFrame> {
    if (!this.active) {
      throw createError(ErrorCode.CC7103, { details: "HMR worker is not initialized." });
    }
    const res = await this.rpc(this.active, { kind: "render", ...params });
    if (res.kind !== "render") {
      throw createError(ErrorCode.CC7103, { details: res.kind === "ack" && res.error ? res.error : "Render cancelled or worker recycled." });
    }
    if (!res.ok || !res.frame) {
      const err = new Error(res.error?.message ?? "Preview render failed") as Error & { code?: string; overlay?: unknown };
      if (res.error?.code) err.code = res.error.code;
      if (res.error?.overlay) err.overlay = res.error.overlay;
      throw err;
    }
    const buf = res.arrayBuffer ? Buffer.from(res.arrayBuffer) : res.frame.buffer;
    return { ...res.frame, buffer: buf };
  }

  async getCompositionMeta(nodeId: string): Promise<Composition | null> {
    if (!this.active || this.disposed) {
      throw createError(ErrorCode.CC7103, { details: "HMR worker is not running for compositionMeta." });
    }
    const res = await this.rpc(this.active, { kind: "compositionMeta", nodeId });
    if (res.kind !== "compositionMeta") {
      throw createError(ErrorCode.CC7103, { details: res.kind === "ack" && res.error ? res.error : "Failed to fetch composition metadata from worker." });
    }
    return res.composition;
  }

  async getNodeMeta(nodeId: string, frame?: number): Promise<Record<string, unknown>> {
    if (!this.active || this.disposed) {
      throw createError(ErrorCode.CC7103, { details: "HMR worker is not running for nodeMeta." });
    }
    const res = await this.rpc(this.active, { kind: "nodeMeta", nodeId, ...(frame !== undefined ? { frame } : {}) });
    if (res.kind !== "nodeMeta") {
      throw createError(ErrorCode.CC7103, { details: res.kind === "ack" && res.error ? res.error : "Failed to fetch node metadata from worker." });
    }
    if (!res.ok || !res.meta) {
      throw createError(ErrorCode.CC7103, { details: res.error ?? "Worker failed to evaluate node metadata." });
    }
    return res.meta;
  }

  async requestAsset(params: {
    readonly nodeId: string;
    readonly asset: "audio" | "svg" | "pdf" | "pdf-page" | "glb" | "waveform" | "scene-state";
    readonly frame?: number;
    readonly startSec?: number;
    readonly durSec?: number;
    readonly pageIndex?: number;
    readonly buckets?: number;
  }): Promise<WorkerAssetResult> {
    if (!this.active || this.disposed) {
      throw createError(ErrorCode.CC7103, { details: `HMR worker is not running for asset '${params.asset}'.` });
    }
    const res = await this.rpc(this.active, { kind: "asset", ...params, frame: params.frame ?? 0 });
    if (res.kind !== "asset") {
      throw createError(ErrorCode.CC7103, { details: res.kind === "ack" && res.error ? res.error : `Worker dropped asset '${params.asset}'.` });
    }
    if (!res.ok) {
      throw createError(ErrorCode.CC7103, { details: res.error ?? `Worker failed to generate asset '${params.asset}'.` });
    }
    return {
      ...(res.contentType ? { contentType: res.contentType } : {}),
      ...(res.data ? { buffer: Buffer.from(res.data) } : {}),
      ...(res.text !== undefined ? { text: res.text } : {}),
      ...(res.json !== undefined ? { json: res.json } : {}),
      ...(res.headers ? { headers: res.headers } : {}),
    };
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
