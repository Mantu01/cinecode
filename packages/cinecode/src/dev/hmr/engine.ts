import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { consumePendingImportWaiters, disposeUserModuleCache, getCachedVirtualMediaDts, isInsideDir } from "../../loader/index.js";
import { normalizeHmrTarget } from "../../loader/hmr-state.js";
import { PluginHotReloader } from "../../plugin/hot-reload.js";
import { getPluginRegistry } from "../../plugin/registry.js";
import { clearCanvasModuleCache } from "../../renderer/clip-canvas.js";
import { clearRendererCaches } from "../../renderer/engine.js";
import { ModuleGraph } from "../module-graph.js";
import { PROTOCOL_VERSION } from "../protocol.js";
import type { PreviewServerContext } from "../server-types.js";
import type { DevNode, HmrRecycleInfo, PreviewFrame } from "../types.js";
import { DEFAULT_DEV_MEMORY_BUDGET_MB } from "../memory-cache-backend.js";
import { classifyChanges } from "./graph.js";
import {
  runFallbackConfigChanges,
  runFallbackMediaChanges,
  runFallbackPluginChanges,
  runFallbackSourceChanges,
  type FallbackHmrState,
} from "./in-process-fallback.js";
import { diagnosticsToErrorOverlay, type ErrorOverlayPayload } from "./overlay.js";
import { clearAllPreviewCaches, emitHmrOverlay, refreshAllSessions, refreshNodesAndBroadcast, type HmrSnapshot } from "./session-sync.js";
import { TypecheckHost } from "./typecheck-host.js";
import { HmrWorkerHost } from "./worker-host.js";
import type { WorkerSnapshotPayload } from "./worker-types.js";

export type { ErrorOverlayPayload } from "./overlay.js";
export { classifyChanges, invalidateTransitiveGraph, type ClassifiedChanges } from "./graph.js";
export type { HmrSnapshot } from "./session-sync.js";

const DEFAULT_MAX_HMR_REVISIONS = 200;

export class HmrEngine {
  private lastGoodSnapshot: HmrSnapshot;
  private activeOverlay: ErrorOverlayPayload | null = null;
  private swapCount = 0;
  private totalRecycles = 0;
  private queue: Promise<void> = Promise.resolve();
  private reloader: PluginHotReloader;
  private activeContext: PreviewServerContext | null = null;
  private workerHost: HmrWorkerHost | null = null;
  private readonly typecheckHost = new TypecheckHost();
  private readonly lastFileHashes = new Map<string, string>();
  private graphRevision = 1;
  private disposed = false;

  constructor(initial: HmrSnapshot) {
    this.lastGoodSnapshot = initial;
    this.reloader = this.createReloader(initial.rootDir);
  }

  hasWorker(): boolean {
    return this.workerHost !== null;
  }

  getGraphRevision(): number {
    return this.graphRevision;
  }

  setActiveOverlay(overlay: ErrorOverlayPayload | null): void {
    this.activeOverlay = overlay;
  }

  async initWorker(context: PreviewServerContext): Promise<WorkerSnapshotPayload> {
    this.activeContext = context;
    if (!this.workerHost) this.workerHost = new HmrWorkerHost();
    const budgetMb = context.options.memoryBudgetMb ?? context.options.config.dev?.memoryBudgetMb ?? DEFAULT_DEV_MEMORY_BUDGET_MB;
    const snap = await this.workerHost.init({
      rootDir: context.options.rootDir,
      configPath: context.options.configPath,
      readOnly: context.readOnly,
      memoryBudgetMb: budgetMb,
      effectsMode: context.effectsMode,
      prewarmStandby: context.options.hmr === true,
    });
    this.syncHostFromWorker(context, snap);
    return snap;
  }

  async renderViaWorker(params: Parameters<HmrWorkerHost["renderPreview"]>[0]): Promise<PreviewFrame> {
    if (!this.workerHost) throw new Error("HMR worker is not initialized.");
    return this.workerHost.renderPreview(params);
  }

  abortRender(requestSeq: number): void {
    this.workerHost?.abortRender(requestSeq);
  }

  private syncHostFromWorker(context: PreviewServerContext, snap: WorkerSnapshotPayload): void {
    this.graphRevision = Math.max(this.graphRevision, snap.graphRevision);
    if (!snap.valid && snap.overlay) {
      this.activeOverlay = snap.overlay;
      return;
    }
    context.setOptions({ ...context.options, rootDir: snap.rootDir, config: snap.config, configPath: snap.configPath, project: snap.project });
    context.setProjectSnapshot(snap.project);
    context.graph = new ModuleGraph(snap.project, snap.rootDir, new Map(snap.compositionsMeta));
    this.lastGoodSnapshot = {
      rootDir: snap.rootDir,
      config: snap.config,
      configPath: snap.configPath,
      project: snap.project,
      overrideComposition: context.overrideComposition,
      airDocument: snap.airDocument ?? context.airDocument,
    };
  }

