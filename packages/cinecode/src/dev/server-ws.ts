import { timingSafeEqual } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { runReport } from "../cli/output/run-report.js";
import { compileAir, irHash, parseAir } from "../ir/index.js";
import type { EffectsPreviewMode } from "../renderer/preview-engine.js";
import { clampResolutionScale } from "../renderer/scale.js";
import { applyJsonPatch, computeAffectedFrameRanges, invalidateFrameRanges, resolveSafeSourcePath, type JsonPatchOp } from "./ir-session.js";
import {
  MODE_ALLOWLISTS,
  parseClientMessage,
  PROTOCOL_READ_ONLY,
  PROTOCOL_VERSION,
  validateServerMessage,
  type ClientMessage,
  type FramePass,
} from "./protocol.js";
import {
  clearSessionTimers,
  createDefaultLayerState,
  createDefaultSession,
  formatFrameCacheKey,
  invalidateSessionNode,
  putSessionFrameCache,
  renderFrameForSession,
} from "./server-session.js";
import { resolveDevReadOnly } from "./types.js";
import type { ClientSession, MutableLayerState, PreviewServerContext } from "./server-types.js";
import { startStudioExportJob } from "./studio-export.js";
import type { WsClient } from "./transport.js";

export {
  clearSessionTimers,
  createDefaultLayerState,
  formatFrameCacheKey,
  invalidateSessionNode,
  putSessionFrameCache,
  renderFrameForSession,
};

const VALID_EFFECTS_MODES = new Set<string>(["auto", "full", "fast", "off"]);

export function checkValidServerMessage(message: unknown): boolean {
  const issues = validateServerMessage(message);
  if (issues.length === 0) return true;
  runReport.debug(`[preview] invalid server message: ${issues.join("; ")}`);
  return false;
}

function isTokenAuthorized(provided: unknown, expected: string): boolean {
  const providedBuf = typeof provided === "string" ? Buffer.from(provided) : null;
  const expectedBuf = Buffer.from(expected);
  return Boolean(providedBuf && providedBuf.length === expectedBuf.length && timingSafeEqual(providedBuf, expectedBuf));
}

function sendTransportState(context: PreviewServerContext, session: ClientSession): void {
  const t = session.transport ?? { playing: false, fps: 30, loop: true };
  context.send(session.client, {
    type: "transport:state",
    version: PROTOCOL_VERSION,
    playing: t.playing,
    frame: session.currentFrame,
    fps: t.fps,
    loop: t.loop,
  });
}

function sendLayersState(context: PreviewServerContext, session: ClientSession, ls: MutableLayerState): void {
  context.send(session.client, {
    type: "layers:state",
    version: PROTOCOL_VERSION,
    hiddenTrackIds: [...ls.hiddenTrackIds],
    soloTrackIds: [...ls.soloTrackIds],
    mutedTrackIds: [...ls.mutedTrackIds],
    hiddenClipIds: [...ls.hiddenClipIds],
  });
}

function ensureSession(context: PreviewServerContext, client: WsClient): ClientSession {
  let session = context.sessions.get(client.id);
  const fps = context.options.config?.video?.fps ?? 30;
  if (!session) {
    session = createDefaultSession(client, context.graph, context.effectsMode ?? "auto", fps);
    context.sessions.set(client.id, session);
  } else {
    session.layerState ??= createDefaultLayerState();
    session.transport ??= { playing: false, fps, loop: true };
    session.effectsMode ??= context.effectsMode ?? "auto";
  }
  return session;
}

