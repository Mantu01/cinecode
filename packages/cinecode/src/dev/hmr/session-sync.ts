import { existsSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { createProjectResolver, type ProjectResolution } from "../../cli/resolve/project-resolver.js";
import type { CinecodeConfig, Composition } from "../../core/types/index.js";
import type { AirDocument } from "../../ir/schema.js";
import { buildVirtualMediaDts, disposeUserModuleCache, VIRTUAL_MEDIA_URL } from "../../loader/index.js";
import type { ManifestProject } from "../../manifest/index.js";
import { clearCanvasModuleCache } from "../../renderer/clip-canvas.js";
import { evictRenderedMediaForFile } from "../../renderer/video-cache.js";
import { ModuleGraph } from "../module-graph.js";
import { PROTOCOL_VERSION } from "../protocol.js";
import type { PreviewServerContext } from "../server-types.js";
import { invalidateSessionNode } from "../server-ws.js";
import type { DevNode } from "../types.js";
import { invalidateTransitiveGraph } from "./graph.js";
import { toErrorOverlay, type ErrorOverlayPayload } from "./overlay.js";

export interface HmrSnapshot {
  readonly rootDir: string;
  readonly config: CinecodeConfig;
  readonly configPath: string;
  readonly project: ManifestProject;
  readonly overrideComposition?: Composition;
  readonly airDocument?: AirDocument;
}

export function syncHmrSnapshotContext(
  context: PreviewServerContext,
  snapshot: HmrSnapshot,
  compositions: Map<string, Composition>,
): HmrSnapshot {
  context.setOptions({
    ...context.options,
    rootDir: snapshot.rootDir,
    config: snapshot.config,
    configPath: snapshot.configPath,
    project: snapshot.project,
  });
  context.setProjectSnapshot(snapshot.project);
  context.setOverrideComposition?.(snapshot.overrideComposition);
  context.graph = new ModuleGraph(snapshot.project, snapshot.rootDir, compositions);
  return snapshot;
}

export async function resolveFreshProject(
  context: PreviewServerContext,
  overrideConfigPath?: string,
): Promise<ProjectResolution> {
  const isStandaloneFile = context.options.configPath === "" && !context.projectSnapshot.hasManifest;
  const resolver = createProjectResolver({
    root: context.options.rootDir,
    config: overrideConfigPath ?? (context.options.configPath || undefined),
    ...(isStandaloneFile ? { file: context.projectSnapshot.entryPath } : {}),
    fresh: true,
    readOnly: context.readOnly,
  });
  return resolver.resolve();
}

export function fallbackManifestFromCompositions(
  context: PreviewServerContext,
  entryPath: string,
  compositions: readonly Composition[],
): ManifestProject {
  const comp = compositions[0];
  return {
    rootDir: context.options.rootDir,
    entryPath,
    config: context.options.config,
    manifest: { timelines: comp ? [{ id: comp.name, name: comp.name, file: entryPath }] : [] },
    hasManifest: false,
  };
}

export function buildCompositionMap(
  project: ManifestProject,
  compositions: readonly Composition[],
): Map<string, Composition> {
  const map = new Map<string, Composition>();
  for (const comp of compositions) map.set(comp.name, comp);
  const timelines = project.manifest.timelines ?? [];
  for (let i = 0; i < timelines.length; i += 1) {
    if (compositions[i] && !map.has(timelines[i]!.id)) map.set(timelines[i]!.id, compositions[i]!);
  }
  return map;
}

export function clearAllPreviewCaches(context: PreviewServerContext): void {
  context.previews.clear();
  context.previewLru.clear();
  context.validationCache.clear();
  for (const session of context.sessions.values()) {
    session.frameCache.clear();
    session.cacheBytes = 0;
  }
}

export function refreshAllSessions(context: PreviewServerContext): void {
  clearAllPreviewCaches(context);
  for (const session of context.sessions.values()) context.requestFrame(session, session.currentFrame);
}

export function refreshNodesAndBroadcast(
  context: PreviewServerContext,
  nodesToRefresh: readonly DevNode[],
): void {
  for (const session of context.sessions.values()) {
    for (const node of nodesToRefresh) invalidateSessionNode(session, node.id);
    if (nodesToRefresh.some((n) => n.id === session.selectedNodeId)) {
      for (const key of [...context.previewLru.keys()]) {
        if (key.startsWith(`${session.selectedNodeId}:`)) context.previewLru.delete(key);
      }
      context.requestFrame(session, session.currentFrame);
    }
  }
  for (const node of nodesToRefresh) {
    const prev = context.previews.get(node.id);
    const version = (prev?.version ?? 0) + 1;
    if (prev && prev.buffer.length > 0) {
      context.previews.set(node.id, { ...prev, version });
    }
    context.broadcast({ type: "update", node: node.id, url: `/preview/${encodeURIComponent(node.id)}?v=${version}`, at: Date.now() });
  }
}

export function buildWelcomePayload(graph: ModuleGraph): Record<string, unknown> {
  return {
    type: "welcome",
    version: PROTOCOL_VERSION,
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      kind: n.kind,
      name: n.name,
      ...(n.manifestKind ? { manifestKind: n.manifestKind } : {}),
      ...(n.primaryMode ? { primaryMode: n.primaryMode } : {}),
      ...(n.capabilities ? { capabilities: n.capabilities } : {}),
    })),
    capabilities: graph.capabilities,
    ...(graph.characters.length > 0 ? { characters: graph.characters } : {}),
    ...(graph.motions.length > 0 ? { motions: graph.motions } : {}),
  };
}

