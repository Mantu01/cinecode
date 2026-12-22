import { basename, join, resolve } from "node:path";
import { createProjectResolver, type ProjectResolution } from "../../project/resolver.js";
import { getDefaultConfig } from "../../config/schema.js";
import type { CinecodeConfig, Composition } from "../../core/types/index.js";
import type { AirDocument } from "../../ir/schema.js";
import {
  buildVirtualMediaDts,
  clearTrackedModuleState,
  consumePendingImportWaiters,
  disposeUserModuleCache,
  ensureUnifiedModuleHook,
  invalidateModuleTransitive,
  invalidateUserModules,
  updateLoaderMediaDir,
  VIRTUAL_MEDIA_URL,
} from "../../loader/index.js";
import type { ManifestProject } from "../../manifest/index.js";
import { createMediaCache, type MediaCache } from "../../media/cache.js";
import { loadPluginFromFile } from "../../plugin/loader.js";
import { getPluginRegistry, teardownPluginRegistry } from "../../plugin/registry.js";
import { clearCanvasModuleCache } from "../../renderer/clip-canvas.js";
import { setMediaCacheForRenderer } from "../../renderer/engine.js";
import type { PreviewEngine } from "../../renderer/preview-engine.js";
import { evictRenderedMediaForFile } from "../../renderer/video-cache.js";
import { createMemoryCacheBackend, type MemoryCacheBackend } from "../memory-cache.js";
import { buildStudioCapabilitiesFromCounts } from "../capabilities.js";
import { ModuleGraph } from "../module-graph.js";
import { toErrorOverlay } from "./overlay.js";
import { handleWorkerAsset, handleWorkerCompositionMeta, handleWorkerNodeMeta, handleWorkerRender } from "./worker-render.js";
export { handleWorkerAsset, handleWorkerCompositionMeta, handleWorkerNodeMeta, handleWorkerRender };
import {
  sanitizeCompositionForTransfer,
  sanitizeProjectForTransfer,
  type WorkerRpcRequest,
  type WorkerRpcResponse,
  type WorkerSnapshotPayload,
} from "./worker-types.js";

export interface WorkerState {
  rootDir: string;
  configPath: string;
  readOnly: boolean;
  memoryBudgetMb: number;
  config: CinecodeConfig | null;
  project: ManifestProject | null;
  entryFile?: string;
  graph: ModuleGraph | null;
  compositions: Map<string, Composition>;
  pooledEngines: Map<string, { revision: number; seed?: number; engine: PreviewEngine }>;
  memoryCache: MemoryCacheBackend | null;
  diskCache: MediaCache | null;
  airDocument?: AirDocument;
  graphRevision: number;
  virtualMediaDts?: string;
  activeAborts: Map<number, AbortController>;
  dynamicPluginFiles: Set<string>;
  componentRegistry?: import("../../core/define/component-registry.js").ComponentRegistry;
  motionRegistry?: import("../../core/define/motion-presets.js").MotionRegistry;
}

export function createInitialWorkerState(): WorkerState {
  return {
    rootDir: process.cwd(),
    configPath: "",
    readOnly: true,
    memoryBudgetMb: 512,
    config: null,
    project: null,
    graph: null,
    compositions: new Map(),
    pooledEngines: new Map(),
    memoryCache: null,
    diskCache: null,
    graphRevision: 1,
    activeAborts: new Map(),
    dynamicPluginFiles: new Set(),
  };
}

function clearEngines(state: WorkerState, onlyNodeIds?: ReadonlySet<string>): void {
  for (const [key, entry] of state.pooledEngines.entries()) {
    const nodeId = key.split(":", 1)[0] ?? "";
    if (!onlyNodeIds || onlyNodeIds.has(nodeId)) {
      entry.engine.dispose();
      state.pooledEngines.delete(key);
    }
  }
}

async function setupCache(state: WorkerState, config: CinecodeConfig, rootDir: string, readOnly: boolean, budgetMb: number): Promise<void> {
  if (readOnly) {
    state.memoryCache ??= createMemoryCacheBackend(budgetMb);
    await state.memoryCache.initialize();
    setMediaCacheForRenderer(state.memoryCache as unknown as MediaCache);
    return;
  }
  const cacheDir = resolve(rootDir, config.cacheDir ?? ".cinecode/cache");
  state.diskCache = createMediaCache(join(cacheDir, "media"));
  await state.diskCache.initialize();
  setMediaCacheForRenderer(state.diskCache);
}

