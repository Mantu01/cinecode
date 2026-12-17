import { createError, ErrorCode } from "../errors/index.js";
import { initCanvasBackend } from "./text/bundled-fonts.js";
import type { ComponentRegistry } from "../core/define/component-registry.js";
import { ImageData, type Canvas } from "@napi-rs/canvas";
import type { Composition, VisualClip } from "../core/types/index.js";
import type { Rgba, Gradient } from "./color/index.js";
import { compositionConversion, frameToSeconds } from "../core/time/index.js";
import { validateComposition, compositionValidationError } from "../core/validation/index.js";
import { buildCompositionIndex, getActiveClipsAtFrame, getCompositionIndex } from "./composition-index.js";
import { emitExplainPlan, planFrameClips, renderLayerClip, shouldExplainPlan } from "./plan.js";
import { computeFrameSignature, renderStaticDirectClip, tryReuseFrameSurface } from "./static-cache.js";
import { preflightText } from "./text/preflight.js";
import { createContext, paintBackground } from "./composite/engine.js";
import { ditherUint8, readNormalizedPixels, resolveDitherMode } from "../effects/kernels/dither.js";
import { activeRuntime, type RenderRuntime } from "./runtime.js";
import { computeDirtyRect, isFullFrameRect, rectArea, rectsOverlap, type Rect } from "./layout/engine.js";
import { clampResolutionScale } from "./engine-types.js";
import { type RenderSession, createSession, getFallbackSession, getLiveSessionCount, resetLiveSessionCount } from "./session.js";
import { rendererStats } from "./pool.js";
import { type RenderContext, type RenderResult, type RenderFrameOptions, type VideoFrameRef, REJECTED_CLIP_TYPES, SUPPORTED_VISUAL_CLIP_TYPES } from "./engine-types.js";
import { corePaintToRenderer, isIncrementallySafe, clipScreenRect, hasSubtitleTracks } from "./shapes-render.js";
import { applySkybox } from "./clip-3d.js";
import { drawClip, clipCoverageIssues } from "./clip-dispatch.js";
import { applyPostProcessing } from "./clip-effects.js";
import { renderSubtitleTracks } from "./clip-text.js";
import { splitScreen as renderSplitScreenImpl } from "./split-screen.js";
import { needsHierarchicalTrackPass, renderTrackHierarchy } from "./track-hierarchy.js";
import { resolveFrameCamera2D } from "./camera-2d.js";
import { applyMatrixToContext } from "./transform-matrix.js";
import { setDisableLocalVideoDecode, setMediaCacheForRenderer, hasVideoFrameCached, storeRemoteVideoFrame, getMediaCacheForRenderer, videoFrameRefsFor, primeVideoFramesForRange } from "./video-cache.js";

const DIRTY_RECT_AREA_LIMIT = 0.6;
const previewValidatedCache = new WeakMap<RenderSession, WeakSet<object>>();

function ensurePreviewValidated(composition: Composition, session: RenderSession, componentRegistry?: ComponentRegistry): void {
  let seen = previewValidatedCache.get(session);
  if (!seen) {
    seen = new WeakSet();
    previewValidatedCache.set(session, seen);
  }
  const key = composition as unknown as object;
  if (seen.has(key)) return;
  const validation = validateComposition(composition, { componentRegistry });
  if (!validation.valid) throw compositionValidationError(validation);
  preflightText(composition);
  seen.add(key);
}

export {
  rendererStats, createSession, getLiveSessionCount, resetLiveSessionCount,
  compositionConversion, setDisableLocalVideoDecode, setMediaCacheForRenderer,
  hasVideoFrameCached, storeRemoteVideoFrame, getMediaCacheForRenderer,
  videoFrameRefsFor, primeVideoFramesForRange, clipCoverageIssues,
  buildCompositionIndex, getCompositionIndex,
  REJECTED_CLIP_TYPES, SUPPORTED_VISUAL_CLIP_TYPES,
};

export type { RenderSession, RenderContext, RenderResult, RenderFrameOptions, VideoFrameRef };
export type RenderSessionState = RenderSession;

export function clearRenderCache(session?: RenderSession): void {
  if (session) {
    session.dispose();
  } else {
    getFallbackSession().dispose();
  }
}