export function emitHmrOverlay(
  context: PreviewServerContext,
  error: unknown,
  fallbackFile?: string,
): ErrorOverlayPayload {
  const overlay = toErrorOverlay(error, fallbackFile);
  context.broadcast(overlay);
  context.broadcast({
    type: "error",
    version: PROTOCOL_VERSION,
    code: overlay.code,
    message: overlay.message,
    fixHint: overlay.fixHint,
    location: overlay.location,
  });
  return overlay;
}

export async function applyConfigReload(
  context: PreviewServerContext,
  configFiles: readonly string[],
): Promise<HmrSnapshot> {
  disposeUserModuleCache();
  clearCanvasModuleCache();
  context.validationCache.clear();
  const targets = context.projectSnapshot.entryPath ? [...configFiles, context.projectSnapshot.entryPath] : [...configFiles];
  invalidateTransitiveGraph(targets, context.graph, context.options.rootDir);

  const resolution = await resolveFreshProject(context, configFiles[0]);
  const compositions = await resolution.all();
  const project = resolution.manifest ?? fallbackManifestFromCompositions(context, resolution.manifestPath, compositions);
  const overrideComp = resolution.manifest ? undefined : (compositions[0] ?? context.overrideComposition);
  const compMap = buildCompositionMap(project, compositions);

  const snapshot: HmrSnapshot = {
    rootDir: resolution.root,
    config: resolution.config,
    configPath: resolution.configPath,
    project,
    overrideComposition: overrideComp,
    airDocument: context.airDocument,
  };
  syncHmrSnapshotContext(context, snapshot, compMap);
  await context.rebuildCaches();
  clearAllPreviewCaches(context);

  for (const session of context.sessions.values()) {
    if (!context.graph.get(session.selectedNodeId)) {
      session.selectedNodeId = context.graph.nodes[0]?.id ?? "";
      session.currentFrame = 0;
    }
    session.pendingFrame = null;
    context.requestFrame(session, session.currentFrame);
  }
  context.broadcast(buildWelcomePayload(context.graph));
  return snapshot;
}

export async function applyMediaReload(
  context: PreviewServerContext,
  mediaFiles: readonly string[],
): Promise<{ readonly sourceImporters: readonly string[] }> {
  const mediaDir = resolve(context.options.rootDir, context.options.config.mediaDir ?? "./media");
  buildVirtualMediaDts(mediaDir);

  const inv = invalidateTransitiveGraph([VIRTUAL_MEDIA_URL], context.graph, context.options.rootDir);
  const sourceImporters = inv.invalidatedFiles.filter((f) => f !== VIRTUAL_MEDIA_URL);
  if (sourceImporters.length > 0) return { sourceImporters };

  const affectedNodeIds = new Set<string>();
  for (const mediaFile of mediaFiles) {
    await evictRenderedMediaForFile(mediaFile);
    for (const id of context.graph.nodesUsingMedia(mediaFile)) affectedNodeIds.add(id);
    const mediaBase = basename(mediaFile);
    for (const node of context.graph.nodes) {
      try {
        if (existsSync(node.file) && readFileSync(node.file, "utf-8").includes(mediaBase)) affectedNodeIds.add(node.id);
      // Note: handled: best-effort media reference scan
      } catch {
        // Note: unreadable file ignored
      }
    }
  }
  for (const key of [...context.previewLru.keys()]) {
    for (const nid of affectedNodeIds) if (key.startsWith(`${nid}:`)) context.previewLru.delete(key);
  }
  for (const session of context.sessions.values()) {
    for (const nid of affectedNodeIds) invalidateSessionNode(session, nid);
    if (affectedNodeIds.has(session.selectedNodeId)) context.requestFrame(session, session.currentFrame);
  }
  await context.validate();
  return { sourceImporters };
}
