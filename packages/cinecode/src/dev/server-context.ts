import type { Composition } from "../core/types/index.js";
import { createError, ErrorCode } from "../errors/index.js";
import { clearTrackedModuleState, disposeUserModuleCache } from "../loader/index.js";
import { registerStartupMissingImports } from "./server-watcher.js";
import { toErrorOverlay } from "./hmr/overlay.js";
import { runReport } from "../cli/output/run-report.js";
import type { ManifestProject } from "../manifest/index.js";
import { setMediaCacheForRenderer } from "../renderer/engine.js";
import type { PreviewEngine, EffectsPreviewMode, PreviewCameraState } from "../renderer/preview-engine.js";
import type { ResolutionScale } from "../renderer/engine-types.js";
import type { MemoryCacheBackend } from "./memory-cache.js";
import type { ModuleGraph } from "./module-graph.js";
import type { HmrEngine } from "./hmr/engine.js";
import type { ServerStatusMessage } from "./protocol.js";
import { PROTOCOL_VERSION } from "./protocol.js";
import type { ClientSession, FrameRequestOptions, PreviewServerContext } from "./server-types.js";
import { producePooledServerPreview, type ServerPreviewOptions } from "./server-render.js";
import type { WebSocketHub, WsClient } from "./transport.js";
import type { DevNode, DevServerOptions, PreviewFrame } from "./types.js";

