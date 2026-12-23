import { resolve } from "node:path";
import type { MessagePort } from "node:worker_threads";
import { encodeWav } from "../../audio/muxer.js";
import { getDefaultConfig } from "../../config/schema.js";
import type { Composition } from "../../core/types/index.js";
import { createError, ErrorCode } from "../../errors/index.js";
import type { MediaCache } from "../../media/cache.js";
import { PreviewEngine } from "../../renderer/preview-engine.js";
import { frameSvg } from "../../formats/svg.js";
import { computeAudioWaveform, producePooledServerPreview, produceServerPreview, resolveServerComposition } from "../server-render.js";
import type { PreviewServerContext } from "../server-types.js";
import { renderNodePdfBuffer, renderNodePdfPageBuffer, resolveNodeAudioBuffer, resolveNodeGlb, sliceAudioBuffer } from "../studio-assets.js";
import { buildNodeSceneState, buildRichNodeMeta } from "../studio-meta.js";
import type { DevNode, DevServerOptions } from "../types.js";
import { toErrorOverlay } from "./overlay.js";
import type { WorkerState } from "./worker-handlers.js";
import { sanitizeCompositionForTransfer, type WorkerRpcRequest, type WorkerRpcResponse } from "./worker-types.js";

function getActiveMediaCache(state: WorkerState): MediaCache | null {
  return state.readOnly ? (state.memoryCache as unknown as MediaCache | null) : state.diskCache;
}

function createWorkerPreviewContext(state: WorkerState): PreviewServerContext {
  const cfg = state.config ?? getDefaultConfig();
  const project = state.project!;
  const options: DevServerOptions = {
    rootDir: state.rootDir,
    configPath: state.configPath,
    config: cfg,
    project,
    host: "127.0.0.1",
    port: 0,
    hmr: true,
    readOnly: state.readOnly,
  };
  return {
    options,
    setOptions: () => {},
    graph: state.graph!,
    projectSnapshot: project,
    setProjectSnapshot: () => {},
    previews: new Map(),
    previewLru: new Map(),
    sessions: new Map(),
    validationCache: new Map(),
    airDocument: state.airDocument,
    scale: 1,
    setScale: () => {},
    effectsMode: "full",
    readOnly: state.readOnly,
    cachePreview: (_k, preview) => preview,
    producePreview: (node: DevNode, frame: number, scaleOrOptions = 1, camera) => {
      const opts = typeof scaleOrOptions === "number" ? { scale: scaleOrOptions, camera } : scaleOrOptions;
      return producePooledServerPreview({
        project,
        node,
        frame,
        scale: opts.scale ?? 1,
        revision: state.graphRevision,
        pooledEngines: state.pooledEngines,
        options: { ...opts, mediaCache: getActiveMediaCache(state) },
      });
    },
    resolveComposition: async (node: DevNode): Promise<Composition | null> => {
      const cached = state.compositions.get(node.id);
      if (cached) return cached;
      const resolved = await resolveServerComposition(project, node);
      if (resolved) state.compositions.set(node.id, resolved);
      return resolved;
    },
    validate: async () => {
      throw createError(ErrorCode.CC4010, { frame: 0, reason: "Validation unavailable inside HMR render worker" });
    },
    requestFrame: () => {},
    send: () => {},
    broadcast: () => {},
    reject: () => {},
    getStatus: () => ({ type: "status", version: 1, ready: true, cachedFrames: 0, scale: 1, reducedEffects: false }),
    rebuildCaches: async () => {},
    startWatcher: () => {},
  };
}

export async function handleWorkerCompositionMeta(
  state: WorkerState,
  port: MessagePort,
  req: Extract<WorkerRpcRequest, { kind: "compositionMeta" }>,
): Promise<void> {
  const existing = state.compositions.get(req.nodeId) ?? null;
  if (existing) {
    port.postMessage({ id: req.id, kind: "compositionMeta", composition: sanitizeCompositionForTransfer(existing) } satisfies WorkerRpcResponse);
    return;
  }
  const node = state.graph?.get(req.nodeId);
  if (!node || !state.project) {
    port.postMessage({ id: req.id, kind: "compositionMeta", composition: null } satisfies WorkerRpcResponse);
    return;
  }
  try {
    const resolved = await resolveServerComposition(state.project, node);
    if (resolved) state.compositions.set(req.nodeId, resolved);
    port.postMessage({ id: req.id, kind: "compositionMeta", composition: resolved ? sanitizeCompositionForTransfer(resolved) : null } satisfies WorkerRpcResponse);
  } catch {
    // Note: handled: invalid composition surfaces null metadata safely
    port.postMessage({ id: req.id, kind: "compositionMeta", composition: null } satisfies WorkerRpcResponse);
  }
}

