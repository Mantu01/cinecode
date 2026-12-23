import { runReport } from "../cli/output/run-report.js";
import type { EffectsPreviewMode } from "../renderer/preview-engine.js";
import type { ResolutionScale } from "../renderer/engine-types.js";
import {
  encodeFrameBinary,
  FRAME_FORMAT_JPEG,
  FRAME_FORMAT_PNG,
  PROTOCOL_VERSION,
  type FramePass,
  type ServerFrameMessage,
} from "./protocol.js";
import type {
  ClientSession,
  FrameRequestOptions,
  PreviewServerContext,
} from "./server-types.js";
import {
  clearSessionTimers,
  createDefaultLayerState,
  createDefaultSession,
  formatFrameCacheKey,
  invalidateSessionNode,
  putSessionFrameCache,
} from "./session-cache.js";

export {
  clearSessionTimers,
  createDefaultLayerState,
  createDefaultSession,
  formatFrameCacheKey,
  invalidateSessionNode,
  putSessionFrameCache,
};

const IDLE_REFINE_DEBOUNCE_MS = 120;
const PREVIEWABLE_KINDS = new Set([
  "image", "scene", "timeline", "video", "text", "shape", "3d", "vector", "document", "data",
]);

function resolveRenderPassPlan(
  context: PreviewServerContext,
  session: ClientSession,
  requestedScale: ResolutionScale | undefined,
  requestOptions: FrameRequestOptions | undefined,
): {
  readonly scale: ResolutionScale;
  readonly effectsMode: EffectsPreviewMode;
  readonly pass: FramePass;
  readonly format: "png" | "jpeg";
  readonly shouldScheduleRefine: boolean;
} {
  const prefMode = session.effectsMode ?? context.effectsMode ?? "auto";
  const isPlaying = session.transport?.playing === true;
  if (requestOptions?.pass === "final") {
    return {
      scale: requestedScale ?? 1,
      effectsMode: prefMode === "off" ? "off" : "full",
      pass: "final",
      format: "png",
      shouldScheduleRefine: false,
    };
  }

  const isDraftTrigger =
    isPlaying ||
    requestOptions?.interactive === true ||
    requestOptions?.pass === "draft" ||
    (requestedScale === undefined && prefMode === "auto");

  if (isDraftTrigger) {
    return {
      scale: requestedScale ?? 0.5,
      effectsMode: prefMode === "off" ? "off" : prefMode === "full" ? "full" : "fast",
      pass: "draft",
      format: "jpeg",
      shouldScheduleRefine: !isPlaying && (requestOptions?.pass !== "draft" || requestOptions?.interactive === true || prefMode === "auto"),
    };
  }

  const scale = requestedScale ?? context.scale;
  const effective = prefMode === "auto" ? "full" : prefMode;
  const pass: FramePass = scale >= 1 && effective !== "fast" ? "final" : "draft";
  return { scale, effectsMode: effective, pass, format: pass === "final" ? "png" : "jpeg", shouldScheduleRefine: false };
}

