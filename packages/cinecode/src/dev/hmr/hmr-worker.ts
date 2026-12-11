import { isMainThread, parentPort } from "node:worker_threads";
import { basename, join, resolve } from "node:path";
import { encodeWavBuffer } from "../../audio/muxer.js";
import { syncMediaTypes } from "../../authoring/media.js";
import { createProjectResolver, type ProjectResolution } from "../../cli/resolve/project-resolver.js";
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
  setHookProjectContext,
  VIRTUAL_MEDIA_URL,
} from "../../loader/index.js";
import type { ManifestProject } from "../../manifest/index.js";
import { createMediaCache, type MediaCache } from "../../media/cache.js";
import { loadPluginFromFile } from "../../plugin/loader.js";
import { getPluginRegistry, teardownPluginRegistry } from "../../plugin/registry.js";
import { clearCanvasModuleCache } from "../../renderer/clip-canvas.js";
import { setMediaCacheForRenderer } from "../../renderer/engine.js";
import { PreviewEngine } from "../../renderer/preview-engine.js";
import { evictRenderedMediaForFile } from "../../renderer/video-cache.js";
import { serializeFrameToSvg } from "../../svg/serializer.js";
import { createMemoryCacheBackend, type MemoryCacheBackend } from "../memory-cache-backend.js";
import { buildStudioCapabilitiesFromCounts } from "../capabilities.js";
import { ModuleGraph } from "../module-graph.js";
import { produceServerPreview, resolveServerComposition } from "../server-render.js";
import { sliceAudioBuffer } from "../studio-assets.js";
import { toErrorOverlay } from "./overlay.js";
import { sanitizeCompositionForTransfer, sanitizeProjectForTransfer, type WorkerRpcRequest, type WorkerRpcResponse, type WorkerSnapshotPayload } from "./worker-types.js";

interface WorkerState {
  rootDir: string;
  configPath: string;
  readOnly: boolean;
  memoryBudgetMb: number;
  config: CinecodeConfig | null;
  project: ManifestProject | null;
  graph: ModuleGraph | null;
  compositions: Map<string, Composition>;
  pooledEngines: Map<string, { revision: number; engine: PreviewEngine }>;
  memoryCache: MemoryCacheBackend | null;
  diskCache: MediaCache | null;
  airDocument?: AirDocument;
  graphRevision: number;
  virtualMediaDts?: string;
  activeAborts: Map<number, AbortController>;
  dynamicPluginFiles: Set<string>;
}

