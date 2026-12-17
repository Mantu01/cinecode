import { spawn } from "node:child_process";
import { platform } from "node:os";
import { createTerminalUi, PreviewHost, type DevServerMode } from "../../dev/index.js";
import { DEFAULT_DEV_MEMORY_BUDGET_MB } from "../../dev/memory-cache.js";
import { setHotReload } from "../../loader/index.js";
import { DEFAULT_DEV } from "../../config/defaults.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { isLoopbackHostname } from "../../dev/origin-security.js";
import { runReport } from "../output/run-report.js";
import type { ProjectResolution } from "../../project/resolver.js";

export interface DevCliOptions {
  config?: string;
  root?: string;
  file?: string;
  composition?: string;
  timeline?: string;
  scene?: string;
  effects?: "auto" | "full" | "fast" | "off";
  port?: number;
  host?: string;
  open?: boolean;
  hmr?: boolean;
  noHmr?: boolean;
  allowNetwork?: boolean;
  preview?: boolean;
  readOnly?: boolean;
  readonly?: boolean;
  quiet?: boolean;
  json?: boolean;
  events?: string | boolean;
  noColor?: boolean;
}

export interface DevPreflightContext {
  readonly resolution?: ProjectResolution;
}

function openBrowser(url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  const plat = platform();
  const command = plat === "win32" ? "rundll32.exe" : plat === "darwin" ? "open" : "xdg-open";
  const args = plat === "win32" ? ["url.dll,FileProtocolHandler", url] : [url];
  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
    child.unref();
  // Note: handled: best-effort operation; failure is non-fatal
  } catch {
    // Note: headless environments cannot launch a browser
  }
}

export async function startPreviewHost(
  options: DevCliOptions,
  mode: DevServerMode = "dev",
  preflightCtx?: DevPreflightContext,
): Promise<PreviewHost> {
  const isDev = mode === "dev";
  const readOnly = mode === "preview" || options.readOnly === true || options.readonly === true || options.preview === true;
  const hmrRequested = options.noHmr !== true && options.hmr !== false;
  setHotReload(hmrRequested);

  const resolution = preflightCtx?.resolution;
  const startupError = resolution?.startupError;
  if (!resolution || (!startupError && !resolution.manifest && resolution.compositions.length === 0)) {
    throw createError(ErrorCode.CC1009, {
      path: resolution?.manifestPath ?? options.root ?? ".",
    }, { fixHint: "Run dev/preview through the CLI so the project manifest resolves first." });
  }
  const { config, root, configPath } = resolution;
  const selectedId = resolution.selection.id;
  const overrideComposition = resolution.manifest
    ? undefined
    : (selectedId ? resolution.compositions.find((c) => c.name === selectedId) : undefined) ?? resolution.compositions[0];
  const project = resolution.manifest ?? {
    rootDir: root,
    entryPath: resolution.manifestPath,
    config,
    manifest: {
      timelines: overrideComposition
        ? [{ id: overrideComposition.name, name: overrideComposition.name, file: resolution.manifestPath }]
        : [],
    },
    hasManifest: false,
  };

  const port = options.port ?? config.dev?.port ?? DEFAULT_DEV.port;
  const host = options.host ?? config.dev?.host ?? DEFAULT_DEV.host;
  const hmr = hmrRequested ? (config.dev?.hmr ?? DEFAULT_DEV.hmr) : false;

  const server = new PreviewHost({
    config,
    project,
    rootDir: root,
    port,
    host,
    hmr,
    allowNetwork: options.allowNetwork === true,
    configPath,
    mode,
    readOnly,
    quiet: options.quiet === true,
    json: options.json === true,
    events: Boolean(options.events),
    noColor: options.noColor === true,
    ...(startupError ? { startupError } : {}),
    ...(config.dev?.memoryBudgetMb !== undefined ? { memoryBudgetMb: config.dev.memoryBudgetMb } : {}),
    overrideComposition,
    ...(options.effects !== undefined ? { effectsMode: options.effects } : {}),
    ...(config.dev?.maxHmrRevisions !== undefined ? { maxHmrRevisions: config.dev.maxHmrRevisions } : {}),
  });

  await server.start();

  const canOpen = isLoopbackHostname(host);
  const shouldOpen = isDev ? (options.open ?? config.dev?.open ?? false) : (options.open ?? false);
  if (canOpen && shouldOpen) {
    openBrowser(server.url);
  }

  return server;
}

