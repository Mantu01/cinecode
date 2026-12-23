import { getCachedVirtualMediaDts } from "../../loader/index.js";
import { PROTOCOL_VERSION } from "../protocol.js";
import type { PreviewServerContext } from "../server-types.js";
import type { DevNode } from "../types.js";
import { diagnosticsToErrorOverlay, type ErrorOverlayPayload } from "./overlay.js";
import { buildWelcomePayload, refreshNodesAndBroadcast } from "./session-sync.js";
import type { TypecheckHost } from "./typecheck-host.js";
import type { HmrWorkerHost } from "./worker-host.js";
import type { WorkerSnapshotPayload } from "./worker-types.js";

export function scheduleHmrTypecheck(params: {
  readonly typecheckHost: TypecheckHost;
  readonly context: PreviewServerContext;
  readonly sourceFiles: readonly string[];
  readonly getActiveContext: () => PreviewServerContext | null;
  readonly getActiveOverlay: () => ErrorOverlayPayload | null;
  readonly setActiveOverlay: (overlay: ErrorOverlayPayload) => void;
  readonly clearOverlayIfActive: (context: PreviewServerContext) => void;
}): void {
  params.typecheckHost.scheduleCheck(
    params.context.options.rootDir,
    params.sourceFiles,
    getCachedVirtualMediaDts() ?? undefined,
    ({ diagnostics }) => {
      const activeContext = params.getActiveContext();
      const overlay = params.getActiveOverlay();
      if (!activeContext || (overlay?.source && overlay.source !== "typecheck")) return;
      if (diagnostics.length > 0) {
        const tsOverlay = diagnosticsToErrorOverlay(diagnostics);
        if (tsOverlay) {
          params.setActiveOverlay(tsOverlay);
          activeContext.broadcast(tsOverlay);
          activeContext.emitTerminal?.("type", tsOverlay.message, tsOverlay);
        }
      } else {
        activeContext.emitTerminal?.("type", "typecheck clean");
        if (overlay?.source === "typecheck") {
          params.clearOverlayIfActive(activeContext);
        }
      }
    },
  );
}

export async function executeWorkerHmrChanges(params: {
  readonly workerHost: HmrWorkerHost;
  readonly context: PreviewServerContext;
  readonly files: readonly string[];
  readonly classified: {
    readonly configFiles: readonly string[];
    readonly pluginFiles: readonly string[];
    readonly mediaFiles: readonly string[];
    readonly themeFiles?: readonly string[];
    readonly sourceFiles: readonly string[];
  };
  readonly isDisposed: () => boolean;
  readonly syncHostFromWorker: (context: PreviewServerContext, snap: WorkerSnapshotPayload) => void;
  readonly setActiveOverlay: (overlay: ErrorOverlayPayload) => void;
  readonly getActiveOverlay?: () => ErrorOverlayPayload | null;
  readonly clearOverlayIfActive: (context: PreviewServerContext) => void;
  readonly recordSwap: (context: PreviewServerContext, measuredRssBytes?: number) => Promise<void>;
}): Promise<void> {
  const { workerHost, context, files, classified } = params;
  let snap: WorkerSnapshotPayload;
  try {
    if (classified.configFiles.length > 0) {
      snap = await workerHost.recycle({ configPath: classified.configFiles[0] ?? context.options.configPath });
      if (snap.valid && (classified.pluginFiles.length > 0 || classified.mediaFiles.length > 0 || classified.sourceFiles.length > 0 || (classified.themeFiles?.length ?? 0) > 0)) {
        snap = await workerHost.applyChanges({
          files,
          pluginFiles: classified.pluginFiles,
          mediaFiles: classified.mediaFiles,
          sourceFiles: [...classified.sourceFiles, ...(classified.themeFiles ?? [])],
        });
      }
    } else {
      snap = await workerHost.applyChanges({
        files,
        pluginFiles: classified.pluginFiles,
        mediaFiles: classified.mediaFiles,
        sourceFiles: [...classified.sourceFiles, ...(classified.themeFiles ?? [])],
      });
    }
    if (classified.themeFiles && classified.themeFiles.length > 0 && !params.isDisposed()) {
      context.broadcast({ type: "theme:update", version: PROTOCOL_VERSION, files: classified.themeFiles, at: Date.now() });
    }
  } catch (err) {
    if (params.isDisposed()) return;
    throw err;
  }
  if (params.isDisposed()) return;

  params.syncHostFromWorker(context, snap);
  if (!snap.valid && snap.overlay) {
    params.setActiveOverlay(snap.overlay);
    context.emitTerminal?.("error", snap.overlay.message, snap.overlay);
    context.broadcast(snap.overlay);
    context.broadcast({
      type: "error",
      version: PROTOCOL_VERSION,
      code: snap.overlay.code,
      message: snap.overlay.message,
      fixHint: snap.overlay.fixHint,
      location: snap.overlay.location,
    });
    return;
  }

  for (const pluginId of snap.reloadedPlugins) {
    context.broadcast({ type: "plugin:reloaded", version: PROTOCOL_VERSION, pluginId });
  }
  // Note: preserve active typecheck errors when HMR completes
  if (params.getActiveOverlay?.()?.source !== "typecheck") {
    params.clearOverlayIfActive(context);
  }
  context.startWatcher();
  const themeOnly = (classified.themeFiles?.length ?? 0) > 0 && classified.configFiles.length === 0 && classified.sourceFiles.length === 0 && classified.mediaFiles.length === 0;
  if (!themeOnly) {
    const affectedNodes = snap.affectedNodeIds
      .map((id) => context.graph.get(id))
      .filter((n): n is DevNode => n !== undefined);
    refreshNodesAndBroadcast(context, affectedNodes.length > 0 ? affectedNodes : context.graph.nodes);
    if (classified.configFiles.length > 0 || classified.sourceFiles.length > 0 || classified.mediaFiles.length > 0) {
      context.broadcast(buildWelcomePayload(context.graph));
    }
  }
  await params.recordSwap(context, snap.rssBytes);
}