const state: WorkerState = {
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

function clearEngines(onlyNodeIds?: ReadonlySet<string>): void {
  for (const [key, entry] of state.pooledEngines.entries()) {
    const nodeId = key.split(":", 1)[0] ?? "";
    if (!onlyNodeIds || onlyNodeIds.has(nodeId)) {
      entry.engine.dispose();
      state.pooledEngines.delete(key);
    }
  }
}

async function setupCache(config: CinecodeConfig, rootDir: string, readOnly: boolean, budgetMb: number): Promise<void> {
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

function getActiveMediaCache(): MediaCache | null {
  return state.readOnly ? (state.memoryCache as unknown as MediaCache | null) : state.diskCache;
}

function buildSnapshotResponse(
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

async function resolveProjectIntoState(rootDir: string, configPath: string, readOnly: boolean): Promise<ProjectResolution> {
  const resolution = await createProjectResolver({
    root: rootDir,
    config: configPath || undefined,
    fresh: true,
    readOnly,
  }).resolve();
  const reg = getPluginRegistry();
  for (const dynFile of state.dynamicPluginFiles) {
    if (reg.getAll().some((e) => e.source && resolve(e.source) === dynFile)) continue;
    try {
      const p = await loadPluginFromFile(dynFile, { rootDir: resolution.root, registry: reg });
      await reg.init();
      void p;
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
  state.rootDir = resolution.root;
  state.configPath = resolution.configPath;
  state.config = resolution.config;
  state.project = project;
  state.compositions = nextComps;
  state.graph = new ModuleGraph(project, resolution.root, nextComps);
  const mediaDir = resolve(resolution.root, resolution.config.mediaDir ?? "./media");
  if (readOnly) {
    state.virtualMediaDts = buildVirtualMediaDts(mediaDir);
  }
  await setupCache(resolution.config, resolution.root, readOnly, state.memoryBudgetMb);
  return resolution;
}

async function handleInit(req: Extract<WorkerRpcRequest, { kind: "init" }>): Promise<WorkerRpcResponse> {
  state.rootDir = resolve(req.rootDir);
  state.configPath = req.configPath;
  state.readOnly = req.readOnly;
  state.memoryBudgetMb = req.memoryBudgetMb;
  ensureUnifiedModuleHook({ rootDir: state.rootDir, readOnly: state.readOnly });
  if (req.prewarm) {
    state.memoryCache = state.readOnly ? createMemoryCacheBackend(state.memoryBudgetMb) : null;
    return { id: req.id, kind: "init", snapshot: { ok: true, valid: false, rootDir: state.rootDir, configPath: state.configPath, config: null as never, project: null as never, nodes: [], capabilities: buildStudioCapabilitiesFromCounts({}, { outputFormats: ["mp4"] }), compositionsMeta: [], affectedNodeIds: [], reloadedPlugins: [], graphRevision: 0, rssBytes: process.memoryUsage().rss } };
  }
  try {
    await resolveProjectIntoState(state.rootDir, state.configPath, state.readOnly);
    return { id: req.id, kind: "init", snapshot: buildSnapshotResponse(true, [], []) };
  } catch (err) {
    const overlay = toErrorOverlay(err, req.configPath || resolve(state.rootDir, "main.ts"), "startup", true);
    return { id: req.id, kind: "init", snapshot: buildSnapshotResponse(false, [], [], overlay) };
  }
}

async function handleChanges(req: Extract<WorkerRpcRequest, { kind: "changes" }>): Promise<WorkerRpcResponse> {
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
      if (state.readOnly) {
        state.virtualMediaDts = buildVirtualMediaDts(mediaDir);
      } else {
        syncMediaTypes(mediaDir, resolve(state.rootDir, state.config?.cacheDir ?? ".cinecode/cache"));
      }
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
      await resolveProjectIntoState(state.rootDir, state.configPath, state.readOnly);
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
      clearEngines(affectedBefore.size > 0 && reloadedPlugins.length === 0 ? affectedBefore : undefined);
      const affected = new Set<string>(affectedBefore);
      if (state.graph) {
        for (const f of mergedFiles) for (const n of state.graph.affected(f)) affected.add(n.id);
        for (const mf of mediaFiles) {
          for (const id of state.graph.nodesUsingMedia(mf)) affected.add(id);
          const base = basename(mf);
          for (const n of state.graph.nodes) if (n.file.endsWith(base)) affected.add(n.id);
        }
      }
      return { id: req.id, kind: "changes", snapshot: buildSnapshotResponse(true, [...affected], reloadedPlugins) };
    }

    return { id: req.id, kind: "changes", snapshot: buildSnapshotResponse(true, [], reloadedPlugins) };
  } catch (err) {
    const overlay = toErrorOverlay(err, pluginFiles[0] ?? sourceFiles[0] ?? req.files[0] ?? state.configPath, pluginFiles.length > 0 ? "plugin" : "hmr", true);
    return { id: req.id, kind: "changes", snapshot: buildSnapshotResponse(false, [], reloadedPlugins, overlay) };
  }
}

async function handleRender(req: Extract<WorkerRpcRequest, { kind: "render" }>): Promise<void> {
  const node = state.graph?.get(req.nodeId);
  if (!node || !state.project) {
    parentPort!.postMessage({ id: req.id, kind: "render", ok: false, error: { code: "CC3007", message: `Unknown node '${req.nodeId}'` } } satisfies WorkerRpcResponse);
    return;
  }
  const ac = new AbortController();
  if (typeof req.requestSeq === "number") {
    for (const [prevSeq, prevAc] of state.activeAborts.entries()) {
      if (prevSeq < req.requestSeq) {
        prevAc.abort();
        state.activeAborts.delete(prevSeq);
      }
    }
    state.activeAborts.set(req.requestSeq, ac);
  }
  try {
    const comp = state.compositions.get(node.id);
    let pooled = state.pooledEngines.get(node.id);
    if (comp && (!pooled || pooled.revision !== state.graphRevision)) {
      pooled?.engine.dispose();
      const engine = new PreviewEngine(comp, { scale: req.scale, effectsMode: req.effectsMode, camera: req.camera, layerState: req.layerState, mediaCache: getActiveMediaCache(), seed: req.seed });
      pooled = { revision: state.graphRevision, engine };
      state.pooledEngines.set(node.id, pooled);
    }
    const frame = await produceServerPreview(state.project, node, req.frame, {
      scale: req.scale,
      camera: req.camera,
      effectsMode: req.effectsMode,
      layerState: req.layerState,
      format: req.format,
      quality: req.quality,
      seed: req.seed,
      overrideComposition: comp,
      engine: pooled?.engine,
      mediaCache: getActiveMediaCache(),
      abortSignal: ac.signal,
    });
    const copy = Uint8Array.from(frame.buffer);
    parentPort!.postMessage({
      id: req.id,
      kind: "render",
      ok: true,
      frame: { ...frame, buffer: Buffer.alloc(0) },
      arrayBuffer: copy.buffer,
    } satisfies WorkerRpcResponse, [copy.buffer]);
  } catch (err) {
    const overlay = toErrorOverlay(err, node.file, "render", true);
    parentPort!.postMessage({ id: req.id, kind: "render", ok: false, error: { code: overlay.code, message: overlay.message, overlay } } satisfies WorkerRpcResponse);
  } finally {
    if (typeof req.requestSeq === "number") state.activeAborts.delete(req.requestSeq);
  }
}

async function handleAsset(req: Extract<WorkerRpcRequest, { kind: "asset" }>): Promise<void> {
  const node = state.graph?.get(req.nodeId);
  if (!node || !state.project) {
    parentPort!.postMessage({ id: req.id, kind: "asset", ok: false, error: `Unknown node '${req.nodeId}'` } satisfies WorkerRpcResponse);
    return;
  }
  try {
    const override = state.compositions.get(node.id);
    if (req.asset === "svg") {
      const comp = override ?? await resolveServerComposition(state.project, node);
      if (!comp) throw new Error("Node is not a composition");
      parentPort!.postMessage({ id: req.id, kind: "asset", ok: true, contentType: "image/svg+xml; charset=utf-8", text: serializeFrameToSvg(comp, req.frame) } satisfies WorkerRpcResponse);
      return;
    }
    if (req.asset === "audio") {
      const audio = await state.project ? await (await import("../../manifest/index.js")).resolveAudioBuffer(state.project, node.id).catch(() => null) : null;
      if (!audio) throw new Error("Audio buffer unavailable");
      const wav = encodeWavBuffer(sliceAudioBuffer(audio, req.startSec, req.durSec), 16);
      const copy = Uint8Array.from(wav);
      parentPort!.postMessage({ id: req.id, kind: "asset", ok: true, contentType: "audio/wav", data: copy.buffer } satisfies WorkerRpcResponse, [copy.buffer]);
    }
  } catch (err) {
    parentPort!.postMessage({ id: req.id, kind: "asset", ok: false, error: err instanceof Error ? err.message : String(err) } satisfies WorkerRpcResponse);
  }
}

if (!isMainThread && parentPort) {
  setHookProjectContext({ rootDir: state.rootDir, readOnly: state.readOnly });
  parentPort.on("message", async (req: WorkerRpcRequest) => {
    try {
      if (req.kind === "init") {
        parentPort!.postMessage(await handleInit(req));
      } else if (req.kind === "changes") {
        parentPort!.postMessage(await handleChanges(req));
      } else if (req.kind === "render") {
        await handleRender(req);
      } else if (req.kind === "abort") {
        state.activeAborts.get(req.requestSeq)?.abort();
      } else if (req.kind === "compositionMeta") {
        const comp = state.compositions.get(req.nodeId) ?? null;
        parentPort!.postMessage({ id: req.id, kind: "compositionMeta", composition: comp ? sanitizeCompositionForTransfer(comp) : null } satisfies WorkerRpcResponse);
      } else if (req.kind === "asset") {
        await handleAsset(req);
      } else if (req.kind === "stats") {
        const mem = process.memoryUsage();
        parentPort!.postMessage({ id: req.id, kind: "stats", rssBytes: mem.rss, heapUsed: mem.heapUsed, graphRevision: state.graphRevision, pooledEngineCount: state.pooledEngines.size } satisfies WorkerRpcResponse);
      } else if (req.kind === "dispose") {
        for (const ac of state.activeAborts.values()) ac.abort();
        state.activeAborts.clear();
        clearEngines();
        state.memoryCache?.dispose();
        await teardownPluginRegistry();
        clearTrackedModuleState();
        disposeUserModuleCache();
        parentPort!.postMessage({ id: req.id, kind: "ack", ok: true } satisfies WorkerRpcResponse);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      parentPort!.postMessage({ id: req.id, kind: "render", ok: false, error: { code: "CC4001", message: msg } } satisfies WorkerRpcResponse);
    }
  });
}
