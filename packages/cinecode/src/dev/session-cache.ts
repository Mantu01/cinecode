import { enforceMapLruBounds } from "../shared/lru-cache.js";
import type { EffectsPreviewMode, PreviewCameraState } from "../renderer/preview-engine.js";
import type { ModuleGraph } from "./module-graph.js";
import type { FramePass } from "./protocol.js";
import type {
  ClientSession,
  MutableLayerState,
  SessionCachedFrame,
} from "./server-types.js";
import type { WsClient } from "./transport.js";
import type { PreviewFrame } from "./types.js";

export function createDefaultLayerState(): MutableLayerState {
  return {
    hiddenTrackIds: new Set<string>(),
    soloTrackIds: new Set<string>(),
    mutedTrackIds: new Set<string>(),
    hiddenClipIds: new Set<string>(),
  };
}

export function createDefaultSession(
  client: WsClient,
  graph: ModuleGraph,
  effectsMode: EffectsPreviewMode,
  fps: number,
): ClientSession {
  return {
    client,
    selectedNodeId: graph.nodes[0]?.id ?? "",
    isRendering: false,
    pendingFrame: null,
    currentFrame: 0,
    generation: 0,
    requestSeq: 0,
    serverSeq: 0,
    idleRefineTimer: null,
    effectsMode,
    layerState: createDefaultLayerState(),
    transport: { playing: false, fps, loop: true },
    ephemeralOverrides: {},
    activeRenderAbort: null,
    frameCache: new Map(),
    cacheBytes: 0,
  };
}

function serializeLayerState(layerState?: MutableLayerState): string {
  if (!layerState) return "none";
  const h = [...layerState.hiddenTrackIds].sort().join(",");
  const s = [...layerState.soloTrackIds].sort().join(",");
  const m = [...layerState.mutedTrackIds].sort().join(",");
  const c = [...layerState.hiddenClipIds].sort().join(",");
  return !h && !s && !m && !c ? "none" : `${h}|${s}|${m}|${c}`;
}

export interface FrameCacheKeyExtra {
  readonly format?: string;
  readonly revision?: number | string;
  readonly seed?: number;
  readonly onionKey?: string;
}

export function formatFrameCacheKey(
  nodeId: string,
  frame: number,
  scale: number,
  camera?: PreviewCameraState,
  effectsMode: EffectsPreviewMode = "full",
  pass: FramePass = "final",
  layerState?: MutableLayerState,
  extra?: FrameCacheKeyExtra,
): string {
  const camKey = camera
    ? `${camera.orbit ? `${camera.orbit.theta},${camera.orbit.phi}` : "0,0"}:${camera.pan ? `${camera.pan.x},${camera.pan.y}` : "0,0"}:${camera.zoom ?? 1}:${camera.presetId ?? ""}`
    : "default";
  const lsKey = serializeLayerState(layerState);
  const fmt = extra?.format ?? "png";
  const rev = extra?.revision ?? 0;
  const seed = extra?.seed ?? 0;
  const onion = extra?.onionKey ?? "";
  if (effectsMode === "full" && pass === "final" && lsKey === "none" && fmt === "png" && rev === 0 && seed === 0 && onion === "") {
    return `${nodeId}:${frame}:${scale}:${camKey}`;
  }
  return `${nodeId}:${frame}:${scale}:${fmt}:${effectsMode}:${pass}:${rev}:${lsKey}:${camKey}:${seed}:${onion}`;
}

export function putSessionFrameCache(
  session: ClientSession,
  key: string,
  entry: SessionCachedFrame,
  maxEntries = 64,
  maxBytes = 32 * 1024 * 1024,
): void {
  session.frameCache.delete(key);
  session.frameCache.set(key, entry);
  session.cacheBytes = enforceMapLruBounds(
    session.frameCache,
    maxEntries,
    maxBytes,
    (item) => item.buffer.length,
  );
}

export function invalidateSessionNode(session: ClientSession, nodeId: string): void {
  for (const [key, entry] of session.frameCache.entries()) {
    if (key.startsWith(`${nodeId}:`)) {
      session.cacheBytes -= entry.buffer.length;
      session.frameCache.delete(key);
    }
  }
}

export function clearSessionTimers(session: ClientSession): void {
  if (session.idleRefineTimer) {
    clearTimeout(session.idleRefineTimer);
    session.idleRefineTimer = null;
  }
}

export function evictPreviewLru(
  previewLru: Map<string, PreviewFrame>,
  key: string,
  preview: PreviewFrame,
): PreviewFrame {
  previewLru.delete(key);
  previewLru.set(key, preview);
  enforceMapLruBounds(previewLru, 128, 64 * 1024 * 1024, (entry) => entry.buffer.length);
  return preview;
}