export async function handleWorkerNodeMeta(
  state: WorkerState,
  port: MessagePort,
  req: Extract<WorkerRpcRequest, { kind: "nodeMeta" }>,
): Promise<void> {
  const node = state.graph?.get(req.nodeId);
  if (!node || !state.project || !state.graph) {
    port.postMessage({ id: req.id, kind: "nodeMeta", ok: false, error: `Unknown node '${req.nodeId}'` } satisfies WorkerRpcResponse);
    return;
  }
  try {
    const ctx = createWorkerPreviewContext(state);
    const meta = await buildRichNodeMeta(ctx, node, req.frame);
    port.postMessage({ id: req.id, kind: "nodeMeta", ok: true, meta } satisfies WorkerRpcResponse);
  } catch (err) {
    port.postMessage({ id: req.id, kind: "nodeMeta", ok: false, error: err instanceof Error ? err.message : String(err) } satisfies WorkerRpcResponse);
  }
}

export async function handleWorkerRender(
  state: WorkerState,
  port: MessagePort,
  req: Extract<WorkerRpcRequest, { kind: "render" }>,
): Promise<void> {
  const node = state.graph?.get(req.nodeId);
  if (!node || !state.project) {
    port.postMessage({ id: req.id, kind: "render", ok: false, error: { code: "CC3007", message: `Unknown node '${req.nodeId}'` } } satisfies WorkerRpcResponse);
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
    const activeCache = getActiveMediaCache(state);
    if (comp && (!pooled || pooled.revision !== state.graphRevision || pooled.seed !== req.seed)) {
      pooled?.engine.dispose();
      const mediaDir = resolve(state.rootDir, state.config?.mediaDir ?? "./media");
      const engine = new PreviewEngine(comp, {
        scale: req.scale,
        effectsMode: req.effectsMode,
        camera: req.camera,
        layerState: req.layerState,
        mediaCache: activeCache,
        seed: req.seed,
        componentRegistry: state.componentRegistry,
        rootDir: state.rootDir,
        mediaDir,
      });
      pooled = { revision: state.graphRevision, seed: req.seed, engine };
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
      mediaCache: activeCache,
      abortSignal: ac.signal,
      componentRegistry: state.componentRegistry,
      rootDir: state.rootDir,
      mediaDir: resolve(state.rootDir, state.config?.mediaDir ?? "./media"),
      ...(req.onionSkin ? { onionSkin: req.onionSkin } : {}),
    });
    // Note: external ArrayBuffers from native canvas encoders cannot be transferred directly
    const copy = Uint8Array.from(frame.buffer);
    port.postMessage({ id: req.id, kind: "render", ok: true, frame: { ...frame, buffer: Buffer.alloc(0) }, arrayBuffer: copy.buffer } satisfies WorkerRpcResponse, [copy.buffer]);
  } catch (err) {
    const overlay = toErrorOverlay(err, node.file, "render", true);
    port.postMessage({ id: req.id, kind: "render", ok: false, error: { code: overlay.code, message: overlay.message, overlay } } satisfies WorkerRpcResponse);
  } finally {
    if (typeof req.requestSeq === "number") state.activeAborts.delete(req.requestSeq);
  }
}

