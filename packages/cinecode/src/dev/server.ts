import { randomBytes } from "node:crypto";
import { createServer, type Server, type IncomingMessage, type ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import type { Composition } from "../core/types/index.js";
import { setMediaCacheForRenderer } from "../renderer/engine.js";
import { createMediaCache } from "../media/cache.js";
import { createRenderCache } from "../pipeline/cache.js";
import type { CheckReport } from "../cli/gate/check.js";
import { createError, ErrorCode } from "../errors/index.js";
import { ModuleGraph } from "./module-graph.js";
import type { StudioCapabilities } from "./capabilities.js";
import { HmrEngine } from "./hmr/engine.js";
import { disposeUserModuleCache } from "../loader/index.js";
import { WebSocketHub, type WsClient } from "./transport.js";
import { ProjectWatcher } from "./watcher.js";
import type { DevNode, DevServerOptions, PreviewFrame } from "./types.js";
import type { EffectsPreviewMode, PreviewCameraState } from "../renderer/preview-engine.js";
import { clampResolutionScale, type ResolutionScale } from "../renderer/scale.js";
import { runReport } from "../cli/output/run-report.js";
import { PROTOCOL_VERSION, type ServerStatusMessage } from "./protocol.js";
import type { ManifestProject } from "../manifest/index.js";
import type { ClientSession, FrameRequestOptions, PreviewServerContext } from "./server-types.js";
import { buildWelcomePayload } from "./hmr/session-sync.js";
import { bindServerWithRetry, handleServerRequest, failServerRequest } from "./server-routes.js";
import { produceServerPreview, resolveServerComposition, type ServerPreviewOptions } from "./server-render.js";
import { createDefaultSession, clearSessionTimers, evictPreviewLru } from "./session-cache.js";
import { checkValidServerMessage, processWsMessage, renderFrameForSession } from "./server-ws.js";
import { handleFileChanges, validateProject } from "./server-watcher.js";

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

  constructor(options: DevServerOptions) {
    this.options = options;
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
    const host = this.options.host === "0.0.0.0" ? "127.0.0.1" : this.options.host;
    return `http://${host}:${this.actualPort}`;
  }
  get port(): number { return this.actualPort; }
  get nodes(): readonly DevNode[] { return this.graph.nodes; }
  get currentScale(): ResolutionScale { return this.scale; }
  setScale(scale: number): void { this.scale = clampResolutionScale(scale); }

  private createContext(): PreviewServerContext {
    return {
      options: this.options,
      writeToken: this.writeToken,
      setOptions: (opts) => { this.options = opts; },
      graph: this.graph,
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

    await this.rebuildCaches();
    const server = createServer((req, res) => { void this.handleRequest(req, res); });
    this.server = server;

    server.on("upgrade", (request, socket, head) => {
      const url = request.url ?? "";
      if (url.startsWith("/ws") || url.startsWith("/hmr") || url.startsWith("/preview-stream")) {
        const client = this.hub.handleUpgrade(request, socket, head);
        const fps = this.options.config?.video?.fps ?? 30;
        const session = createDefaultSession(client, this.graph, this.effectsMode, fps);
        this.sessions.set(client.id, session);
        this.send(client, buildWelcomePayload(this.graph));
        this.send(client, this.getStatus(session));
      } else {
        socket.destroy();
      }
    });

    this.actualPort = await bindServerWithRetry(server, this.options.host, this.options.port);
    const modeName = this.options.mode ?? "dev";
    runReport.diagnostic(`Cinecode ${modeName} server running at ${this.url}`);
    runReport.diagnostic(`Host: ${this.options.host}, Port: ${this.actualPort}, Targets: ${this.graph.nodes.length}`);
    if (modeName === "dev") runReport.diagnostic(`Write token: ${this.writeToken}`);

    this.startWatcher();
    this.hmrEngine.watchConfiguredPlugins(this.createContext());
    void this.primeFirstFrame();
  }

  async rebuildCaches(): Promise<void> {
    const cacheDir = resolve(this.options.rootDir, this.options.config.cacheDir ?? ".cinecode/cache");
    const mediaCache = createMediaCache(join(cacheDir, "media"));
    await mediaCache.initialize();
    setMediaCacheForRenderer(mediaCache);
    const renderCache = createRenderCache(cacheDir);
    await renderCache.initialize();
  }

  startWatcher(): void {
    this.watcher?.close();
    this.watcher = null;
    if ((this.options.mode ?? "dev") !== "dev" || !this.options.hmr) return;
    this.watcher = new ProjectWatcher({
      rootDir: this.options.rootDir,
      sourceDir: this.options.config.sourceDir ?? "./src",
      mediaDir: this.options.config.mediaDir ?? "./media",
      entryPath: this.projectSnapshot.entryPath,
      configPath: this.options.configPath,
      additionalFiles: this.graph.allTrackedFiles(),
      onChange: (files) => void this.handleChange(files),
    });
    this.watcher.start();
  }

  private async primeFirstFrame(): Promise<void> {
    const first = this.graph.nodes[0];
    if (first) {
      await this.producePreview(first, 0).catch((error) => {
        process.stderr.write(`preview prime notice: ${String(error)}\n`);
      });
    }
  }

  async handleChange(files: readonly string[]): Promise<void> {
    await handleFileChanges(this.createContext(), files);
  }

  async validate(): Promise<CheckReport> {
    return validateProject(this.createContext());
  }

  getStatus(session?: ClientSession): ServerStatusMessage {
    const mode = session?.effectsMode ?? this.effectsMode;
    return {
      type: "status",
      version: PROTOCOL_VERSION,
      ready: session ? !session.isRendering : true,
      cachedFrames: session ? session.frameCache.size : this.previewLru.size,
      scale: this.scale,
      reducedEffects: mode === "fast" || mode === "off",
      effectsMode: mode,
      playing: session?.transport?.playing ?? false,
      fps: session?.transport?.fps ?? (this.options.config?.video?.fps ?? 30),
      loop: session?.transport?.loop ?? true,
    };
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
    if (typeof scaleOrOptions === "number") {
      return produceServerPreview(this.projectSnapshot, node, frame, {
        scale: scaleOrOptions,
        camera,
        effectsMode: this.effectsMode === "off" ? "off" : "full",
        overrideComposition: this.overrideComposition,
      });
    }
    return produceServerPreview(this.projectSnapshot, node, frame, {
      ...scaleOrOptions,
      overrideComposition: scaleOrOptions.overrideComposition ?? this.overrideComposition,
    });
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
    const session = this.sessions.get(client.id);
    if (!session) return;
    clearSessionTimers(session);
    session.pendingFrame = null;
    session.frameCache.clear();
    session.cacheBytes = 0;
    this.sessions.delete(client.id);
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
    const seq = requestOptions?.requestSeq ?? ((session.requestSeq ?? 0) + 1);
    if ((session.requestSeq ?? 0) < seq) session.requestSeq = seq;
    if (session.isRendering) {
      session.pendingFrame = {
        frame,
        scale: requestedScale ?? session.pendingFrame?.scale,
        generation: session.generation,
        requestSeq: seq,
        interactive: requestOptions?.interactive,
        pass: requestOptions?.pass,
      };
      return;
    }
    void renderFrameForSession(this.createContext(), session, frame, requestedScale, session.generation, {
      ...requestOptions,
      requestSeq: seq,
    });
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
    for (const session of this.sessions.values()) {
      clearSessionTimers(session);
      session.pendingFrame = null;
      session.frameCache.clear();
      session.cacheBytes = 0;
    }
    this.sessions.clear();
    this.watcher?.close();
    this.watcher = null;
    this.hmrEngine.dispose();
    this.hub.closeAll();
    this.previews.clear();
    this.previewLru.clear();
    this.validationCache.clear();
    this.registeredFontMtimes.clear();
    disposeUserModuleCache();
    await new Promise<void>((resolvePromise) => {
      if (!this.server) return resolvePromise();
      this.server.close(() => resolvePromise());
    });
    this.server = null;
  }
}

export { PreviewHost as DevServer };