export async function renderFrame(
  composition: Composition,
  frame: number,
  seed: number,
  options: RenderFrameOptions = {},
): Promise<RenderResult> {
  initCanvasBackend();
  const session = options.session ?? getFallbackSession();
  if (!options.skipValidation) {
    if (options.previewMode) {
      ensurePreviewValidated(composition, session, options.componentRegistry);
    } else {
      const validation = validateComposition(composition, { componentRegistry: options.componentRegistry });
      if (!validation.valid) throw compositionValidationError(validation);
      preflightText(composition);
    }
  }
  const scale =
    options.resolutionScale === undefined ? 1 : clampResolutionScale(options.resolutionScale);
  return renderCompositionFrame(
    composition, frame, seed, options.runtime ?? activeRuntime(),
    session, options.alpha === true, options.planner, options.explainPlan, options.cache, scale,
    options.motionBlur, options.previewMode, options.precision, options.dither, options.bitDepth, options.profiler,
    options.componentRegistry, options.rootDir, options.mediaDir,
  );
}

export async function renderCompositionFrame(
  composition: Composition, frame: number, seed: number, runtime: RenderRuntime,
  session?: RenderSession, alpha = false, planner?: "direct" | "legacy", explainPlan?: boolean,
  cache?: RenderFrameOptions["cache"], resolutionScale = 1, motionBlur?: RenderFrameOptions["motionBlur"],
  previewMode?: boolean, precision?: RenderFrameOptions["precision"], dither?: RenderFrameOptions["dither"],
  bitDepth?: RenderFrameOptions["bitDepth"], profiler?: RenderFrameOptions["profiler"],
  componentRegistry?: ComponentRegistry,
  rootDir?: string,
  mediaDir?: string,
): Promise<RenderResult> {
  initCanvasBackend();
  const s = session ?? getFallbackSession();
  s.clearTempCanvases();
  const conversion = compositionConversion(composition);
  const rootSpeed = composition.rootTimeline?.speed ?? 1;
  const rootOffset = typeof composition.rootTimeline?.offset === "number"
    ? composition.rootTimeline.offset
    : typeof composition.rootTimeline?.offset === "string"
      ? parseFloat(composition.rootTimeline.offset) || 0
      : 0;
  const time = frameToSeconds(frame, conversion) * rootSpeed + rootOffset;
  const backgroundPaint = corePaintToRenderer(composition.background, s);
  let backgroundForContext: string | Rgba | Gradient = "#000000";
  if (typeof backgroundPaint === "string") {
    backgroundForContext = backgroundPaint;
  } else if (backgroundPaint && "r" in backgroundPaint) {
    backgroundForContext = backgroundPaint;
  } else if (backgroundPaint && typeof backgroundPaint === "object" && "stops" in backgroundPaint) {
    backgroundForContext = backgroundPaint as Gradient;
  }
  // Note: a non-alpha output cannot carry an explicit transparent background, so flatten to black
  const flatten = !alpha;
  const background = flatten && backgroundForContext === "transparent" ? "#000000" : backgroundForContext;
  const context: RenderContext = {
    composition,
    conversion,
    frame,
    time,
    seed,
    width: composition.width,
    height: composition.height,
    background,
    flatten,
    runtime, session: s, planner, explainPlan, resolutionScale, cache, motionBlur, previewMode, precision, dither, bitDepth, profiler, componentRegistry,
    rootDir: rootDir ?? s.rootDir,
    mediaDir: mediaDir ?? s.mediaDir,
  };
  if (composition.splitScreen) {
    return splitScreen(composition, context, seed);
  }
  return renderStandardFrame(composition, context, seed, s);
}

export async function splitScreen(
  composition: Composition,
  context: RenderContext,
  seed: number,
): Promise<RenderResult> {
  return renderSplitScreenImpl(composition, context, seed, renderStandardFrame);
}