export async function runPreviewHost(
  options: DevCliOptions,
  mode: DevServerMode = "dev",
  preflightCtx?: DevPreflightContext,
): Promise<void> {
  const startedAt = Date.now();
  const readOnly = mode === "preview" || options.readOnly === true || options.readonly === true || options.preview === true;
  const ui = createTerminalUi({
    mode,
    readOnly,
    quiet: options.quiet === true,
    json: options.json === true,
    events: Boolean(options.events),
    noColor: options.noColor === true,
  });

  const server = await startPreviewHost(options, mode, preflightCtx);
  const resConfig = preflightCtx?.resolution?.config;
  const host = options.host ?? (resConfig?.dev?.host ?? DEFAULT_DEV.host);
  const memoryBudgetMb = resConfig?.dev?.memoryBudgetMb ?? DEFAULT_DEV_MEMORY_BUDGET_MB;
  const firstNode = server.nodes[0];
  const targetSummary = firstNode
    ? `${firstNode.id} (${firstNode.kind}, ${resConfig?.video?.width ?? 1920}x${resConfig?.video?.height ?? 1080} @ ${resConfig?.video?.fps ?? 30}fps)`
    : "Wait-for-Valid (watching for project entry)";

  server.onTerminalEvent = (kind, message, overlay) => {
    if (overlay) ui.logOverlay(overlay);
    else ui.log(kind, message);
  };

  ui.printBanner({
    url: server.url,
    host,
    port: server.port,
    allowNetwork: options.allowNetwork === true,
    targetSummary,
    readyMs: Date.now() - startedAt,
    memoryBudgetMb,
  });

  const initialOverlay = server.hmrEngine.getActiveOverlay();
  if (initialOverlay) {
    ui.logOverlay(initialOverlay);
    ui.log("watch", "Watching for fixes…");
  }

  runReport.result({
    port: server.port,
    host,
    url: server.url,
    pid: process.pid,
  });

  await new Promise<void>((resolvePromise) => {
    let resolved = false;
    let detachShortcuts = (): void => {};
    const shutdown = async (): Promise<void> => {
      if (resolved) return;
      resolved = true;
      detachShortcuts();
      if (!options.quiet && !options.json) {
        ui.log("watch", `Shutting down ${mode} server cleanly…`);
      }
      await server.stop();
      resolvePromise();
    };
    detachShortcuts = ui.attachStdinShortcuts({
      onReload: () => {
        ui.log("hmr", "Manual reload triggered…");
        void server.handleChange([preflightCtx?.resolution?.manifestPath ?? "main.ts"]);
      },
      onOpen: () => {
        if (isLoopbackHostname(host)) openBrowser(server.url);
      },
      onQuit: () => void shutdown(),
    });
    process.once("SIGINT", () => void shutdown());
    process.once("SIGTERM", () => void shutdown());
    if (process.stdin.isTTY) {
      process.stdin.once("end", () => void shutdown());
    }
  });
}

export async function devCommand(
  options: DevCliOptions,
  preflightCtx?: DevPreflightContext,
): Promise<void> {
  const isPreviewFlag = options.preview === true;
  const readOnly = isPreviewFlag || options.readOnly === true || options.readonly === true;
  const mode = isPreviewFlag ? "preview" : "dev";
  await runPreviewHost({ ...options, readOnly }, mode, preflightCtx);
}

export async function previewCommand(
  options: DevCliOptions,
  preflightCtx?: DevPreflightContext,
): Promise<void> {
  await runPreviewHost({ ...options, preview: true, readOnly: true, readonly: true }, "preview", preflightCtx);
}
