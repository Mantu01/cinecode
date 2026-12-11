import { randomBytes } from "node:crypto";
import { createServer, type Server, type IncomingMessage, type ServerResponse } from "node:http";
import type { Composition } from "../core/types/index.js";
import { setMediaCacheForRenderer } from "../renderer/engine.js";
import type { PreviewEngine } from "../renderer/preview-engine.js";
import type { CheckReport } from "../cli/gate/check.js";
import { createError, ErrorCode } from "../errors/index.js";
import { ModuleGraph } from "./module-graph.js";
import type { StudioCapabilities } from "./capabilities.js";
import { HmrEngine } from "./hmr/engine.js";
import { toErrorOverlay } from "./hmr/overlay.js";
import { clearTrackedModuleState, disposeUserModuleCache, setHookProjectContext } from "../loader/index.js";
import { WebSocketHub, type WsClient } from "./transport.js";
import type { ProjectWatcher } from "./watcher.js";
import { createMemoryCacheBackend, DEFAULT_DEV_MEMORY_BUDGET_MB, type MemoryCacheBackend } from "./memory-cache-backend.js";
import { resolveDevReadOnly, type DevNode, type DevServerOptions, type PreviewFrame } from "./types.js";
import type { EffectsPreviewMode, PreviewCameraState } from "../renderer/preview-engine.js";
import { clampResolutionScale, type ResolutionScale } from "../renderer/scale.js";
import { runReport } from "../cli/output/run-report.js";
import { PROTOCOL_VERSION, type ServerStatusMessage } from "./protocol.js";
import type { ManifestProject } from "../manifest/index.js";
import type { ClientSession, FrameRequestOptions, PreviewServerContext } from "./server-types.js";
import { bindServerWithRetry, handleServerRequest, failServerRequest } from "./server-routes.js";
import { producePooledServerPreview, resolveServerComposition, type ServerPreviewOptions } from "./server-render.js";
import { evictPreviewLru } from "./session-cache.js";
import { checkValidServerMessage, processWsMessage, renderFrameForSession } from "./server-ws.js";
import {
  buildHostStatusMessage,
  clearAndDropHostSession,
  createHostWatcher,
  disposePooledEngines,
  handleHostUpgrade,
  rebuildHostCaches,
  registerStartupMissingImports,
  validateProject,
} from "./server-watcher.js";

export * from "./server-types.js";