export async function renderStandardFrame(
  composition: Composition,
  context: RenderContext,
  seed: number,
  session?: RenderSession,
): Promise<RenderResult> {
  const frame = context.frame;
  const scale = context.resolutionScale ?? 1;
  const physW = Math.max(1, Math.round(composition.width * scale));
  const physH = Math.max(1, Math.round(composition.height * scale));
  const index = getCompositionIndex(composition, context.session);
  const s = session ?? context.session;
  const frameT0 = context.profiler ? performance.now() : 0;

  const highPrecision = context.precision === "high" || context.bitDepth === 10;
  const targetCanvas = highPrecision ? s.hotBuffers.getPrecisionCanvas(physW, physH) : s.getRenderTarget(physW, physH);
  const targetCtx = createContext(targetCanvas, highPrecision ? "float16" : "unorm8");

  const activeClips = getActiveClipsAtFrame(index, frame);
  const boundsContext = {
    width: composition.width,
    height: composition.height,
    frame,
    time: context.time,
    session: s,
    composition,
    componentRegistry: context.componentRegistry,
  };
  const screenRects = activeClips.map((clip) => clipScreenRect(clip, boundsContext));
  const screenRectMap = new Map<VisualClip, Rect | null>();
  for (let i = 0; i < activeClips.length; i++) {
    screenRectMap.set(activeClips[i]!, screenRects[i] ?? null);
  }
  const boundsKnown = screenRects.every((rect) => rect !== null);
  const currentRects = boundsKnown ? (screenRects as Rect[]) : [];

  const planned = planFrameClips(
    activeClips,
    index.trackByClip,
    composition.rootTimeline.tracks,
    context,
    context.planner ?? "direct",
    index.allVisualClips,
  );
  if (shouldExplainPlan(context)) emitExplainPlan(frame, planned);

  const effectCount =
    activeClips.reduce((n, c) => n + (c.effects?.length ?? 0), 0) +
    (composition.postProcessing?.effects?.length ?? 0);
  const ditherMode = resolveDitherMode(context.dither, context.precision ?? "standard", effectCount);
  const hierarchical = needsHierarchicalTrackPass(composition);
  const canReuseFrame =
    !hierarchical &&
    context.planner !== "legacy" &&
    context.cache?.frameReuse !== false &&
    !composition.splitScreen &&
    !highPrecision &&
    ditherMode === "off";
  const frameSignature = canReuseFrame ? computeFrameSignature(composition, planned, context, seed) : null;
  const reusedResult = tryReuseFrameSurface(s, composition, frame, targetCanvas, frameSignature, currentRects, context.time);
  if (reusedResult) return context.profiler ? { ...reusedResult, profile: context.profiler.finalize(performance.now() - frameT0, true) } : reusedResult;

  const previousSurface = s.lastFrameSurface ?? null;
  const motionBlurPossible =
    !context.previewMode &&
    ((context.motionBlur !== undefined && context.motionBlur !== "off") ||
      activeClips.some((c) => c.motionBlur === true));
  const activeCam = resolveFrameCamera2D(composition, frame, seed, context.conversion);
  const incrementalAllowed =
    !hierarchical &&
    activeCam === null &&
    scale === 1 &&
    !highPrecision &&
    !motionBlurPossible &&
    boundsKnown &&
    previousSurface !== null &&
    previousSurface.composition === (composition as unknown as object) &&
    previousSurface.canvas === targetCanvas &&
    previousSurface.frame === frame - 1 &&
    composition.skybox === undefined &&
    (composition.postProcessing?.effects?.length ?? 0) === 0 &&
    !hasSubtitleTracks(composition) &&
    activeClips.every(isIncrementallySafe);
  const dirtyRect =
    incrementalAllowed && previousSurface
      ? computeDirtyRect(
          previousSurface.rects,
          currentRects,
          composition.width,
          composition.height,
          2,
        )
      : null;
  const useIncremental =
    dirtyRect !== null &&
    !isFullFrameRect(dirtyRect, composition.width, composition.height) &&
    rectArea(dirtyRect) <= composition.width * composition.height * DIRTY_RECT_AREA_LIMIT;

  if (useIncremental) s.consecutiveFullRedraws = 0;
  else s.consecutiveFullRedraws += 1;

  if (useIncremental && dirtyRect) {
    targetCtx.save();
    targetCtx.setTransform(1, 0, 0, 1, 0, 0);
    targetCtx.clearRect(dirtyRect.x, dirtyRect.y, dirtyRect.width, dirtyRect.height);
    if (context.flatten) {
      targetCtx.beginPath();
      targetCtx.rect(dirtyRect.x, dirtyRect.y, dirtyRect.width, dirtyRect.height);
      targetCtx.clip();
      paintBackground(targetCtx, composition.width, composition.height, context.background);
    }
    targetCtx.restore();
  } else {
    targetCtx.save();
    targetCtx.setTransform(1, 0, 0, 1, 0, 0);
    targetCtx.clearRect(0, 0, physW, physH);
    targetCtx.restore();
    targetCtx.setTransform(scale, 0, 0, scale, 0, 0);
    if (context.flatten) paintBackground(targetCtx, composition.width, composition.height, context.background);
    await applySkybox(targetCtx, composition, s);
  }
  const compositeClip = useIncremental ? dirtyRect : null;

  if (hierarchical) {
    await renderTrackHierarchy(targetCtx, composition, context, seed, compositeClip);
  } else {
    let buffers: [Canvas, Canvas] | null = null;
    let drawBuffer: Canvas | null = null;
    let underlying: Canvas | null = null;
    let currentTrack = -1;

    for (const item of planned) {
      if (item.trackIndex !== currentTrack) { currentTrack = item.trackIndex; underlying = null; }
      const clipRect = screenRectMap.get(item.rawClip) ?? null;
      if (compositeClip && clipRect && !rectsOverlap(clipRect, compositeClip)) { underlying = null; continue; }
      const clipT0 = context.profiler ? performance.now() : 0;
      const rawMeta = item.activeClip as { id?: string; name?: string; effects?: readonly { name: string }[] };
      const recordClipTiming = () => {
        if (!context.profiler) return;
        context.profiler.recordClip({
          clipId: rawMeta.id ?? rawMeta.name ?? `${item.activeClip.type}-${item.trackIndex}`,
          name: rawMeta.name ?? item.activeClip.type,
          type: item.activeClip.type, trackIndex: item.trackIndex, mode: item.mode, ms: performance.now() - clipT0,
          ...(rawMeta.effects?.length ? { effects: rawMeta.effects.map((e) => e.name) } : {}),
        });
      };
      if (item.mode === "direct") {
        if (scale === 1 && item.clipContext === undefined && item.ancestorMatrix === undefined && await renderStaticDirectClip(targetCtx, item.activeClip, item.opacity, context, seed, compositeClip)) {
          underlying = null; recordClipTiming(); continue;
        }
        targetCtx.save();
        if (compositeClip) { targetCtx.beginPath(); targetCtx.rect(compositeClip.x, compositeClip.y, compositeClip.width, compositeClip.height); targetCtx.clip(); }
        const trackOpacity = typeof item.track?.opacity === "number" ? item.track.opacity : 1;
        if (trackOpacity < 1) targetCtx.globalAlpha = trackOpacity;
        if (item.ancestorMatrix) applyMatrixToContext(targetCtx, item.ancestorMatrix);
        await drawClip(targetCtx, item.activeClip, item.clipContext ?? context, seed, "direct");
        targetCtx.restore();
        underlying = null; recordClipTiming(); continue;
      }
      const getFullFrameCanvas = (): Canvas => {
        if (!buffers) { buffers = s.getDrawBuffers(physW, physH); drawBuffer = buffers[0]; }
        const chosen = drawBuffer!; drawBuffer = drawBuffer === buffers[0] ? buffers[1] : buffers[0];
        return chosen;
      };
      underlying = await renderLayerClip(targetCtx, getFullFrameCanvas, item, context, seed, underlying, compositeClip);
      recordClipTiming();
    }
  }

  await renderSubtitleTracks(targetCtx, composition, context, seed);
  targetCtx.setTransform(1, 0, 0, 1, 0, 0);
  const postT0 = context.profiler ? performance.now() : 0;
  applyPostProcessing(targetCtx, composition, context, seed);
  if (context.profiler) context.profiler.recordPostProcessing(performance.now() - postT0);
  let outputCanvas = targetCanvas;
  if (context.bitDepth !== 10 && (highPrecision || ditherMode !== "off")) {
    const scratchLen = physW * physH * 4;
    const pixels = readNormalizedPixels(targetCanvas, s.hotBuffers.getNormalizedScratch(scratchLen));
    const u8 = ditherUint8(pixels, physW, physH, {
      mode: ditherMode,
      seed,
      frame,
      out: s.hotBuffers.getDitherUint8Scratch(scratchLen),
    });
    const ditherTarget = s.hotBuffers.getDitherCanvas(physW, physH);
    ditherTarget.ctx.putImageData(new ImageData(u8, physW, physH), 0, 0);
    outputCanvas = ditherTarget.canvas;
  }
  s.lastFrameSignature = frameSignature;
  s.lastFrameSurface = canReuseFrame ? { composition: composition as unknown as object, frame, rects: currentRects, canvas: targetCanvas } : null;
  const profile = context.profiler ? context.profiler.finalize(performance.now() - frameT0, false) : undefined;
  return { canvas: outputCanvas, frame, time: context.time, ...(profile ? { profile } : {}) };
}

export async function renderStill(
  composition: Composition,
  frame: number,
  seed: number = 0,
  options: { readonly alpha?: boolean; readonly session?: RenderSession; readonly componentRegistry?: ComponentRegistry } = {},
): Promise<Canvas> {
  initCanvasBackend();
  const validation = validateComposition(composition, { componentRegistry: options.componentRegistry });
  if (!validation.valid) throw compositionValidationError(validation);
  return (await renderFrame(composition, frame, seed, options)).canvas;
}

/** Debug assertion: a flattened frame must have no transparent pixels. */
export function assertFrameOpaque(canvas: Canvas, step = 1): void {
  const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
  const stride = Math.max(1, Math.floor(step));
  for (let y = 0; y < canvas.height; y += stride) {
    for (let x = 0; x < canvas.width; x += stride) {
      const alpha = data[(y * canvas.width + x) * 4 + 3];
      if (alpha !== 255) {
        throw createError(ErrorCode.CC4010, { frame: 0, reason: `Flattened frame has alpha ${alpha} at (${x}, ${y})` });
      }
    }
  }
}
