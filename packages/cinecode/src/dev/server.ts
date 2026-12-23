import { createServer, type Server, type IncomingMessage, type ServerResponse } from "node:http";
import type { Composition } from "../core/types/index.js";
import type { PreviewEngine } from "../renderer/preview-engine.js";
import type { CheckReport } from "../project/check.js";
import { ModuleGraph } from "./module-graph.js";
import type { StudioCapabilities } from "./capabilities.js";
import { HmrEngine } from "./hmr/engine.js";
import type { toErrorOverlay } from "./hmr/overlay.js";
import { setHookProjectContext } from "../loader/index.js";
import { WebSocketHub, type WsClient } from "./transport.js";
import type { ProjectWatcher } from "./watcher.js";
import { createMemoryCacheBackend, DEFAULT_DEV_MEMORY_BUDGET_MB, type MemoryCacheBackend } from "./memory-cache.js";
import { resolveDevReadOnly, type DevNode, type DevServerOptions, type PreviewFrame } from "./types.js";
import type { EffectsPreviewMode, PreviewCameraState } from "../renderer/preview-engine.js";
import { clampResolutionScale, type ResolutionScale } from "../renderer/engine-types.js";
import { runReport } from "../cli/output/run-report.js";
import type { ServerStatusMessage } from "./protocol.js";
import type { ManifestProject } from "../manifest/index.js";
import type { ClientSession, FrameRequestOptions, PreviewServerContext } from "./server-types.js";
import { bindServerWithRetry, handleServerRequest, failServerRequest } from "./server-routes.js";
import { resolveServerComposition, type ServerPreviewOptions } from "./server-render.js";
import { clearSessionTimers, evictPreviewLru } from "./session-cache.js";
import { checkValidServerMessage, processWsMessage, renderFrameForSession } from "./server-ws.js";
import {
  assertServerNetworkPolicy,
  buildPreviewServerContext,
  cleanupHostState,
  dispatchHostPreview,
  enqueueSessionPendingFrame,
  finalizeHostStartup,
  rejectHostClient,
  runSafeHostWsMessage,
} from "./server-context.js";
import {
  buildHostStatusMessage,
  clearAndDropHostSession,
  createHostWatcher,
  disposePooledEngines,
  handleHostUpgrade,
  rebuildHostCaches,
  validateProject,
} from "./server-watcher.js";

export * from "./server-types.js";

export class PreviewHost {
  private options: DevServerOptions;
  graph: ModuleGraph;
  readonly hub = new WebSocketHub();
  readonly previews = new Map<string, PreviewFrame>();
  readonly previewLru = new Map<string, PreviewFrame>();
  readonly sessions = new Map<number, ClientSession>();
  private readonly rejectedTypes = new Set<string>();
  readonly validationCache = new Map<string, CheckReport>();
  private server: Server | null = null;
  private watcher: ProjectWatcher | null = null;
  private actualPort = 0;
  private nonLoopbackWarned = false;
  private scale: ResolutionScale = 0.5;
  private effectsMode: EffectsPreviewMode = "auto";
  private projectSnapshot: ManifestProject;
  private overrideComposition?: Composition;
  readonly hmrEngine: HmrEngine;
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
    return buildPreviewServerContext({
      getOptions: () => this.options,
      setOptions: (opts) => { this.options = opts; },
      getGraph: () => this.graph,
      setGraph: (next) => { this.graph = next; },
      getProjectSnapshot: () => this.projectSnapshot,
      setProjectSnapshot: (p) => { this.projectSnapshot = p; },
      getScale: () => this.scale,
      setScale: (s) => { this.scale = s; },
      getEffectsMode: () => this.effectsMode,
      setEffectsMode: (m) => { this.effectsMode = m; },
      getOverrideComposition: () => this.overrideComposition,
      setOverrideComposition: (c) => { this.overrideComposition = c; },
      getBoundPort: () => this.actualPort,
      previews: this.previews,
      previewLru: this.previewLru,
      sessions: this.sessions,
      validationCache: this.validationCache,
      hmrEngine: this.hmrEngine,
      readOnly: this.readOnly,
      memoryCache: this.memoryCache,
      pooledEngines: this.pooledEngines,
      onTerminalEvent: this.onTerminalEvent,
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
    });
  }

  async start(): Promise<void> {
    this.nonLoopbackWarned = assertServerNetworkPolicy(
      this.options.host,
      this.options.allowNetwork,
      this.nonLoopbackWarned,
    );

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

    await finalizeHostStartup({
      options: this.options,
      projectSnapshot: this.projectSnapshot,
      hmrEngine: this.hmrEngine,
      createContext: () => this.createContext(),
      startWatcher: () => this.startWatcher(),
      primeFirstFrame: () => this.primeFirstFrame(),
    });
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
    if (!first) return;
    const frame = await this.producePreview(first, 0).catch((error) => {
      process.stderr.write(`preview prime notice: ${String(error)}\n`);
      return null;
    });
    if (frame) {
      this.previewLru.set(`${first.id}:0:0.5:auto`, frame);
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
    return dispatchHostPreview({
      node,
      frame,
      scale: this.scale,
      effectsMode: this.effectsMode,
      overrideComposition: this.overrideComposition,
      scaleOrOptions,
      camera,
      hmrEngine: this.hmrEngine,
      readOnly: this.readOnly,
      memoryCache: this.memoryCache,
      projectSnapshot: this.projectSnapshot,
      pooledEngines: this.pooledEngines,
    });
  }

  async resolveComposition(node: DevNode): Promise<Composition | null> {
    if (!this.overrideComposition && this.hmrEngine.hasWorker()) {
      const fromWorker = await this.hmrEngine.getCompositionMeta(node.id);
      if (fromWorker) return fromWorker;
    }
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
    rejectHostClient((c, m) => this.send(c, m), this.rejectedTypes, client, code, type, message);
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
    clearSessionTimers(session);
    session.currentFrame = frame;
    session.generation += 1;
    const clientSeq = requestOptions?.requestSeq;
    if (clientSeq !== undefined && (session.requestSeq ?? 0) < clientSeq) session.requestSeq = clientSeq;
    if (session.isRendering) {
      enqueueSessionPendingFrame(session, frame, requestedScale, requestOptions, this.hmrEngine);
      return;
    }
    void renderFrameForSession(this.createContext(), session, frame, requestedScale, session.generation, requestOptions);
  }

  private async safeHandleWsMessage(client: WsClient, data: unknown): Promise<void> {
    await runSafeHostWsMessage((c, d) => this.handleWsMessage(c, d), (c, m) => this.send(c, m), client, data);
  }

  private async handleWsMessage(client: WsClient, data: unknown): Promise<void> {
    await processWsMessage(this.createContext(), client, data);
  }

  async stop(): Promise<void> {
    this.watcher?.close();
    this.watcher = null;
    await cleanupHostState({
      sessions: this.sessions,
      clearAndDropSession: clearAndDropHostSession,
      disposePooledEngines,
      pooledEngines: this.pooledEngines,
      hmrEngine: this.hmrEngine,
      memoryCache: this.memoryCache,
      hub: this.hub,
      previews: this.previews,
      previewLru: this.previewLru,
      validationCache: this.validationCache,
      server: this.server,
    });
    this.server = null;
  }
}

export { PreviewHost as DevServer };