export async function renderFrameForSession(
  context: PreviewServerContext,
  session: ClientSession,
  frame: number,
  requestedScale?: ResolutionScale,
  generation = session.generation,
  requestOptions?: FrameRequestOptions,
): Promise<void> {
  session.isRendering = true;
  session.currentFrame = frame;
  const node = context.graph.get(session.selectedNodeId) ?? context.graph.nodes[0];
  if (!node) {
    session.isRendering = false;
    return;
  }

  const clientSeq = requestOptions?.requestSeq;
  if (clientSeq !== undefined && (session.requestSeq ?? 0) < clientSeq) {
    session.requestSeq = clientSeq;
  }
  const serverSeq = (session.serverSeq ?? 0) + 1;
  session.serverSeq = serverSeq;
  session.activeRenderAbort?.abort();
  const abortController = new AbortController();
  session.activeRenderAbort = abortController;
  const isSuperseded = (): boolean =>
    context.sessions.get(session.client.id) !== session ||
    abortController.signal.aborted ||
    (clientSeq !== undefined && (session.requestSeq ?? 0) > clientSeq) ||
    (session.serverSeq ?? 0) > serverSeq;
  const started = Date.now();

  try {
    if (context.sessions.get(session.client.id) !== session) return;
    const effectiveKind = node.manifestKind ?? node.kind;
    if (node.kind === "audio" || effectiveKind === "audio") {
      context.send(session.client, {
        type: "audio:info",
        version: PROTOCOL_VERSION,
        node: node.id,
        name: node.name,
        file: node.file,
        audioUrl: `/api/studio/nodes/${encodeURIComponent(node.id)}/audio.wav`,
        waveformUrl: `/api/studio/nodes/${encodeURIComponent(node.id)}/waveform`,
      });
      return;
    }

    if (!PREVIEWABLE_KINDS.has(node.kind)) {
      context.send(session.client, {
        type: "preview:unavailable",
        version: PROTOCOL_VERSION,
        node: node.id,
        kind: node.kind,
        reason: `Node kind '${node.kind}' is not previewable.`,
        metadata: { name: node.name, file: node.file },
      });
      return;
    }

    const plan = resolveRenderPassPlan(context, session, requestedScale, requestOptions);
    clearSessionTimers(session);
    if (plan.shouldScheduleRefine && !session.transport?.playing) {
      session.idleRefineTimer = setTimeout(() => {
        session.idleRefineTimer = null;
        if (session.transport?.playing) return;
        if (context.sessions.get(session.client.id) !== session) return;
        if (session.generation !== generation) return;
        if (clientSeq !== undefined && (session.requestSeq ?? 0) !== clientSeq) return;
        if ((session.serverSeq ?? 0) !== serverSeq) return;
        context.requestFrame(session, frame, 1, { pass: "final", requestSeq: clientSeq });
      }, IDLE_REFINE_DEBOUNCE_MS);
    }

    const hold = session.ephemeralOverrides?.cadenceHold ?? 1;
    const renderFrameIndex = hold > 1 ? Math.floor(frame / hold) * hold : frame;
    const onionSkin = session.ephemeralOverrides?.onionSkin?.enabled ? session.ephemeralOverrides.onionSkin : undefined;
    const onionKey = onionSkin
      ? `${onionSkin.prevFrames ?? 1},${onionSkin.nextFrames ?? 1},${onionSkin.opacity ?? 0.35}`
      : "";
    const seed = session.ephemeralOverrides?.seedOffset ?? 0;
    const rev = context.graphRevision ?? 0;
    const cacheKey = formatFrameCacheKey(node.id, renderFrameIndex, plan.scale, session.camera, plan.effectsMode, plan.pass, session.layerState, {
      format: plan.format,
      revision: rev,
      seed,
      onionKey,
    });
    const cachedEntry = session.frameCache.get(cacheKey);
    if (cachedEntry) {
      session.frameCache.delete(cacheKey);
      session.frameCache.set(cacheKey, cachedEntry);
      if (isSuperseded()) return;
      const fmt = cachedEntry.format ?? plan.format;
      const binFormat = fmt === "jpeg" ? FRAME_FORMAT_JPEG : FRAME_FORMAT_PNG;
      const msg: ServerFrameMessage = {
        type: "frame",
        version: PROTOCOL_VERSION,
        node: node.id,
        frame,
        generation,
        camera: session.camera ? { ...session.camera } : null,
        scale: cachedEntry.scale,
        width: cachedEntry.width,
        height: cachedEntry.height,
        cached: true,
        pass: cachedEntry.pass ?? plan.pass,
        ...(clientSeq !== undefined ? { requestSeq: clientSeq } : {}),
        serverSeq,
        effectsMode: cachedEntry.effectsMode ?? plan.effectsMode,
        format: fmt,
        renderTimeMs: Date.now() - started,
        ...(cachedEntry.profile ? { profile: cachedEntry.profile } : {}),
      };
      context.send(session.client, msg);
      session.client.sendBinary(encodeFrameBinary(frame, cachedEntry.width, cachedEntry.height, binFormat, cachedEntry.buffer, { pass: msg.pass, requestSeq: clientSeq ?? serverSeq }));
      context.emitTerminal?.("render", `${plan.pass} cache hit ${Date.now() - started}ms`);
      return;
    }

    const preview = await context.producePreview(node, renderFrameIndex, {
      scale: plan.scale,
      camera: session.camera,
      effectsMode: plan.effectsMode,
      layerState: session.layerState,
      format: plan.format,
      seed,
      requestSeq: clientSeq ?? serverSeq,
      abortSignal: abortController.signal,
      overrideComposition: context.overrideComposition,
      ...(onionSkin ? { onionSkin } : {}),
    });
    if (isSuperseded()) return;

    const frameIndex = frame;
    const width = preview.width ?? 0;
    const height = preview.height ?? 0;
    const actualFormat = preview.contentType === "image/jpeg" ? "jpeg" : "png";
    const binFormat = actualFormat === "jpeg" ? FRAME_FORMAT_JPEG : FRAME_FORMAT_PNG;
    const elapsed = Date.now() - started;

    putSessionFrameCache(session, cacheKey, {
      buffer: preview.buffer,
      width,
      height,
      frame: frameIndex,
      scale: plan.scale,
      pass: plan.pass,
      effectsMode: plan.effectsMode,
      format: actualFormat,
      renderTimeMs: elapsed,
      ...(preview.profile ? { profile: preview.profile } : {}),
    });

    const msg: ServerFrameMessage = {
      type: "frame",
      version: PROTOCOL_VERSION,
      node: node.id,
      frame: frameIndex,
      generation,
      camera: session.camera ? { ...session.camera } : null,
      scale: plan.scale,
      width,
      height,
      cached: false,
      pass: plan.pass,
      ...(clientSeq !== undefined ? { requestSeq: clientSeq } : {}),
      serverSeq,
      effectsMode: plan.effectsMode,
      format: actualFormat,
      renderTimeMs: elapsed,
      ...(preview.profile ? { profile: preview.profile } : {}),
    };
    context.send(session.client, msg);
    session.client.sendBinary(encodeFrameBinary(frameIndex, width, height, binFormat, preview.buffer, { pass: plan.pass, requestSeq: clientSeq ?? serverSeq }));
    runReport.debug(`[preview] frame ${frameIndex} (${plan.pass}) rendered in ${elapsed}ms (scale: ${plan.scale}, fx: ${plan.effectsMode})`);
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code ?? "CC4001";
    if (code === "CC4003" || abortController.signal.aborted) return;
    context.send(session.client, {
      type: "error",
      version: PROTOCOL_VERSION,
      node: node.id,
      code,
      message: err instanceof Error ? err.message : String(err),
    });
  } finally {
    if (session.activeRenderAbort === abortController) {
      session.activeRenderAbort = null;
    }
    session.isRendering = false;
    if (context.sessions.get(session.client.id) !== session) {
      session.pendingFrame = null;
      clearSessionTimers(session);
    } else {
      const next = session.pendingFrame;
      session.pendingFrame = null;
      if (next) {
        void renderFrameForSession(context, session, next.frame, next.scale, next.generation, {
          interactive: next.interactive,
          pass: next.pass,
          requestSeq: next.requestSeq,
        });
      }
    }
  }
}
