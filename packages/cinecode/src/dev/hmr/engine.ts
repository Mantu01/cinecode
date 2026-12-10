import { existsSync } from "node:fs";
import { disposeUserModuleCache, invalidateUserModules } from "../../loader/index.js";
import { normalizeHmrTarget } from "../../loader/hmr-state.js";
import { loadPluginFromFile } from "../../plugin/loader.js";
import { PluginHotReloader } from "../../plugin/hot-reload.js";
import { getPluginRegistry } from "../../plugin/registry.js";
import { clearCanvasModuleCache } from "../../renderer/clip-canvas.js";
import { clearRendererCaches } from "../../renderer/engine.js";
import { ModuleGraph } from "../module-graph.js";
import { PROTOCOL_VERSION } from "../protocol.js";
import type { PreviewServerContext } from "../server-types.js";
import type { DevNode, HmrRecycleInfo } from "../types.js";
import { classifyChanges, invalidateTransitiveGraph } from "./graph.js";
import type { ErrorOverlayPayload } from "./overlay.js";
import {
  applyConfigReload,
  applyMediaReload,
  buildCompositionMap,
  clearAllPreviewCaches,
  emitHmrOverlay,
  fallbackManifestFromCompositions,
  refreshAllSessions,
  refreshNodesAndBroadcast,
  resolveFreshProject,
  type HmrSnapshot,
} from "./session-sync.js";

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

  constructor(initial: HmrSnapshot) {
    this.lastGoodSnapshot = initial;
    this.reloader = this.createReloader(initial.rootDir);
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
    if ((context.options.mode ?? "dev") !== "dev" || !context.options.hmr) return;
    for (const entry of getPluginRegistry().getAll()) {
      if (entry.source && existsSync(entry.source)) {
        this.reloader.watchPlugin(entry.plugin.manifest.name, entry.source);
      }
    }
  }

  dispose(): void {
    this.reloader.closeAll();
    this.activeContext = null;
  }

  async handleChanges(context: PreviewServerContext, files: readonly string[]): Promise<void> {
    this.activeContext = context;
    const run = this.queue.then(() => this.processChanges(context, files));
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

  private async processChanges(context: PreviewServerContext, files: readonly string[]): Promise<void> {
    if (files.length === 0) return;
    const pluginMap = this.pluginSourceMap();
    const classified = classifyChanges(files, context.options.config, context.options.rootDir, pluginMap);

    if (classified.configFiles.length > 0) {
      await this.handleConfigChanges(context, classified.configFiles);
      return;
    }
    if (classified.pluginFiles.length > 0) await this.handlePluginChanges(context, classified.pluginFiles, pluginMap);
    if (classified.mediaFiles.length > 0) await this.handleMediaChanges(context, classified.mediaFiles, pluginMap);
    if (classified.sourceFiles.length > 0) await this.handleSourceChanges(context, classified.sourceFiles, pluginMap);
  }

  private async handleConfigChanges(context: PreviewServerContext, configFiles: readonly string[]): Promise<void> {
    try {
      this.lastGoodSnapshot = await applyConfigReload(context, configFiles);
      this.watchConfiguredPlugins(context);
      context.startWatcher();
      this.clearOverlayIfActive(context);
      this.recordSwap(context);
    } catch (err) {
      this.activeOverlay = emitHmrOverlay(context, err, configFiles[0] ?? context.options.configPath);
    }
    await context.validate();
  }

  private async handlePluginChanges(
    context: PreviewServerContext,
    pluginFiles: readonly string[],
    pluginMap: ReadonlyMap<string, string>,
  ): Promise<void> {
    const result = invalidateTransitiveGraph(pluginFiles, context.graph, context.options.rootDir);
    const reloadedIds = new Set<string>();
    for (const file of result.invalidatedFiles) {
      const id = pluginMap.get(file);
      if (id && !reloadedIds.has(id)) {
        reloadedIds.add(id);
        if (!(await this.reloader.reloadPlugin(id, file))) return;
      }
    }
    for (const file of pluginFiles) {
      if (pluginMap.has(file) || !existsSync(file)) continue;
      try {
        const registry = getPluginRegistry();
        const plugin = await loadPluginFromFile(file, { rootDir: context.options.rootDir, registry });
        await registry.init();
        this.reloader.watchPlugin(plugin.manifest.name, file);
        context.broadcast({ type: "plugin:reloaded", version: PROTOCOL_VERSION, pluginId: plugin.manifest.name });
        refreshAllSessions(context);
      } catch (err) {
        this.activeOverlay = emitHmrOverlay(context, err, file);
        return;
      }
    }
    this.clearOverlayIfActive(context);
    this.recordSwap(context);
  }

  private async handleMediaChanges(
    context: PreviewServerContext,
    mediaFiles: readonly string[],
    pluginMap: ReadonlyMap<string, string>,
  ): Promise<void> {
    try {
      const { sourceImporters } = await applyMediaReload(context, mediaFiles);
      if (sourceImporters.length > 0) {
        await this.handleSourceChanges(context, sourceImporters, pluginMap);
        return;
      }
      this.clearOverlayIfActive(context);
      this.recordSwap(context);
    } catch (err) {
      this.activeOverlay = emitHmrOverlay(context, err, mediaFiles[0]);
    }
  }

  private async handleSourceChanges(
    context: PreviewServerContext,
    sourceFiles: readonly string[],
    pluginMap: ReadonlyMap<string, string>,
  ): Promise<void> {
    const affectedNodes = new Set<DevNode>();
    for (const file of sourceFiles) for (const node of context.graph.affected(file)) affectedNodes.add(node);
    const { invalidatedFiles } = invalidateTransitiveGraph(sourceFiles, context.graph, context.options.rootDir);

    for (const invFile of invalidatedFiles) {
      const pluginId = pluginMap.get(invFile);
      if (pluginId && !(await this.reloader.reloadPlugin(pluginId, invFile))) return;
    }
    invalidateUserModules(invalidatedFiles);
    clearCanvasModuleCache();
    context.validationCache.clear();

    try {
      const resolution = await resolveFreshProject(context);
      const compositions = await resolution.all();
      const validations = await resolution.validateCompositions();
      for (const v of validations) {
        if (!v.valid && v.errors.length > 0) {
          const first = v.errors[0]!;
          this.activeOverlay = emitHmrOverlay(context, { code: first.code, message: first.message, location: { file: first.position?.file ?? sourceFiles[0], line: first.position?.line, column: first.position?.column }, fixHint: first.hint }, sourceFiles[0]);
          return;
        }
      }
      const project = resolution.manifest ?? fallbackManifestFromCompositions(context, resolution.manifestPath, compositions);
      const overrideComp = resolution.manifest ? undefined : (compositions[0] ?? context.overrideComposition);
      context.setProjectSnapshot(project);
      context.setOverrideComposition?.(overrideComp);
      context.graph = new ModuleGraph(project, resolution.root, buildCompositionMap(project, compositions));
      this.lastGoodSnapshot = { rootDir: resolution.root, config: resolution.config, configPath: resolution.configPath, project, overrideComposition: overrideComp, airDocument: context.airDocument };
      this.watchConfiguredPlugins(context);
      context.startWatcher();
      this.clearOverlayIfActive(context);
    } catch (err) {
      this.activeOverlay = emitHmrOverlay(context, err, sourceFiles[0]);
      return;
    }

    refreshNodesAndBroadcast(context, affectedNodes.size > 0 ? [...affectedNodes] : context.graph.nodes);
    this.recordSwap(context);
  }

  private clearOverlayIfActive(context: PreviewServerContext): void {
    if (!this.activeOverlay) return;
    this.activeOverlay = null;
    context.broadcast({ type: "error:cleared", version: PROTOCOL_VERSION, at: Date.now() });
  }

  private recordSwap(context: PreviewServerContext): void {
    this.swapCount += 1;
    const limit = Math.max(1, context.options.maxHmrRevisions ?? context.options.config.dev?.maxHmrRevisions ?? DEFAULT_MAX_HMR_REVISIONS);
    if (this.swapCount < limit) return;

    const info: HmrRecycleInfo = { swapCount: this.swapCount, maxHmrRevisions: limit, recycledAt: Date.now(), rssBytes: process.memoryUsage().rss };
    this.swapCount = 0;
    this.totalRecycles += 1;
    disposeUserModuleCache();
    clearCanvasModuleCache();
    clearRendererCaches();
    clearAllPreviewCaches(context);
    context.options.onHmrRecycle?.(info);
    context.broadcast({ type: "hmr:recycled", version: PROTOCOL_VERSION, ...info });
  }
}