function buildSnapshotResponse(
  state: WorkerState,
  valid: boolean,
  affectedNodeIds: readonly string[],
  reloadedPlugins: readonly string[],
  overlay?: ReturnType<typeof toErrorOverlay>,
): WorkerSnapshotPayload {
  const metas: Array<readonly [string, Composition]> = [];
  for (const [id, comp] of state.compositions.entries()) {
    metas.push([id, sanitizeCompositionForTransfer(comp)]);
  }
  const cfg = state.config ?? getDefaultConfig();
  const project = state.project ?? { rootDir: state.rootDir, entryPath: resolve(state.rootDir, "main.ts"), config: cfg, manifest: { timelines: [] }, hasManifest: false };
  const graph = state.graph ?? new ModuleGraph(project, state.rootDir);
  return {
    ok: true,
    valid,
    rootDir: state.rootDir,
    configPath: state.configPath,
    config: cfg,
    project: sanitizeProjectForTransfer(project),
    nodes: graph.nodes,
    capabilities: graph.capabilities,
    compositionsMeta: metas,
    airDocument: state.airDocument,
    virtualMediaDts: state.virtualMediaDts,
    affectedNodeIds,
    reloadedPlugins,
    graphRevision: state.graphRevision,
    rssBytes: process.memoryUsage().rss,
    ...(overlay ? { overlay } : {}),
  };
}

async function resolveProjectIntoState(
  state: WorkerState,
  rootDir: string,
  configPath: string,
  readOnly: boolean,
  entryFile?: string,
  skipDynamicPlugins?: ReadonlySet<string>,
): Promise<ProjectResolution> {
  const resolution = await createProjectResolver({
    root: rootDir,
    config: configPath || undefined,
    ...(entryFile ? { file: entryFile } : {}),
    fresh: true,
    readOnly,
  }).resolve();
  const reg = getPluginRegistry();
  for (const dynFile of state.dynamicPluginFiles) {
    if (skipDynamicPlugins?.has(dynFile)) continue;
    if (reg.getAll().some((e) => e.source && resolve(e.source) === dynFile)) continue;
    try {
      await loadPluginFromFile(dynFile, { rootDir: resolution.root, registry: reg });
      await reg.init();
    } catch {
      // Note: handled: explicit plugin reload step surfaces errors cleanly
    }
  }
  const comps = await resolution.all();
  const nextComps = new Map<string, Composition>();
  const project = resolution.manifest ?? {
    rootDir: resolution.root,
    entryPath: resolution.manifestPath,
    config: resolution.config,
    manifest: { timelines: comps[0] ? [{ id: comps[0].name, name: comps[0].name, file: resolution.manifestPath }] : [] },
    hasManifest: false,
  };
  for (const c of comps) nextComps.set(c.name, c);
  for (const tl of project.manifest.timelines ?? []) {
    const match = comps.find((c) => c.name === tl.name || c.name === tl.id);
    if (match) nextComps.set(tl.id, match);
  }
  for (const sc of project.manifest.scenes ?? []) {
    const match = comps.find((c) => c.name === sc.name || c.name === sc.id);
    if (match) nextComps.set(sc.id, match);
  }
  state.rootDir = resolution.root;
  state.configPath = resolution.configPath;
  state.config = resolution.config;
  state.project = project;
  state.compositions = nextComps;
  state.componentRegistry = resolution.componentRegistry;
  state.motionRegistry = resolution.motionRegistry;
  state.graph = new ModuleGraph(project, resolution.root, nextComps);
  const mediaDir = resolve(resolution.root, resolution.config.mediaDir ?? "./media");
  updateLoaderMediaDir(mediaDir, resolution.root);
  state.virtualMediaDts = buildVirtualMediaDts(mediaDir);
  await setupCache(state, resolution.config, resolution.root, readOnly, state.memoryBudgetMb);
  return resolution;
}

export async function handleWorkerInit(
  state: WorkerState,
  req: Extract<WorkerRpcRequest, { kind: "init" }>,
): Promise<WorkerRpcResponse> {
  state.rootDir = resolve(req.rootDir);
  state.configPath = req.configPath;
  state.readOnly = req.readOnly;
  state.memoryBudgetMb = req.memoryBudgetMb;
  ensureUnifiedModuleHook({
    rootDir: state.rootDir,
    ...(req.mediaDir ? { mediaDir: req.mediaDir } : {}),
    readOnly: state.readOnly,
  });
  if (req.prewarm) {
    state.memoryCache = state.readOnly ? createMemoryCacheBackend(state.memoryBudgetMb) : null;
    return { id: req.id, kind: "init", snapshot: { ok: true, valid: false, rootDir: state.rootDir, configPath: state.configPath, config: null as never, project: null as never, nodes: [], capabilities: buildStudioCapabilitiesFromCounts({}, { outputFormats: ["mp4"] }), compositionsMeta: [], affectedNodeIds: [], reloadedPlugins: [], graphRevision: 0, rssBytes: process.memoryUsage().rss } };
  }
  try {
    state.entryFile = req.entryFile;
    await resolveProjectIntoState(state, state.rootDir, state.configPath, state.readOnly, req.entryFile);
    return { id: req.id, kind: "init", snapshot: buildSnapshotResponse(state, true, [], []) };
  } catch (err) {
    const overlay = toErrorOverlay(err, req.configPath || resolve(state.rootDir, "main.ts"), "startup", true);
    return { id: req.id, kind: "init", snapshot: buildSnapshotResponse(state, false, [], [], overlay) };
  }
}

