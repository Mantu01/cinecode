import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { createProjectResolver } from "../project/resolver.js";
import { runCheck, type CheckReport } from "../project/check.js";
import { isInsideDir, recordPendingImportWaiter, resolveProjectRelativePath } from "../loader/index.js";
import { createMediaCache } from "../media/cache.js";
import { createRenderCache } from "../pipeline/cache.js";
import { setMediaCacheForRenderer } from "../renderer/engine.js";
import { evictOldest } from "../renderer/pool.js";
import { PreviewEngine } from "../renderer/preview-engine.js";
import { extractAstModuleDependencies } from "./ast-deps.js";
import { HmrEngine } from "./hmr/engine.js";
import type { MemoryCacheBackend } from "./memory-cache.js";
import { PROTOCOL_VERSION, type ServerStatusMessage } from "./protocol.js";
import type { ClientSession, PreviewServerContext } from "./server-types.js";
import type { DevServerOptions } from "./types.js";
import type { EffectsPreviewMode } from "../renderer/preview-engine.js";
import type { ResolutionScale } from "../renderer/engine-types.js";
import { clearSessionTimers, createDefaultSession } from "./session-cache.js";
import { buildWelcomePayload } from "./hmr/session-sync.js";
import type { ErrorOverlayPayload } from "./hmr/overlay.js";
import type { WebSocketHub, WsClient } from "./transport.js";
import type { ModuleGraph } from "./module-graph.js";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { ProjectWatcher } from "./watcher.js";
import { loadCinecodeIgnore, type CinecodeIgnore } from "../config/ignore.js";

/** Handles incoming WebSocket upgrade requests and initializes client session state. */
export function handleHostUpgrade(params: {
  readonly request: IncomingMessage;
  readonly socket: Duplex;
  readonly head: Buffer;
  readonly hub: WebSocketHub;
  readonly graph: ModuleGraph;
  readonly sessions: Map<number, ClientSession>;
  readonly effectsMode: EffectsPreviewMode;
  readonly fps: number;
  readonly activeOverlay: ErrorOverlayPayload | null;
  readonly getStatus: (session?: ClientSession) => ServerStatusMessage;
  readonly send: (client: WsClient, message: unknown) => void;
}): void {
  const url = params.request.url ?? "";
  if (!url.startsWith("/ws") && !url.startsWith("/hmr") && !url.startsWith("/preview-stream")) {
    params.socket.destroy();
    return;
  }
  try {
    const client = params.hub.handleUpgrade(params.request, params.socket, params.head);
    const session = createDefaultSession(client, params.graph, params.effectsMode, params.fps);
    params.sessions.set(client.id, session);
    params.send(client, buildWelcomePayload(params.graph));
    params.send(client, params.getStatus(session));
    if (params.activeOverlay) params.send(client, params.activeOverlay);
  } catch {
    // Note: reject invalid Origin/Host/WS upgrades without crashing dev host
    if (!params.socket.destroyed) params.socket.destroy();
  }
}

/** Builds a protocol status frame for a connected client session. */
export function buildHostStatusMessage(
  session: ClientSession | undefined,
  defaultEffectsMode: EffectsPreviewMode,
  scale: ResolutionScale,
  cachedCount: number,
  defaultFps: number,
): ServerStatusMessage {
  const mode = session?.effectsMode ?? defaultEffectsMode;
  return {
    type: "status",
    version: PROTOCOL_VERSION,
    ready: session ? !session.isRendering : true,
    cachedFrames: cachedCount,
    scale,
    reducedEffects: mode === "fast" || mode === "off",
    effectsMode: mode,
    playing: session?.transport?.playing ?? false,
    fps: session?.transport?.fps ?? defaultFps,
    loop: session?.transport?.loop ?? true,
  };
}

/** Disposes timers, active abort handles, and frame caches for a disconnected session. */
export function clearAndDropHostSession(sessions: Map<number, ClientSession>, clientId: number): void {
  const session = sessions.get(clientId);
  if (!session) return;
  clearSessionTimers(session);
  session.activeRenderAbort?.abort();
  session.activeRenderAbort = null;
  session.pendingFrame = null;
  session.frameCache.clear();
  session.cacheBytes = 0;
  sessions.delete(clientId);
}

/** Disposes and empties all pooled in-process PreviewEngine instances. */
export function disposePooledEngines(
  pooled: Map<string, { readonly revision: number; readonly engine: PreviewEngine }>,
  onlyRevisionDifferentFrom?: number,
): void {
  for (const [key, entry] of pooled.entries()) {
    if (onlyRevisionDifferentFrom === undefined || entry.revision !== onlyRevisionDifferentFrom) {
      entry.engine.dispose();
      pooled.delete(key);
    }
  }
}

/** Scans initial project entry/source files via AST to register missing-import waiters on startup. */
function collectSourceFiles(
  rootDir: string,
  dir: string,
  ignore: CinecodeIgnore,
  out: string[],
  depth = 0,
): void {
  if (depth > 12) return;
  let entries: import("node:fs").Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (ignore.shouldIgnore(relative(rootDir, full).replaceAll("\\", "/"), entry.isDirectory())) continue;
    if (entry.isDirectory()) {
      collectSourceFiles(rootDir, full, ignore, out, depth + 1);
    } else if (/\.(?:ts|tsx|mts|cts|js|mjs)$/i.test(entry.name)) {
      out.push(full);
    }
  }
}