export async function handleWorkerAsset(
  state: WorkerState,
  port: MessagePort,
  req: Extract<WorkerRpcRequest, { kind: "asset" }>,
): Promise<void> {
  const node = state.graph?.get(req.nodeId);
  if (!node || !state.project || !state.graph) {
    port.postMessage({ id: req.id, kind: "asset", ok: false, error: `Unknown node '${req.nodeId}'` } satisfies WorkerRpcResponse);
    return;
  }
  try {
    const ctx = createWorkerPreviewContext(state);
    if (req.asset === "svg") {
      const comp = await ctx.resolveComposition(node);
      if (!comp) throw createError(ErrorCode.CC3007, { kind: "composition node", id: node.id, available: "composition" });
      const text = frameSvg(comp, req.frame, { rootDir: state.rootDir, mediaDir: state.config?.mediaDir, sourceDir: state.config?.sourceDir });
      port.postMessage({ id: req.id, kind: "asset", ok: true, contentType: "image/svg+xml; charset=utf-8", text } satisfies WorkerRpcResponse);
      return;
    }
    if (req.asset === "audio" || req.asset === "waveform") {
      const full = await resolveNodeAudioBuffer(ctx, node);
      if (req.asset === "waveform") {
        const json = computeAudioWaveform(full, req.buckets ?? 128);
        port.postMessage({ id: req.id, kind: "asset", ok: true, contentType: "application/json; charset=utf-8", json } satisfies WorkerRpcResponse);
        return;
      }
      const wav = encodeWav(sliceAudioBuffer(full, req.startSec, req.durSec), 16);
      const copy = Uint8Array.from(wav);
      port.postMessage({ id: req.id, kind: "asset", ok: true, contentType: "audio/wav", data: copy.buffer } satisfies WorkerRpcResponse, [copy.buffer]);
      return;
    }
    if (req.asset === "glb") {
      const glb = await resolveNodeGlb(ctx, node);
      if (!glb) throw createError(ErrorCode.CC3007, { kind: "3D node", id: node.id, available: "3D scene" });
      const copy = Uint8Array.from(glb);
      port.postMessage({ id: req.id, kind: "asset", ok: true, contentType: "model/gltf-binary", data: copy.buffer } satisfies WorkerRpcResponse, [copy.buffer]);
      return;
    }
    if (req.asset === "scene-state") {
      const sceneState = await buildNodeSceneState(ctx, node, req.frame);
      if (!sceneState) throw createError(ErrorCode.CC3007, { kind: "3D composition node", id: node.id, available: "scene3d" });
      port.postMessage({ id: req.id, kind: "asset", ok: true, contentType: "application/json; charset=utf-8", json: sceneState } satisfies WorkerRpcResponse);
      return;
    }
    if (req.asset === "pdf") {
      const pdf = await renderNodePdfBuffer(ctx, node, req.frame);
      if (!pdf) throw createError(ErrorCode.CC3007, { kind: "composition node", id: node.id, available: "composition" });
      const copy = Uint8Array.from(pdf);
      port.postMessage({ id: req.id, kind: "asset", ok: true, contentType: "application/pdf", data: copy.buffer } satisfies WorkerRpcResponse, [copy.buffer]);
      return;
    }
    if (req.asset === "pdf-page") {
      const pageIndex = Math.max(0, req.pageIndex ?? req.frame);
      const rendered = await renderNodePdfPageBuffer(ctx, node, pageIndex);
      if (!rendered) throw createError(ErrorCode.CC4010, { frame: pageIndex, reason: `PDF page ${pageIndex} unavailable for '${node.id}'.` });
      const copy = Uint8Array.from(rendered.buffer);
      port.postMessage({
        id: req.id,
        kind: "asset",
        ok: true,
        contentType: "image/png",
        data: copy.buffer,
        headers: {
          "X-Cinecode-Page": String(pageIndex),
          "X-Cinecode-Total-Pages": String(rendered.totalPages),
          "X-Cinecode-Width-Pt": String(rendered.width),
          "X-Cinecode-Height-Pt": String(rendered.height),
        },
      } satisfies WorkerRpcResponse, [copy.buffer]);
      return;
    }
    throw createError(ErrorCode.CC1014, { kind: "worker asset", name: String(req.asset), available: "svg, audio, waveform, glb, scene-state, pdf, pdf-page" });
  } catch (err) {
    port.postMessage({ id: req.id, kind: "asset", ok: false, error: err instanceof Error ? err.message : String(err) } satisfies WorkerRpcResponse);
  }
}
