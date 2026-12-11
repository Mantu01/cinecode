import { existsSync } from "node:fs";
import { buildVirtualMediaDts, invalidateUserModules } from "../../loader/index.js";
import { loadPluginFromFile } from "../../plugin/loader.js";
import { PluginHotReloader } from "../../plugin/hot-reload.js";
import { getPluginRegistry } from "../../plugin/registry.js";
import { clearCanvasModuleCache } from "../../renderer/clip-canvas.js";
import { ModuleGraph } from "../module-graph.js";
import { PROTOCOL_VERSION } from "../protocol.js";
import type { PreviewServerContext } from "../server-types.js";
import type { DevNode } from "../types.js";
import { invalidateTransitiveGraph } from "./graph.js";
import type { ErrorOverlayPayload } from "./overlay.js";
import {
  applyConfigReload,
  applyMediaReload,
  buildCompositionMap,
  emitHmrOverlay,
  fallbackManifestFromCompositions,
  refreshAllSessions,
  refreshNodesAndBroadcast,
  resolveFreshProject,
  type HmrSnapshot,
} from "./session-sync.js";

export interface FallbackHmrState {
  lastGoodSnapshot: HmrSnapshot;
  activeOverlay: ErrorOverlayPayload | null;
  reloader: PluginHotReloader;
  watchConfiguredPlugins: (context: PreviewServerContext) => void;
  clearOverlayIfActive: (context: PreviewServerContext) => void;
  recordSwap: (context: PreviewServerContext) => Promise<void>;
}

export async function runFallbackConfigChanges(
  context: PreviewServerContext,
  configFiles: readonly string[],
  state: FallbackHmrState,
): Promise<void> {
  try {
    state.lastGoodSnapshot = await applyConfigReload(context, configFiles);
    state.watchConfiguredPlugins(context);
    context.startWatcher();
    state.clearOverlayIfActive(context);
    await state.recordSwap(context);
  } catch (err) {
    state.activeOverlay = emitHmrOverlay(context, err, configFiles[0] ?? context.options.configPath);
  }
  await context.validate();
}

export async function runFallbackPluginChanges(
  context: PreviewServerContext,
  pluginFiles: readonly string[],
  pluginMap: ReadonlyMap<string, string>,
  state: FallbackHmrState,
): Promise<void> {
  const result = invalidateTransitiveGraph(pluginFiles, context.graph, context.options.rootDir);
  const reloadedIds = new Set<string>();
  for (const file of result.invalidatedFiles) {
    const id = pluginMap.get(file);
    if (id && !reloadedIds.has(id)) {
      reloadedIds.add(id);
      if (!(await state.reloader.reloadPlugin(id, file))) return;
    }
  }
  for (const file of pluginFiles) {
    if (pluginMap.has(file) || !existsSync(file)) continue;
    try {
      const registry = getPluginRegistry();
      const plugin = await loadPluginFromFile(file, { rootDir: context.options.rootDir, registry });
      await registry.init();
      state.reloader.watchPlugin(plugin.manifest.name, file);
      context.broadcast({ type: "plugin:reloaded", version: PROTOCOL_VERSION, pluginId: plugin.manifest.name });
      refreshAllSessions(context);
    } catch (err) {
      state.activeOverlay = emitHmrOverlay(context, err, file);
      return;
    }
  }
  state.clearOverlayIfActive(context);
  await state.recordSwap(context);
}

export async function runFallbackMediaChanges(
  context: PreviewServerContext,
  mediaFiles: readonly string[],
  pluginMap: ReadonlyMap<string, string>,
  state: FallbackHmrState,
): Promise<void> {
  try {
    const { sourceImporters } = await applyMediaReload(context, mediaFiles);
    if (context.readOnly) {
      buildVirtualMediaDts(context.options.config.mediaDir);
    }
    if (sourceImporters.length > 0) {
      await runFallbackSourceChanges(context, sourceImporters, pluginMap, state);
      return;
    }
    state.clearOverlayIfActive(context);
    await state.recordSwap(context);
  } catch (err) {
    state.activeOverlay = emitHmrOverlay(context, err, mediaFiles[0]);
  }
}

export async function runFallbackSourceChanges(
  context: PreviewServerContext,
  sourceFiles: readonly string[],
  pluginMap: ReadonlyMap<string, string>,
  state: FallbackHmrState,
): Promise<void> {
  const affectedNodes = new Set<DevNode>();
  for (const file of sourceFiles) for (const node of context.graph.affected(file)) affectedNodes.add(node);
  const { invalidatedFiles } = invalidateTransitiveGraph(sourceFiles, context.graph, context.options.rootDir);

  for (const invFile of invalidatedFiles) {
    const pluginId = pluginMap.get(invFile);
    if (pluginId && !(await state.reloader.reloadPlugin(pluginId, invFile))) return;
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
        state.activeOverlay = emitHmrOverlay(context, {
          code: first.code,
          message: first.message,
          location: { file: first.position?.file ?? sourceFiles[0], line: first.position?.line, column: first.position?.column },
          fixHint: first.hint,
        }, sourceFiles[0]);
        return;
      }
    }
    const project = resolution.manifest ?? fallbackManifestFromCompositions(context, resolution.manifestPath, compositions);
    const overrideComp = resolution.manifest ? undefined : (compositions[0] ?? context.overrideComposition);
    context.setProjectSnapshot(project);
    context.setOverrideComposition?.(overrideComp);
    context.graph = new ModuleGraph(project, resolution.root, buildCompositionMap(project, compositions));
    state.lastGoodSnapshot = {
      rootDir: resolution.root,
      config: resolution.config,
      configPath: resolution.configPath,
      project,
      overrideComposition: overrideComp,
      airDocument: context.airDocument,
    };
    state.watchConfiguredPlugins(context);
    context.startWatcher();
    state.clearOverlayIfActive(context);
  } catch (err) {
    state.activeOverlay = emitHmrOverlay(context, err, sourceFiles[0]);
    return;
  }

  refreshNodesAndBroadcast(context, affectedNodes.size > 0 ? [...affectedNodes] : context.graph.nodes);
  await state.recordSwap(context);
}