/** Pre-registers missing relative imports across the whole source tree so creating the file recovers the graph. */
export function registerStartupMissingImports(rootDir: string, entryPath?: string, sourceDirRel = "./src"): void {
  const candidates: string[] = [];
  if (entryPath && existsSync(entryPath)) candidates.push(resolve(rootDir, entryPath));
  const sourceDir = resolve(rootDir, sourceDirRel);
  if (existsSync(sourceDir)) {
    collectSourceFiles(rootDir, sourceDir, loadCinecodeIgnore(rootDir), candidates);
  }
  for (const file of candidates) {
    try {
      const deps = extractAstModuleDependencies(file, readFileSync(file, "utf8"), rootDir);
      for (const spec of deps.specifiers) {
        if (!spec.startsWith("./") && !spec.startsWith("../")) continue;
        const resolved = resolveProjectRelativePath(file, spec);
        if (!resolved || !isInsideDir(rootDir, resolved)) recordPendingImportWaiter(file, spec);
      }
    } catch {
      // Note: handled: best-effort missing import pre-registration
    }
  }
}

/** Creates and starts the filesystem watcher for PreviewHost. */
export function createHostWatcher(
  options: DevServerOptions,
  entryPath: string,
  additionalFiles: readonly string[],
  onChange: (files: readonly string[]) => void,
  onFallback: (reason: string) => void,
): ProjectWatcher {
  const themeFile = resolve(options.rootDir, options.config.theme ?? "./cinecode.theme.ts");
  const extraFiles = [...new Set([...additionalFiles, themeFile])];
  const watcher = new ProjectWatcher({
    rootDir: options.rootDir,
    sourceDir: options.config.sourceDir ?? "./src",
    mediaDir: options.config.mediaDir ?? "./media",
    entryPath,
    configPath: options.configPath,
    additionalFiles: extraFiles,
    onChange,
    onFallback,
  });
  watcher.start();
  return watcher;
}

export function computeValidationKey(context: PreviewServerContext): string {
  const hash = createHash("sha256");
  const themeFile = resolve(context.options.rootDir, context.options.config.theme ?? "./cinecode.theme.ts");
  const files = new Set([context.options.configPath, themeFile, ...context.graph.allTrackedFiles()].filter(Boolean));
  for (const file of files) {
    hash.update(file);
    try {
      hash.update(readFileSync(file));
    } catch {
      hash.update("missing");
    }
  }
  const mediaRoot = resolve(context.options.rootDir, context.options.config.mediaDir ?? "./media");
  try {
    for (const entry of readdirSync(mediaRoot, { recursive: true }).map(String).sort()) {
      const full = resolve(mediaRoot, entry);
      try {
        const stat = statSync(full);
        if (stat.isFile()) hash.update(`${entry}:${stat.size}:${stat.mtimeMs}`);
      // Note: handled: best-effort operation; failure is non-fatal
      } catch {
        // Note: media entry disappeared during the scan
      }
    }
  // Note: handled: best-effort operation; failure is non-fatal
  } catch {
    // Note: media directory may not exist yet
  }
  return hash.digest("hex");
}

export async function validateProject(context: PreviewServerContext): Promise<CheckReport> {
  const key = computeValidationKey(context);
  const cached = context.validationCache.get(key);
  if (cached) {
    context.validationCache.delete(key);
    context.validationCache.set(key, cached);
    context.broadcast({ type: "validation", version: PROTOCOL_VERSION, report: cached });
    return cached;
  }

  let report: CheckReport;
  try {
    const resolver = createProjectResolver({
      root: context.options.rootDir,
      config: context.options.configPath,
      fresh: true,
      readOnly: context.readOnly,
    });
    report = await runCheck(await resolver.resolve());
  } catch (err: unknown) {
    const e = err as { code?: string; message?: string; location?: { file?: string }; fixHint?: string } | null;
    report = {
      ok: false,
      errors: [
        {
          code: e?.code ?? "CC1009",
          message: e?.message ?? String(err),
          file: e?.location?.file ?? context.options.project.entryPath,
          fixHint: e?.fixHint,
          severity: "error",
          category: "config",
        },
      ],
      warnings: [],
      notes: [],
      categories: {
        config: { errors: 1, warnings: 0 },
        authoring: { errors: 0, warnings: 0 },
        media: { errors: 0, warnings: 0 },
        fonts: { errors: 0, warnings: 0 },
        determinism: { errors: 0, warnings: 0 },
      },
    };
  }

  context.validationCache.set(key, report);
  evictOldest(context.validationCache, 32);

  context.broadcast({ type: "validation", version: PROTOCOL_VERSION, report });
  if (!report.ok && report.errors.length > 0) {
    const first = report.errors[0]!;
    context.broadcast({
      type: "error",
      version: PROTOCOL_VERSION,
      code: first.code,
      message: first.message,
      fixHint: first.fixHint,
      location: { file: first.file, line: first.line, column: first.column },
    });
  }
  return report;
}

export async function rebuildHostCaches(options: DevServerOptions, readOnly: boolean, memoryCache: MemoryCacheBackend): Promise<void> {
  if (readOnly) {
    await memoryCache.initialize();
    setMediaCacheForRenderer(memoryCache as unknown as ReturnType<typeof createMediaCache>);
    return;
  }
  const cacheDir = resolve(options.rootDir, options.config.cacheDir ?? ".cinecode/cache");
  const mediaCache = createMediaCache(join(cacheDir, "media"));
  await mediaCache.initialize();
  setMediaCacheForRenderer(mediaCache);
  const renderCache = createRenderCache(cacheDir);
  await renderCache.initialize();
}

export async function handleFileChanges(
  context: PreviewServerContext,
  files: readonly string[],
): Promise<void> {
  const engine = context.hmrEngine ?? new HmrEngine({
    rootDir: context.options.rootDir,
    config: context.options.config,
    configPath: context.options.configPath,
    project: context.projectSnapshot,
    overrideComposition: context.overrideComposition,
    airDocument: context.airDocument,
  });
  await engine.handleChanges(context, files);
}