export function isLoopbackHost(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

export function assertServerNetworkPolicy(
  host: string,
  allowNetwork: boolean | undefined,
  nonLoopbackWarned: boolean,
): boolean {
  if (isLoopbackHost(host)) return nonLoopbackWarned;
  if (!allowNetwork) {
    throw createError(
      ErrorCode.CC1012,
      { reason: `Non-loopback host '${host}' requires explicit opt-in` },
      { fixHint: "Pass --allow-network to expose the server beyond loopback." },
    );
  }
  if (!nonLoopbackWarned) {
    const warning = `Binding to non-loopback host '${host}'. Server is exposed to the local network.`;
    runReport.warn("CC1012", warning);
    runReport.diagnostic(`Warning: ${warning}`);
    return true;
  }
  return nonLoopbackWarned;
}

export interface PreviewHostAdapter {
  getOptions(): DevServerOptions;
  setOptions(opts: DevServerOptions): void;
  getGraph(): ModuleGraph;
  setGraph(next: ModuleGraph): void;
  getProjectSnapshot(): ManifestProject;
  setProjectSnapshot(p: ManifestProject): void;
  getScale(): ResolutionScale;
  setScale(s: ResolutionScale): void;
  getEffectsMode(): EffectsPreviewMode;
  setEffectsMode(m: EffectsPreviewMode): void;
  getOverrideComposition(): Composition | undefined;
  setOverrideComposition(c: Composition | undefined): void;
  getBoundPort(): number;
  readonly previews: Map<string, PreviewFrame>;
  readonly previewLru: Map<string, PreviewFrame>;
  readonly sessions: Map<number, ClientSession>;
  readonly validationCache: PreviewServerContext["validationCache"];
  readonly hmrEngine: HmrEngine;
  readonly readOnly: boolean;
  readonly memoryCache: MemoryCacheBackend;
  readonly pooledEngines: Map<string, { readonly revision: number; readonly engine: PreviewEngine }>;
  onTerminalEvent?: (kind: "hmr" | "type" | "render" | "error" | "fixed" | "export" | "recycle" | "watch", message: string, overlay?: ReturnType<typeof toErrorOverlay>) => void;
  cachePreview(key: string, preview: PreviewFrame): PreviewFrame;
  producePreview(node: DevNode, frame: number, scaleOrOptions?: ResolutionScale | ServerPreviewOptions, camera?: PreviewCameraState): Promise<PreviewFrame>;
  resolveComposition(node: DevNode): Promise<Composition | null>;
  validate(): Promise<import("../project/check.js").CheckReport>;
  requestFrame(session: ClientSession, frame: number, requestedScale?: ResolutionScale, requestOptions?: FrameRequestOptions): void;
  send(client: WsClient, message: unknown): void;
  broadcast(message: unknown): void;
  reject(client: WsClient, code: string, type: string, message: string): void;
  getStatus(session?: ClientSession): ServerStatusMessage;
  rebuildCaches(): Promise<void>;
  startWatcher(): void;
}

export function buildPreviewServerContext(host: PreviewHostAdapter): PreviewServerContext {
  return {
    get options() { return host.getOptions(); },
    emitTerminal: (kind, message, overlay) => host.onTerminalEvent?.(kind, message, overlay),
    setOptions: (opts) => host.setOptions(opts),
    get graph() { return host.getGraph(); },
    set graph(next) { host.setGraph(next); },
    get projectSnapshot() { return host.getProjectSnapshot(); },
    setProjectSnapshot: (p) => host.setProjectSnapshot(p),
    previews: host.previews,
    previewLru: host.previewLru,
    sessions: host.sessions,
    validationCache: host.validationCache,
    get scale() { return host.getScale(); },
    get effectsMode() { return host.getEffectsMode(); },
    get overrideComposition() { return host.getOverrideComposition(); },
    setOverrideComposition: (c) => host.setOverrideComposition(c),
    hmrEngine: host.hmrEngine,
    setScale: (s) => host.setScale(s),
    setEffectsMode: (m) => host.setEffectsMode(m),
    cachePreview: (k, p) => host.cachePreview(k, p),
    producePreview: (n, f, s, c) => host.producePreview(n, f, s, c),
    resolveComposition: (n) => host.resolveComposition(n),
    validate: () => host.validate(),
    requestFrame: (s, f, sc, reqOpts) => host.requestFrame(s, f, sc, reqOpts),
    send: (c, m) => host.send(c, m),
    broadcast: (m) => host.broadcast(m),
    reject: (c, code, type, msg) => host.reject(c, code, type, msg),
    getStatus: (s) => host.getStatus(s),
    rebuildCaches: () => host.rebuildCaches(),
    startWatcher: () => host.startWatcher(),
    readOnly: host.readOnly,
    get boundPort() { return host.getBoundPort(); },
    get graphRevision() { return host.hmrEngine.getGraphRevision(); },
    memoryCache: host.memoryCache,
    pooledEngines: host.pooledEngines,
  };
}

export function enqueueSessionPendingFrame(
  session: ClientSession,
  frame: number,
  requestedScale: ResolutionScale | undefined,
  requestOptions: FrameRequestOptions | undefined,
  hmrEngine: HmrEngine,
): void {
  const prevSeq = session.requestSeq;
  session.activeRenderAbort?.abort();
  const clientSeq = requestOptions?.requestSeq;
  if (prevSeq !== undefined && (clientSeq === undefined || prevSeq < clientSeq)) {
    hmrEngine.abortRender(prevSeq);
  }
  session.pendingFrame = {
    frame,
    scale: requestedScale ?? session.pendingFrame?.scale,
    generation: session.generation,
    ...(clientSeq !== undefined ? { requestSeq: clientSeq } : {}),
    interactive: requestOptions?.interactive,
    pass: requestOptions?.pass,
  };
}

export async function cleanupHostState(params: {
  readonly sessions: Map<number, ClientSession>;
  readonly clearAndDropSession: (sessions: Map<number, ClientSession>, id: number) => void;
  readonly disposePooledEngines: (engines: Map<string, { readonly revision: number; readonly engine: PreviewEngine }>) => void;
  readonly pooledEngines: Map<string, { readonly revision: number; readonly engine: PreviewEngine }>;
  readonly hmrEngine: HmrEngine;
  readonly memoryCache: MemoryCacheBackend;
  readonly hub: WebSocketHub;
  readonly previews: Map<string, PreviewFrame>;
  readonly previewLru: Map<string, PreviewFrame>;
  readonly validationCache: Map<string, unknown>;
  readonly server: import("node:http").Server | null;
}): Promise<void> {
  for (const id of [...params.sessions.keys()]) params.clearAndDropSession(params.sessions, id);
  params.disposePooledEngines(params.pooledEngines);
  await params.hmrEngine.disposeAsync();
  params.memoryCache.dispose();
  params.hub.closeAll();
  params.previews.clear();
  params.previewLru.clear();
  params.validationCache.clear();
  setMediaCacheForRenderer(null);
  clearTrackedModuleState();
  disposeUserModuleCache();
  await new Promise<void>((resolvePromise) => {
    if (!params.server) return resolvePromise();
    params.server.close(() => resolvePromise());
  });
}

export async function dispatchHostPreview(params: {
  readonly node: DevNode;
  readonly frame: number;
  readonly scale: ResolutionScale;
  readonly effectsMode: EffectsPreviewMode;
  readonly overrideComposition?: Composition;
  readonly scaleOrOptions: ResolutionScale | ServerPreviewOptions;
  readonly camera?: PreviewCameraState;
  readonly hmrEngine: HmrEngine;
  readonly readOnly: boolean;
  readonly memoryCache: MemoryCacheBackend;
  readonly projectSnapshot: ManifestProject;
  readonly pooledEngines: Map<string, { readonly revision: number; readonly engine: PreviewEngine }>;
}): Promise<PreviewFrame> {
  const { node, frame, scaleOrOptions, camera, scale, effectsMode, overrideComposition, hmrEngine } = params;
  const opts: ServerPreviewOptions = typeof scaleOrOptions === "number"
    ? { scale: scaleOrOptions, camera, effectsMode, overrideComposition }
    : { ...scaleOrOptions, effectsMode: scaleOrOptions.effectsMode ?? effectsMode, overrideComposition: scaleOrOptions.overrideComposition ?? overrideComposition };
  if (hmrEngine.hasWorker() && !overrideComposition) {
    return hmrEngine.renderViaWorker({ nodeId: node.id, frame, scale: opts.scale ?? scale, camera: opts.camera, effectsMode: opts.effectsMode ?? effectsMode, layerState: opts.layerState, format: opts.format ?? "png", quality: opts.quality ?? 85, seed: opts.seed ?? 0, ...(opts.requestSeq !== undefined ? { requestSeq: opts.requestSeq } : {}), ...(opts.onionSkin ? { onionSkin: opts.onionSkin } : {}) });
  }
  const mediaCache = params.readOnly ? (params.memoryCache as unknown as import("../media/cache.js").MediaCache) : opts.mediaCache;
  return producePooledServerPreview({ project: params.projectSnapshot, node, frame, scale, revision: hmrEngine.getGraphRevision(), pooledEngines: params.pooledEngines, options: { ...opts, ...(mediaCache !== undefined ? { mediaCache } : {}) }, overrideComposition });
}

export async function finalizeHostStartup(params: {
  readonly options: DevServerOptions;
  readonly projectSnapshot: ManifestProject;
  readonly hmrEngine: HmrEngine;
  readonly createContext: () => PreviewServerContext;
  readonly startWatcher: () => void;
  readonly primeFirstFrame: () => Promise<void>;
}): Promise<void> {
  const { options, projectSnapshot, hmrEngine } = params;
  if (options.startupError) {
    const overlay = toErrorOverlay(options.startupError, projectSnapshot.entryPath || options.configPath, "startup", true);
    hmrEngine.setActiveOverlay(overlay);
    registerStartupMissingImports(options.rootDir, projectSnapshot.entryPath, options.config.sourceDir);
  }
  const useWorker = Boolean(options.hmr && (projectSnapshot.hasManifest || !options.startupError));
  if (useWorker) await hmrEngine.initWorker(params.createContext());
  params.startWatcher();
  hmrEngine.watchConfiguredPlugins(params.createContext());
  if (!hmrEngine.getActiveOverlay()) void params.primeFirstFrame();
}

export function rejectHostClient(
  send: (client: WsClient, message: unknown) => void,
  rejectedTypes: Set<string>,
  client: WsClient,
  code: string,
  type: string,
  message: string,
): void {
  send(client, { type: "error", version: PROTOCOL_VERSION, code, message });
  const key = `${code}:${type || "payload"}`;
  if (!rejectedTypes.has(key)) {
    rejectedTypes.add(key);
    runReport.debug(`[preview] rejected ${type || "payload"} (${code})`);
  }
}

export async function runSafeHostWsMessage(
  handler: (client: WsClient, data: unknown) => Promise<void>,
  send: (client: WsClient, message: unknown) => void,
  client: WsClient,
  data: unknown,
): Promise<void> {
  try {
    await handler(client, data);
  } catch (error) {
    const code = (error as { code?: string } | null)?.code ?? "CC9001";
    send(client, {
      type: "error",
      version: PROTOCOL_VERSION,
      code,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}