function isLoopback(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

export class PreviewHost {
  private options: DevServerOptions;
  graph: ModuleGraph;
  readonly hub = new WebSocketHub();
  readonly previews = new Map<string, PreviewFrame>();
  readonly previewLru = new Map<string, PreviewFrame>();
  readonly sessions = new Map<number, ClientSession>();
  private readonly rejectedTypes = new Set<string>();
  readonly validationCache = new Map<string, CheckReport>();
  private readonly registeredFontMtimes = new Map<string, number>();
  private server: Server | null = null;
  private watcher: ProjectWatcher | null = null;
  private actualPort = 0;
  private nonLoopbackWarned = false;
  private scale: ResolutionScale = 0.5;
  private effectsMode: EffectsPreviewMode = "auto";
  private projectSnapshot: ManifestProject;
  private overrideComposition?: Composition;
  readonly hmrEngine: HmrEngine;
  readonly writeToken = randomBytes(24).toString("hex");
  readonly readOnly: boolean;
  readonly memoryCache: MemoryCacheBackend;
  readonly pooledEngines = new Map<string, { readonly revision: number; readonly engine: PreviewEngine }>();
  onTerminalEvent?: (kind: "hmr" | "type" | "render" | "error" | "fixed" | "export" | "recycle" | "watch", message: string, overlay?: ReturnType<typeof toErrorOverlay>) => void;

  constructor(options: DevServerOptions) {
    this.options = options;
    this.readOnly = resolveDevReadOnly(options);
    this.memoryCache = createMemoryCacheBackend(options.memoryBudgetMb ?? options.config.dev?.memoryBudgetMb ?? DEFAULT_DEV_MEMORY_BUDGET_MB);
    this.effectsMode = options.effectsMode ?? "auto";
    this.projectSnapshot = options.project;
    this.overrideComposition = options.overrideComposition;
    const comps = options.overrideComposition ? [options.overrideComposition] : undefined;
    this.graph = new ModuleGraph(options.project, options.rootDir, comps ? new Map([[comps[0]!.name, comps[0]!]]) : undefined);
    this.hmrEngine = new HmrEngine({
      rootDir: options.rootDir,
      config: options.config,
      configPath: options.configPath,
      project: options.project,
      overrideComposition: options.overrideComposition,
    });
    this.actualPort = options.port;
    this.hub.onMessage((client, data) => { void this.safeHandleWsMessage(client, data); });
    this.hub.onClose((client) => this.dropSession(client));
  }

  get capabilities(): StudioCapabilities { return this.graph.capabilities; }
  get url(): string {
    const rawHost = this.options.host === "0.0.0.0" || this.options.host === "::" ? "127.0.0.1" : this.options.host;
    const formatted = rawHost.includes(":") && !rawHost.startsWith("[") ? `[${rawHost}]` : rawHost;
    return `http://${formatted}:${this.actualPort}`;
  }
  get port(): number { return this.actualPort; }
  get nodes(): readonly DevNode[] { return this.graph.nodes; }
  get currentScale(): ResolutionScale { return this.scale; }
  setScale(scale: number): void { this.scale = clampResolutionScale(scale); }

  private createContext(): PreviewServerContext {
    const getGraph = (): ModuleGraph => this.graph;
    const setGraph = (next: ModuleGraph): void => { this.graph = next; };
    return {
      options: this.options,
      writeToken: this.writeToken,
      setOptions: (opts) => { this.options = opts; },
      get graph() { return getGraph(); },
      set graph(next) { setGraph(next); },
      projectSnapshot: this.projectSnapshot,
      setProjectSnapshot: (p) => { this.projectSnapshot = p; },
      previews: this.previews,
      previewLru: this.previewLru,
      sessions: this.sessions,
      validationCache: this.validationCache,
      scale: this.scale,
      effectsMode: this.effectsMode,
      overrideComposition: this.overrideComposition,
      setOverrideComposition: (c) => { this.overrideComposition = c; },
      hmrEngine: this.hmrEngine,
      setScale: (s) => { this.scale = s; },
      setEffectsMode: (m) => { this.effectsMode = m; },
      cachePreview: (k, p) => this.cachePreview(k, p),
      producePreview: (n, f, s, c) => this.producePreview(n, f, s, c),
      resolveComposition: (n) => this.resolveComposition(n),
      validate: () => this.validate(),
      requestFrame: (s, f, sc, reqOpts) => this.requestFrame(s, f, sc, reqOpts),
      send: (c, m) => this.send(c, m),
      broadcast: (m) => this.broadcast(m),
      reject: (c, code, type, msg) => this.reject(c, code, type, msg),
      getStatus: (s) => this.getStatus(s),
      rebuildCaches: () => this.rebuildCaches(),
      startWatcher: () => this.startWatcher(),
      readOnly: this.readOnly,
      boundPort: this.actualPort,
      graphRevision: this.hmrEngine.getGraphRevision(),
      memoryCache: this.memoryCache,
      pooledEngines: this.pooledEngines,
    };
  }

  async start(): Promise<void> {
    if (!isLoopback(this.options.host)) {
      if (!this.options.allowNetwork) {
        throw createError(
          ErrorCode.CC1012,
          { reason: `Non-loopback host '${this.options.host}' requires explicit opt-in` },
          { fixHint: "Pass --allow-network to expose the server beyond loopback." },
        );
      }
      if (!this.nonLoopbackWarned) {
        this.nonLoopbackWarned = true;
        const warning = `Binding to non-loopback host '${this.options.host}'. Server is exposed to the local network.`;
        runReport.warn("CC1012", warning);
        runReport.diagnostic(`Warning: ${warning}`);
      }
    }

    setHookProjectContext({ rootDir: this.options.rootDir, mediaDir: this.options.config.mediaDir, readOnly: this.readOnly });
    await this.rebuildCaches();
    const server = createServer((req, res) => { void this.handleRequest(req, res); });
    this.server = server;

    server.on("upgrade", (request, socket, head) => {
      handleHostUpgrade({
        request,
        socket,
        head,
        hub: this.hub,
        graph: this.graph,
        sessions: this.sessions,
        effectsMode: this.effectsMode,
        fps: this.options.config?.video?.fps ?? 30,
        activeOverlay: this.hmrEngine.getActiveOverlay(),
        getStatus: (s) => this.getStatus(s),
        send: (c, m) => this.send(c, m),
      });
    });

    this.actualPort = await bindServerWithRetry(server, this.options.host, this.options.port);
    this.hub.setSecurityPolicy({
      boundHost: this.options.host,
      boundPort: this.actualPort,
      allowNetwork: this.options.allowNetwork === true,
    });
    const modeName = this.options.mode ?? "dev";
    runReport.diagnostic(`Cinecode ${modeName} server running at ${this.url}`);
    runReport.diagnostic(`Host: ${this.options.host}, Port: ${this.actualPort}, Targets: ${this.graph.nodes.length}`);
    if (modeName === "dev" && !this.readOnly) runReport.diagnostic(`Write token: ${this.writeToken}`);

    if (this.options.startupError) {
      const overlay = toErrorOverlay(this.options.startupError, this.projectSnapshot.entryPath || this.options.configPath, "startup", true);
      this.hmrEngine.setActiveOverlay(overlay);
      registerStartupMissingImports(this.options.rootDir, this.projectSnapshot.entryPath, this.options.config.sourceDir);
    }

    const useWorker = Boolean(this.options.hmr && !this.options.overrideComposition && (this.projectSnapshot.hasManifest || !this.options.startupError));
    if (useWorker) {
      await this.hmrEngine.initWorker(this.createContext());
    }

    this.startWatcher();
    this.hmrEngine.watchConfiguredPlugins(this.createContext());
    if (!this.hmrEngine.getActiveOverlay()) {
      void this.primeFirstFrame();
    }
  }

  async rebuildCaches(): Promise<void> {
    await rebuildHostCaches(this.options, this.readOnly, this.memoryCache);
  }

  startWatcher(): void {
    this.watcher?.close();
    this.watcher = null;
    if (!this.options.hmr) return;
    this.watcher = createHostWatcher(this.options, this.projectSnapshot.entryPath, this.graph.allTrackedFiles(), (files) => { void this.handleChange(files, true).catch(() => undefined); }, (reason) => { runReport.diagnostic(`[watch] ${reason}`); this.onTerminalEvent?.("watch", reason); });
  }

  private async primeFirstFrame(): Promise<void> {
    const first = this.graph.nodes[0];
    if (first) {
      await this.producePreview(first, 0).catch((error) => {
        process.stderr.write(`preview prime notice: ${String(error)}\n`);
      });
    }
  }

  async handleChange(files: readonly string[], fromWatcher = false): Promise<void> {
    await this.hmrEngine.handleChanges(this.createContext(), files, fromWatcher);
  }

  async validate(): Promise<CheckReport> {
    return validateProject(this.createContext());
  }

  getStatus(session?: ClientSession): ServerStatusMessage {
    return buildHostStatusMessage(
      session,
      this.effectsMode,
      this.scale,
      session ? session.frameCache.size : this.previewLru.size,
      this.options.config?.video?.fps ?? 30,
    );
  }

  async dispatchRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    await this.handleRequest(req, res);
  }

  async dispatchWsMessage(client: WsClient, data: unknown): Promise<void> {
    await this.handleWsMessage(client, data);
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      await handleServerRequest(this.createContext(), req, res);
    } catch (error) {
      failServerRequest(res, error);
    }
  }

  cachePreview(key: string, preview: PreviewFrame): PreviewFrame {
    return evictPreviewLru(this.previewLru, key, preview);
  }

  async producePreview(
    node: DevNode,
    frame: number,
    scaleOrOptions: ResolutionScale | ServerPreviewOptions = this.scale,
    camera?: PreviewCameraState,
  ): Promise<PreviewFrame> {
    const opts: ServerPreviewOptions = typeof scaleOrOptions === "number"
      ? { scale: scaleOrOptions, camera, effectsMode: this.effectsMode === "off" ? "off" : "full", overrideComposition: this.overrideComposition }
      : { ...scaleOrOptions, overrideComposition: scaleOrOptions.overrideComposition ?? this.overrideComposition };
    if (this.hmrEngine.hasWorker() && !opts.overrideComposition) {
      return this.hmrEngine.renderViaWorker({ nodeId: node.id, frame, scale: opts.scale ?? this.scale, camera: opts.camera, effectsMode: opts.effectsMode ?? (this.effectsMode === "off" ? "off" : "full"), layerState: opts.layerState, format: opts.format ?? "png", quality: opts.quality ?? 85, seed: opts.seed ?? 0 });
    }
    const mediaCache = this.readOnly ? (this.memoryCache as unknown as import("../media/cache.js").MediaCache) : opts.mediaCache;
    return producePooledServerPreview({ project: this.projectSnapshot, node, frame, scale: this.scale, revision: this.hmrEngine.getGraphRevision(), pooledEngines: this.pooledEngines, options: { ...opts, ...(mediaCache !== undefined ? { mediaCache } : {}) }, overrideComposition: this.overrideComposition });
  }

  async resolveComposition(node: DevNode): Promise<Composition | null> {
    return resolveServerComposition(this.projectSnapshot, node, this.overrideComposition);
  }

  send(client: WsClient, message: unknown): void {
    if (checkValidServerMessage(message)) client.send(message);
  }

  broadcast(message: unknown): void {
    if (!checkValidServerMessage(message)) return;
    this.hub.broadcast(message);
    for (const session of this.sessions.values()) {
      if (!this.hub.hasClient(session.client.id)) session.client.send(message);
    }
  }

  reject(client: WsClient, code: string, type: string, message: string): void {
    this.send(client, { type: "error", version: PROTOCOL_VERSION, code, message });
    const key = `${code}:${type || "payload"}`;
    if (!this.rejectedTypes.has(key)) {
      this.rejectedTypes.add(key);
      runReport.debug(`[preview] rejected ${type || "payload"} (${code})`);
    }
  }

  private dropSession(client: WsClient): void {
    clearAndDropHostSession(this.sessions, client.id);
  }

  requestFrame(
    session: ClientSession,
    frame: number,
    requestedScale?: ResolutionScale,
    requestOptions?: FrameRequestOptions,
  ): void {
    if (this.sessions.get(session.client.id) !== session) return;
    session.currentFrame = frame;
    session.generation += 1;
    const clientSeq = requestOptions?.requestSeq;
    if (clientSeq !== undefined && (session.requestSeq ?? 0) < clientSeq) session.requestSeq = clientSeq;
    if (session.isRendering) {
      session.activeRenderAbort?.abort();
      if (clientSeq !== undefined) this.hmrEngine.abortRender(clientSeq);
      session.pendingFrame = {
        frame,
        scale: requestedScale ?? session.pendingFrame?.scale,
        generation: session.generation,
        ...(clientSeq !== undefined ? { requestSeq: clientSeq } : {}),
        interactive: requestOptions?.interactive,
        pass: requestOptions?.pass,
      };
      return;
    }
    void renderFrameForSession(this.createContext(), session, frame, requestedScale, session.generation, requestOptions);
  }

  private async safeHandleWsMessage(client: WsClient, data: unknown): Promise<void> {
    try {
      await this.handleWsMessage(client, data);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code ?? "CC9001";
      this.send(client, {
        type: "error",
        version: PROTOCOL_VERSION,
        code,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async handleWsMessage(client: WsClient, data: unknown): Promise<void> {
    await processWsMessage(this.createContext(), client, data);
  }

  async stop(): Promise<void> {
    for (const id of [...this.sessions.keys()]) {
      clearAndDropHostSession(this.sessions, id);
    }
    this.watcher?.close();
    this.watcher = null;
    disposePooledEngines(this.pooledEngines);
    await this.hmrEngine.disposeAsync();
    this.memoryCache.dispose();
    this.hub.closeAll();
    this.previews.clear();
    this.previewLru.clear();
    this.validationCache.clear();
    this.registeredFontMtimes.clear();
    setMediaCacheForRenderer(null);
    clearTrackedModuleState();
    disposeUserModuleCache();
    await new Promise<void>((resolvePromise) => {
      if (!this.server) return resolvePromise();
      this.server.close(() => resolvePromise());
    });
    this.server = null;
  }
}

export { PreviewHost as DevServer };