  private createReloader(rootDir: string): PluginHotReloader {
    return new PluginHotReloader({
      rootDir,
      broadcastHmr: (event) => this.activeContext?.broadcast({ version: PROTOCOL_VERSION, ...event }),
      onReload: () => { if (this.activeContext) refreshAllSessions(this.activeContext); },
      onError: (pluginId, error) => {
        if (this.activeContext) this.activeOverlay = emitHmrOverlay(this.activeContext, error, pluginId);
      },
    });
  }

  getSnapshot(): HmrSnapshot { return this.lastGoodSnapshot; }
  getActiveOverlay(): ErrorOverlayPayload | null { return this.activeOverlay; }
  getSwapCount(): number { return this.swapCount; }
  getRecycleCount(): number { return this.totalRecycles; }

  watchConfiguredPlugins(context: PreviewServerContext): void {
    this.activeContext = context;
    this.reloader.closeAll();
    this.reloader = this.createReloader(context.options.rootDir);
    if (!context.options.hmr) return;
    const sourceDir = resolve(context.options.rootDir, context.options.config.sourceDir ?? "./src");
    for (const entry of getPluginRegistry().getAll()) {
      if (entry.source && existsSync(entry.source) && !isInsideDir(sourceDir, entry.source)) {
        this.reloader.watchPlugin(entry.plugin.manifest.name, entry.source);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    this.reloader.closeAll();
    this.activeContext = null;
    void this.typecheckHost.dispose();
    void this.workerHost?.dispose();
    this.workerHost = null;
  }

  async disposeAsync(): Promise<void> {
    this.disposed = true;
    this.reloader.closeAll();
    await this.queue.catch(() => undefined);
    this.activeContext = null;
    await Promise.all([
      this.typecheckHost.dispose(),
      this.workerHost?.dispose() ?? Promise.resolve(),
    ]);
    this.workerHost = null;
  }

  private fileContentSig(file: string): string {
    try {
      const buf = readFileSync(file);
      return createHash("sha1").update(buf).digest("hex");
    } catch {
      return "missing";
    }
  }

  async handleChanges(context: PreviewServerContext, files: readonly string[], fromWatcher = false): Promise<void> {
    if (this.disposed) return;
    const targetFiles = fromWatcher
      ? files.filter((f) => {
          const key = normalizeHmrTarget(f);
          const next = this.fileContentSig(f);
          if (this.lastFileHashes.get(key) === next) return false;
          this.lastFileHashes.set(key, next);
          return true;
        })
      : files.map((f) => {
          this.lastFileHashes.set(normalizeHmrTarget(f), this.fileContentSig(f));
          return f;
        });
    if (targetFiles.length === 0) return;

    this.activeContext = context;
    const run = this.queue.then(() => {
      if (this.disposed) return;
      return this.processChanges(context, targetFiles);
    });
    this.queue = run.catch(() => undefined);
    await run;
  }

  private pluginSourceMap(): Map<string, string> {
    const map = new Map<string, string>();
    for (const entry of getPluginRegistry().getAll()) {
      if (entry.source && existsSync(entry.source)) {
        map.set(normalizeHmrTarget(entry.source), entry.plugin.manifest.name);
      }
    }
    return map;
  }

  private async processChanges(context: PreviewServerContext, rawFiles: readonly string[]): Promise<void> {
    if (rawFiles.length === 0) return;
    const expanded = new Set<string>(rawFiles);
    for (const f of rawFiles) {
      for (const imp of consumePendingImportWaiters(f)) expanded.add(imp);
    }
    const files = [...expanded];
    const pluginMap = this.pluginSourceMap();
    const classified = classifyChanges(files, context.options.config, context.options.rootDir, pluginMap);

    if (classified.sourceFiles.length > 0 && context.options.hmr) {
      this.typecheckHost.scheduleCheck(
        context.options.rootDir,
        classified.sourceFiles,
        getCachedVirtualMediaDts() ?? undefined,
        ({ diagnostics }) => {
          if (!this.activeContext || this.activeOverlay?.source && this.activeOverlay.source !== "typecheck") return;
          if (diagnostics.length > 0) {
            const tsOverlay = diagnosticsToErrorOverlay(diagnostics);
            if (tsOverlay) {
              this.activeOverlay = tsOverlay;
              this.activeContext.broadcast(tsOverlay);
            }
          } else if (this.activeOverlay?.source === "typecheck") {
            this.clearOverlayIfActive(this.activeContext);
          }
        },
      );
    }

    if (this.workerHost) {
      await this.processWorkerChanges(context, files, classified);
      return;
    }

    const fallbackState: FallbackHmrState = {
      lastGoodSnapshot: this.lastGoodSnapshot,
      activeOverlay: this.activeOverlay,
      reloader: this.reloader,
      watchConfiguredPlugins: (c) => this.watchConfiguredPlugins(c),
      clearOverlayIfActive: (c) => {
        this.clearOverlayIfActive(c);
        fallbackState.activeOverlay = this.activeOverlay;
      },
      recordSwap: (c) => this.recordSwap(c),
    };
    const syncBack = (): void => {
      this.lastGoodSnapshot = fallbackState.lastGoodSnapshot;
      this.activeOverlay = fallbackState.activeOverlay;
    };

    if (classified.configFiles.length > 0) {
      await runFallbackConfigChanges(context, classified.configFiles, fallbackState);
      syncBack();
    }
    if (classified.pluginFiles.length > 0) {
      await runFallbackPluginChanges(context, classified.pluginFiles, pluginMap, fallbackState);
      syncBack();
    }
    if (classified.mediaFiles.length > 0) {
      await runFallbackMediaChanges(context, classified.mediaFiles, pluginMap, fallbackState);
      syncBack();
    }
    if (classified.sourceFiles.length > 0) {
      await runFallbackSourceChanges(context, classified.sourceFiles, pluginMap, fallbackState);
      syncBack();
    }
  }

  private async processWorkerChanges(
    context: PreviewServerContext,
    files: readonly string[],
    classified: { readonly configFiles: readonly string[]; readonly pluginFiles: readonly string[]; readonly mediaFiles: readonly string[]; readonly sourceFiles: readonly string[] },
  ): Promise<void> {
    const wh = this.workerHost!;
    let snap: WorkerSnapshotPayload;
    try {
      if (classified.configFiles.length > 0) {
        snap = await wh.recycle({ configPath: classified.configFiles[0] ?? context.options.configPath });
        if (snap.valid && (classified.pluginFiles.length > 0 || classified.mediaFiles.length > 0 || classified.sourceFiles.length > 0)) {
          snap = await wh.applyChanges({
            files,
            pluginFiles: classified.pluginFiles,
            mediaFiles: classified.mediaFiles,
            sourceFiles: classified.sourceFiles,
          });
        }
      } else {
        snap = await wh.applyChanges({
          files,
          pluginFiles: classified.pluginFiles,
          mediaFiles: classified.mediaFiles,
          sourceFiles: classified.sourceFiles,
        });
      }
    } catch (err) {
      if (this.disposed) return;
      throw err;
    }
    if (this.disposed) return;

    this.syncHostFromWorker(context, snap);
    if (!snap.valid && snap.overlay) {
      this.activeOverlay = snap.overlay;
      context.broadcast(snap.overlay);
      context.broadcast({ type: "error", version: PROTOCOL_VERSION, code: snap.overlay.code, message: snap.overlay.message, fixHint: snap.overlay.fixHint, location: snap.overlay.location });
      return;
    }

    for (const pluginId of snap.reloadedPlugins) {
      context.broadcast({ type: "plugin:reloaded", version: PROTOCOL_VERSION, pluginId });
    }
    this.clearOverlayIfActive(context);
    context.startWatcher();
    const affectedNodes = snap.affectedNodeIds
      .map((id) => context.graph.get(id))
      .filter((n): n is DevNode => n !== undefined);
    refreshNodesAndBroadcast(context, affectedNodes.length > 0 ? affectedNodes : context.graph.nodes);
    await this.recordSwap(context, snap.rssBytes);
  }

  private clearOverlayIfActive(context: PreviewServerContext): void {
    if (!this.activeOverlay) return;
    this.activeOverlay = null;
    context.broadcast({ type: "error:cleared", version: PROTOCOL_VERSION, at: Date.now() });
  }

  private async recordSwap(context: PreviewServerContext, measuredRssBytes?: number): Promise<void> {
    this.swapCount += 1;
    this.graphRevision += 1;
    const limit = Math.max(1, context.options.maxHmrRevisions ?? context.options.config.dev?.maxHmrRevisions ?? DEFAULT_MAX_HMR_REVISIONS);
    const budgetMb = context.options.memoryBudgetMb ?? context.options.config.dev?.memoryBudgetMb ?? DEFAULT_DEV_MEMORY_BUDGET_MB;
    const rssBytes = measuredRssBytes ?? process.memoryUsage().rss;
    const overBudget = rssBytes > budgetMb * 1024 * 1024 && this.workerHost !== null;
    if (this.swapCount < limit && !overBudget) return;

    const info: HmrRecycleInfo = { swapCount: this.swapCount, maxHmrRevisions: limit, recycledAt: Date.now(), rssBytes };
    this.swapCount = 0;
    this.totalRecycles += 1;
    if (this.workerHost) {
      const snap = await this.workerHost.recycle();
      this.syncHostFromWorker(context, snap);
    }
    disposeUserModuleCache();
    clearCanvasModuleCache();
    clearRendererCaches();
    clearAllPreviewCaches(context);
    context.options.onHmrRecycle?.(info);
    context.broadcast({ type: "hmr:recycled", version: PROTOCOL_VERSION, ...info });
  }
}