export async function handleWorkerChanges(
  state: WorkerState,
  req: Extract<WorkerRpcRequest, { kind: "changes" }>,
): Promise<WorkerRpcResponse> {
  const waitingImporters = req.files.flatMap((f) => consumePendingImportWaiters(f));
  const mergedFiles = [...new Set([...req.files, ...waitingImporters])];
  const reloadedPlugins: string[] = [];
  const mediaFiles = req.mediaFiles ?? [];
  const pluginFiles = req.pluginFiles ?? [];
  const sourceFiles = [...new Set([...(req.sourceFiles ?? []), ...waitingImporters])];

  try {
    for (const file of pluginFiles) state.dynamicPluginFiles.add(resolve(file));
    if (mediaFiles.length > 0) {
      const mediaDir = resolve(state.rootDir, state.config?.mediaDir ?? "./media");
      state.virtualMediaDts = buildVirtualMediaDts(mediaDir);
      invalidateModuleTransitive([VIRTUAL_MEDIA_URL]);
      for (const mf of mediaFiles) {
        await evictRenderedMediaForFile(mf);
        await state.memoryCache?.evictSource(mf);
      }
    }
    clearCanvasModuleCache();
    if (sourceFiles.length > 0 || pluginFiles.length > 0) {
      invalidateModuleTransitive([...sourceFiles, ...pluginFiles]);
    }
    if (mergedFiles.length > 0) {
      const prevGraph = state.graph;
      const affectedBefore = new Set<string>();
      if (prevGraph) {
        for (const f of mergedFiles) for (const n of prevGraph.affected(f)) affectedBefore.add(n.id);
      }
      const resolvedPlugins = new Set(pluginFiles.map((f) => resolve(f)));
      await resolveProjectIntoState(state, state.rootDir, state.configPath, state.readOnly, state.entryFile, resolvedPlugins);
      if (pluginFiles.length > 0) {
        const reg = getPluginRegistry();
        for (const file of pluginFiles) {
          const resolved = resolve(file);
          invalidateUserModules([resolved]);
          const freshPlugin = await loadPluginFromFile(resolved, { rootDir: state.rootDir });
          const existing = reg.get(freshPlugin.manifest.name);
          if (existing) await existing.plugin.teardown?.({ options: existing.options, log: () => {} });
          reg.register(freshPlugin, existing?.options ?? {}, resolved);
          await reg.init();
          reloadedPlugins.push(freshPlugin.manifest.name);
        }
      }
      state.graphRevision += 1;
      const affected = new Set<string>(affectedBefore);
      if (state.graph) {
        for (const f of mergedFiles) for (const n of state.graph.affected(f)) affected.add(n.id);
        for (const mf of mediaFiles) {
          for (const id of state.graph.nodesUsingMedia(mf)) affected.add(id);
          const base = basename(mf);
          for (const n of state.graph.nodes) if (n.file.endsWith(base)) affected.add(n.id);
        }
      }
      clearEngines(state, affected.size > 0 && reloadedPlugins.length === 0 ? affected : undefined);
      return { id: req.id, kind: "changes", snapshot: buildSnapshotResponse(state, true, [...affected], reloadedPlugins) };
    }
    return { id: req.id, kind: "changes", snapshot: buildSnapshotResponse(state, true, [], reloadedPlugins) };
  } catch (err) {
    const overlay = toErrorOverlay(err, pluginFiles[0] ?? sourceFiles[0] ?? req.files[0] ?? state.configPath, pluginFiles.length > 0 ? "plugin" : "hmr", true);
    return { id: req.id, kind: "changes", snapshot: buildSnapshotResponse(state, false, [], reloadedPlugins, overlay) };
  }
}

export async function disposeWorkerState(state: WorkerState): Promise<void> {
  for (const ac of state.activeAborts.values()) ac.abort();
  state.activeAborts.clear();
  clearEngines(state);
  state.memoryCache?.dispose();
  await teardownPluginRegistry();
  clearTrackedModuleState();
  disposeUserModuleCache();
}