export async function processWsMessage(
  context: PreviewServerContext,
  client: WsClient,
  data: unknown,
): Promise<void> {
  const mode = context.options.mode ?? "preview";
  const effectiveMode = resolveDevReadOnly(context.options) || context.readOnly === true ? "preview" : mode;
  const parsed = parseClientMessage(data, effectiveMode);
  if (!parsed.ok) {
    context.reject(client, parsed.code, parsed.type, parsed.message);
    return;
  }
  const message: ClientMessage = parsed.message;
  const allowlist = MODE_ALLOWLISTS[effectiveMode];
  if (!allowlist.includes(message.type)) {
    context.reject(client, PROTOCOL_READ_ONLY, message.type, `Read-only preview rejects '${message.type}'.`);
    return;
  }

  const session = ensureSession(context, client);

  switch (message.type) {
    case "hello": {
      context.send(client, {
        type: "welcome",
        version: PROTOCOL_VERSION,
        nodes: context.graph.nodes.map((n) => ({
          id: n.id, kind: n.kind, name: n.name,
          ...(n.manifestKind ? { manifestKind: n.manifestKind } : {}),
          ...(n.primaryMode ? { primaryMode: n.primaryMode } : {}),
          ...(n.capabilities ? { capabilities: n.capabilities } : {}),
        })),
        capabilities: context.graph.capabilities,
      });
      context.send(client, context.getStatus(session));
      const overlay = context.hmrEngine?.getActiveOverlay();
      if (overlay) context.send(client, overlay);
      return;
    }
    case "status:request": context.send(client, context.getStatus(session)); return;
    case "ping":
      context.send(client, { type: "pong", version: PROTOCOL_VERSION, timestamp: typeof message.timestamp === "number" ? message.timestamp : Date.now() });
      return;
    case "select": {
      const nodeId = message.node as string;
      if (!context.graph.get(nodeId)) {
        context.reject(client, "CC1014", "select", `Unknown node '${nodeId}'.`);
        return;
      }
      if (session.selectedNodeId !== nodeId) {
        invalidateSessionNode(session, session.selectedNodeId);
        session.selectedNodeId = nodeId;
      }
      session.pendingFrame = null;
      context.requestFrame(session, 0);
      return;
    }
    case "view:set":
    case "camera:zoom":
      invalidateSessionNode(session, session.selectedNodeId);
      session.camera = { ...session.camera, zoom: message.zoom as number };
      context.send(client, { type: "view:ack", version: PROTOCOL_VERSION, state: { ...session.camera } });
      context.requestFrame(session, session.currentFrame, undefined, { interactive: message.interactive !== false });
      return;
    case "camera:orbit":
      invalidateSessionNode(session, session.selectedNodeId);
      session.camera = { ...session.camera, orbit: { theta: message.theta as number, phi: message.phi as number } };
      context.send(client, { type: "view:ack", version: PROTOCOL_VERSION, state: { ...session.camera } });
      context.requestFrame(session, session.currentFrame, undefined, { interactive: message.interactive !== false });
      return;
    case "camera:pan":
      invalidateSessionNode(session, session.selectedNodeId);
      session.camera = { ...session.camera, pan: { x: message.x as number, y: message.y as number } };
      context.send(client, { type: "view:ack", version: PROTOCOL_VERSION, state: { ...session.camera } });
      context.requestFrame(session, session.currentFrame, undefined, { interactive: true });
      return;
    case "camera:preset":
      invalidateSessionNode(session, session.selectedNodeId);
      session.camera = { ...session.camera, presetId: message.presetId as string };
      context.send(client, { type: "view:ack", version: PROTOCOL_VERSION, state: { ...session.camera } });
      context.requestFrame(session, session.currentFrame, undefined, { interactive: false });
      return;
    case "view:reset":
    case "camera:reset":
      invalidateSessionNode(session, session.selectedNodeId);
      session.camera = undefined;
      context.send(client, { type: "view:ack", version: PROTOCOL_VERSION, state: { reset: true } });
      context.requestFrame(session, session.currentFrame, undefined, { interactive: false });
      return;
    case "play": {
      session.transport!.playing = true;
      if (typeof message.fps === "number" && message.fps > 0 && message.fps <= 120) session.transport!.fps = message.fps;
      if (typeof message.loop === "boolean") session.transport!.loop = message.loop;
      if (typeof message.frame === "number") session.currentFrame = Math.max(0, Math.round(message.frame));
      sendTransportState(context, session);
      if (typeof message.frame === "number") context.requestFrame(session, session.currentFrame, undefined, { interactive: true });
      return;
    }
    case "pause": {
      session.transport!.playing = false;
      if (typeof message.frame === "number") session.currentFrame = Math.max(0, Math.round(message.frame));
      sendTransportState(context, session);
      return;
    }
    case "seek": {
      const reqFrame = Math.max(0, Math.round(message.frame as number));
      const reqScale = typeof message.scale === "number" ? clampResolutionScale(message.scale) : undefined;
      session.currentFrame = reqFrame;
      sendTransportState(context, session);
      context.requestFrame(session, reqFrame, reqScale, {
        interactive: message.interactive !== false,
        pass: message.pass === "final" ? "final" : message.pass === "draft" ? "draft" : undefined,
      });
      return;
    }
    case "fps": {
      const fps = message.fps as number;
      if (fps <= 0 || fps > 120) {
        context.reject(client, "CC1012", "fps", "FPS must be between 1 and 120.");
        return;
      }
      session.transport!.fps = fps;
      sendTransportState(context, session);
      return;
    }
    case "loop":
      session.transport!.loop = message.loop as boolean;
      sendTransportState(context, session);
      return;
    case "layer:visibility": {
      const ls = session.layerState!;
      const id = message.targetId as string;
      const set = message.targetKind === "clip" ? ls.hiddenClipIds : ls.hiddenTrackIds;
      if (message.visible === false) set.add(id);
      else set.delete(id);
      invalidateSessionNode(session, session.selectedNodeId);
      sendLayersState(context, session, ls);
      context.requestFrame(session, session.currentFrame, undefined, { interactive: false });
      return;
    }
    case "layer:solo": {
      const ls = session.layerState!;
      const id = message.targetId as string;
      if (message.solo === true) ls.soloTrackIds.add(id);
      else ls.soloTrackIds.delete(id);
      invalidateSessionNode(session, session.selectedNodeId);
      sendLayersState(context, session, ls);
      context.requestFrame(session, session.currentFrame, undefined, { interactive: false });
      return;
    }
    case "layer:mute": {
      const ls = session.layerState!;
      const id = message.targetId as string;
      if (message.muted === true) ls.mutedTrackIds.add(id);
      else ls.mutedTrackIds.delete(id);
      invalidateSessionNode(session, session.selectedNodeId);
      sendLayersState(context, session, ls);
      return;
    }
    case "effects":
    case "effects:mode": {
      const requested = message.mode as string;
      if (!VALID_EFFECTS_MODES.has(requested)) {
        context.reject(client, "CC1014", message.type, `Invalid effects mode '${requested}'. Expected auto, full, fast, or off.`);
        return;
      }
      const nextMode = requested as EffectsPreviewMode;
      session.effectsMode = nextMode;
      if (!context.readOnly) context.setEffectsMode?.(nextMode);
      invalidateSessionNode(session, session.selectedNodeId);
      context.send(client, { type: "effects:ack", version: PROTOCOL_VERSION, mode: nextMode });
      context.requestFrame(session, session.currentFrame, undefined, { pass: nextMode === "fast" ? "draft" : "final" });
      return;
    }
    case "seed": {
      const overrides = (session.ephemeralOverrides ??= {});
      const base = overrides.seedOffset ?? 0;
      const nextSeed = typeof message.seed === "number"
        ? Math.round(message.seed)
        : base + (typeof message.delta === "number" ? Math.round(message.delta) : 1);
      overrides.seedOffset = nextSeed;
      invalidateSessionNode(session, session.selectedNodeId);
      context.send(client, { type: "view:ack", version: PROTOCOL_VERSION, state: { seed: nextSeed } });
      context.requestFrame(session, session.currentFrame, undefined, { interactive: message.interactive === true });
      return;
    }
    case "audio:bus": {
      const overrides = (session.ephemeralOverrides ??= {});
      overrides.audioBus ??= {};
      const bus = message.bus as string;
      if (typeof message.gain === "number") overrides.audioBus[bus] = message.gain;
      else if (typeof message.volume === "number") overrides.audioBus[bus] = message.volume;
      if (typeof message.muted === "boolean") {
        if (message.muted) session.layerState!.mutedTrackIds.add(bus);
        else session.layerState!.mutedTrackIds.delete(bus);
      }
      if (typeof message.solo === "boolean") {
        if (message.solo) session.layerState!.soloTrackIds.add(bus);
        else session.layerState!.soloTrackIds.delete(bus);
      }
      sendLayersState(context, session, session.layerState!);
      context.send(client, { type: "view:ack", version: PROTOCOL_VERSION, state: { audioBus: { ...overrides.audioBus } } });
      return;
    }
    case "preview:frame":
    case "frame/request": {
      const reqFrame = Math.max(0, Math.round(message.frame as number));
      const reqScale = typeof message.scale === "number" ? clampResolutionScale(message.scale) : undefined;
      const pass = message.pass === "final" || message.pass === "draft" ? (message.pass as FramePass) : undefined;
      context.requestFrame(session, reqFrame, reqScale, {
        interactive: typeof message.interactive === "boolean" ? message.interactive : undefined,
        pass,
        requestSeq: typeof message.requestSeq === "number" ? Math.round(message.requestSeq) : undefined,
      });
      return;
    }
    case "ir/get": {
      const air = context.airDocument ?? null;
      context.send(client, { type: "ir:state", version: PROTOCOL_VERSION, air, hash: air ? irHash(air) : "" });
      return;
    }
    case "ir/patch": {
      if (!context.airDocument) {
        context.reject(client, "CC1014", "ir/patch", "No AIR document loaded in this session.");
        return;
      }
      try {
        const patched = applyJsonPatch(context.airDocument, message.patch as readonly JsonPatchOp[]);
        const parsedPatch = parseAir(patched);
        if (!parsedPatch.ok) {
          const first = parsedPatch.errors[0]!;
          context.send(client, { type: "error", code: first.code, message: first.reason, fixHint: first.fixHint, location: { pointer: first.pointer } });
          return;
        }
        const prevComp = context.overrideComposition;
        const nextComp = compileAir(parsedPatch.air);
        context.airDocument = parsedPatch.air;
        context.overrideComposition = nextComp;
        const ranges = prevComp ? computeAffectedFrameRanges(prevComp, nextComp) : "all";
        for (const s of context.sessions.values()) {
          invalidateFrameRanges(s, s.selectedNodeId, ranges);
          context.requestFrame(s, s.currentFrame);
        }
        context.send(client, { type: "ir:patched", version: PROTOCOL_VERSION, hash: irHash(parsedPatch.air) });
      } catch (err: unknown) {
        const e = err as { code?: string; message?: string; fixHint?: string } | null;
        context.send(client, { type: "error", code: e?.code ?? "CC1301", message: e?.message ?? String(err), fixHint: e?.fixHint });
      }
      return;
    }
    case "ir/save": {
      if (!isTokenAuthorized(message.token, context.writeToken)) {
        context.reject(client, "CC6001", "ir/save", "Write operation requires a valid dev server token.");
        return;
      }
      if (!context.airDocument) {
        context.reject(client, "CC1014", "ir/save", "No AIR document loaded in this session.");
        return;
      }
      try {
        const sourceDir = resolve(context.options.rootDir, context.options.config.sourceDir ?? "./src");
        const targetPath = resolveSafeSourcePath(context.options.rootDir, sourceDir, message.path as string | undefined);
        writeFileSync(targetPath, JSON.stringify(context.airDocument, null, 2) + "\n", "utf8");
        context.send(client, { type: "ir:saved", version: PROTOCOL_VERSION, path: targetPath });
      } catch (err: unknown) {
        const e = err as { code?: string; message?: string } | null;
        context.reject(client, e?.code ?? "CC1012", "ir/save", e?.message ?? String(err));
      }
      return;
    }
    case "export/start": {
      if (!isTokenAuthorized(message.token, context.writeToken)) {
        context.reject(client, "CC6001", "export/start", "Export operation requires a valid dev server token.");
        return;
      }
      try {
        const job = startStudioExportJob(context, {
          node: typeof message.node === "string" ? message.node : undefined,
          format: typeof message.format === "string" ? message.format : undefined,
          out: typeof message.out === "string" ? message.out : undefined,
          quality: typeof message.quality === "string" ? message.quality : undefined,
        });
        context.send(client, { type: "export:progress", version: PROTOCOL_VERSION, jobId: job.jobId, current: 0, total: 1 });
      } catch (err: unknown) {
        const e = err as { code?: string; message?: string } | null;
        context.reject(client, e?.code ?? "CC1012", "export/start", e?.message ?? String(err));
      }
      return;
    }
  }
}
