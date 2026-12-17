import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type { Composition, VisualClip } from "../core/types/index.js";

type Track = Composition["rootTimeline"]["tracks"][number];
import type { RenderContext } from "./engine-types.js";
import { drawClip } from "./clip-dispatch.js";
import { resolveMaskAndMatte } from "./clip-matte.js";
import { applyEffects, evaluateClipVisual } from "./clip-effects.js";
import { clearCanvas, compositeLayers, createCanvas, createContext, type CompositeClipRect } from "./composite/engine.js";
import { intersectBounds, measureClipBounds } from "./bounds/index.js";
import { preparePlannedClipInputs } from "./rig-hierarchy.js";
import { applyMatrixToContext, type Matrix2D } from "./transform-matrix.js";
import { buildStaticLayerKey, ensureStaticCacheAsset, isClipStatic, padBounds1px } from "./static-cache.js";
import { getCompositionVisualClips } from "./composition-index.js";
import { computeMotionBlurSamples, renderMotionBlurLayerClip } from "./motion-blur.js";
import { createDefaultTransform } from "./shapes/index.js";
import { resolveBlendMode } from "./shapes-render.js";
import { renderAdjustmentClipLayer } from "./adjustment-layer.js";
import {
  classifyClipDraw,
  classifyDrawMode,
  getActiveTransitionState,
  type ClipDrawClassification,
  type DrawMode,
  type DrawPlanReason,
} from "./classify.js";
export {
  classifyClipDraw,
  classifyDrawMode,
  type ClipDrawClassification,
  type DrawMode,
  type DrawPlanReason,
};

export interface PlannedClip {
  readonly rawClip: VisualClip;
  readonly activeClip: VisualClip;
  readonly trackIndex: number;
  readonly track: Track | undefined;
  readonly opacity: number;
  readonly mode: DrawMode;
  readonly reason: DrawPlanReason;
  readonly providesUnderlying: boolean;
  readonly motionBlurSamples: number;
  readonly ancestorMatrix?: Matrix2D;
  readonly cameraMatrix?: Matrix2D;
  readonly clipContext?: RenderContext;
  readonly trackFrame?: number;
}

export interface RenderPlanCounts {
  readonly direct: number;
  readonly layer: number;
  readonly reasons: Readonly<Record<string, number>>;
}

export function planFrameClips(
  activeClips: readonly VisualClip[],
  trackByClip: ReadonlyMap<VisualClip, number>,
  tracks: readonly Track[],
  context: RenderContext,
  planner: "direct" | "legacy" = "direct",
  allVisualClips: readonly VisualClip[] = getCompositionVisualClips(context.composition, context.session),
): PlannedClip[] {
  const rawPrepared = preparePlannedClipInputs(activeClips, trackByClip, tracks, context, allVisualClips);
  const prepared = rawPrepared.filter((e) => {
    if (e.cameraMatrix === undefined) return true;
    const bF = e.trackFrame ?? context.frame;
    const culled = measureClipBounds(e.rawClip, {
      width: context.width, height: context.height, frame: bF, time: bF / context.conversion.fpsFloat,
      session: context.session, composition: context.composition, extraMatrix: e.cameraMatrix,
    });
    return culled === null || (culled.width > 0 && culled.height > 0);
  });
  const planned: PlannedClip[] = new Array(prepared.length);

  for (let i = 0; i < prepared.length; i++) {
    const entry = prepared[i]!;
    const { rawClip, activeClip, trackIndex, ancestorMatrix, cameraMatrix, effectiveFrame, trackFrame } = entry;
    const track = tracks[trackIndex];
    const clipContext =
      effectiveFrame !== undefined
        ? { ...context, frame: effectiveFrame, time: effectiveFrame / context.conversion.fpsFloat }
        : undefined;
    const evalContext = clipContext ?? context;
    const trackOpacity = typeof track?.opacity === "number" ? track.opacity : 1;
    const opacity = (activeClip.opacity ?? 1) * trackOpacity;
    const nextEntry = prepared[i + 1];
    const nextNeedsUnderlying =
      nextEntry !== undefined &&
      nextEntry.trackIndex === trackIndex &&
      (() => {
        const nextTransition = getActiveTransitionState(nextEntry.activeClip, evalContext);
        return nextTransition === "unknown" || nextTransition.inEntry;
      })();

    const motionBlurSamples = computeMotionBlurSamples(rawClip, evalContext, cameraMatrix);
    let classification: ClipDrawClassification =
      planner === "legacy" ? { mode: "layer", reason: "legacy-planner" } : classifyClipDraw(activeClip, track, evalContext);
    if (planner !== "legacy" && classification.mode === "direct") {
      if (motionBlurSamples > 1) classification = { mode: "layer", reason: "motion-blur" };
      else if (nextNeedsUnderlying) classification = { mode: "layer", reason: "underlying-needed" };
    }

    recordRenderPlanClip(classification.mode, classification.reason);
    planned[i] = {
      rawClip,
      activeClip,
      trackIndex,
      track,
      opacity,
      mode: classification.mode,
      reason: classification.reason,
      providesUnderlying: nextNeedsUnderlying,
      motionBlurSamples,
      ...(ancestorMatrix !== undefined ? { ancestorMatrix } : {}),
      ...(cameraMatrix !== undefined ? { cameraMatrix } : {}),
      ...(clipContext !== undefined ? { clipContext } : {}),
      ...(trackFrame !== undefined ? { trackFrame } : {}),
    };
  }

  return planned;
}

function boundedSizeClass(value: number, max: number): number {
  return Math.min(max, Math.max(64, Math.ceil(value / 64) * 64));
}

export async function renderLayerClip(
  targetCtx: SKRSContext2D,
  getFullFrameCanvas: () => Canvas,
  item: PlannedClip,
  context: RenderContext,
  seed: number,
  underlying: Canvas | null,
  compositeClip: CompositeClipRect | null,
): Promise<Canvas | null> {
  const { width, height } = context.composition;
  const scale = context.resolutionScale ?? 1;
  const effCtx = item.clipContext ?? context;
  const transitionState = getActiveTransitionState(item.activeClip, effCtx);
  const inTransition = transitionState === "unknown" || transitionState.inEntry || transitionState.inExit;
  const canBound =
    context.planner !== "legacy" &&
    context.cache?.boundedLayers !== false &&
    !inTransition &&
    !item.providesUnderlying;
  if (item.motionBlurSamples > 1) return renderMotionBlurLayerClip(targetCtx, item, effCtx, seed, underlying, compositeClip, canBound);

  if (item.activeClip.type === "adjustment") {
    return renderAdjustmentClipLayer({
      targetCtx,
      captureCanvas: targetCtx.canvas,
      clip: item.activeClip,
      track: item.track,
      opacity: item.opacity,
      context: effCtx,
      seed,
      drawClipFn: drawClip,
      compositeClip,
    });
  }

  if (canBound) {
    const bFrame = item.trackFrame ?? context.frame;
    const bounds = measureClipBounds(item.rawClip, {
      width, height, frame: bFrame, time: bFrame / context.conversion.fpsFloat, session: context.session, composition: context.composition,
      componentRegistry: context.componentRegistry,
      ...(item.cameraMatrix ? { extraMatrix: item.cameraMatrix } : {}),
    });
    if (bounds !== null) {
      if (bounds.width <= 0 || bounds.height <= 0) return null;
      const paddedBounds = padBounds1px(bounds, width, height);
      const layerClip = compositeClip ? intersectBounds(paddedBounds, compositeClip) : paddedBounds;
      if (!layerClip || layerClip.width <= 0 || layerClip.height <= 0) return null;
      const physW = Math.max(1, Math.round(paddedBounds.width * scale));
      const physH = Math.max(1, Math.round(paddedBounds.height * scale));

      if (context.cache?.staticLayers !== false && item.clipContext === undefined && item.ancestorMatrix === undefined && isClipStatic(item.activeClip, effCtx)) {
        await ensureStaticCacheAsset(item.activeClip, effCtx);
        const key = `${buildStaticLayerKey(item.activeClip, paddedBounds, effCtx)}@s=${scale}`;
        let cached = context.session.staticLayerCache.get(key);
        if (!cached) {
          const canvas = createCanvas(physW, physH);
          const ctx = createContext(canvas);
          ctx.save();
          if (scale !== 1) ctx.scale(scale, scale);
          ctx.translate(-paddedBounds.x, -paddedBounds.y);
          await drawClip(ctx, item.activeClip, effCtx, seed, "layer");
          ctx.restore();
          cached = { canvas: applyEffects(canvas, item.activeClip, effCtx), bounds: paddedBounds };
          context.session.staticLayerCache.set(key, cached);
        }
        const blendMode = resolveBlendMode(item.activeClip.blend ?? item.track?.blendMode ?? item.track?.blend);
        const { mask, matte } = await resolveMaskAndMatte(item.activeClip, effCtx, seed, width, height, drawClip);
        compositeLayers(targetCtx, [{ canvas: cached.canvas, opacity: item.opacity, blendMode, transform: createDefaultTransform(), mask, matte, sourceRect: { x: 0, y: 0, width: cached.canvas.width, height: cached.canvas.height }, destRect: cached.bounds }], width, height, layerClip, context.session);
        return null;
      }

      const poolW = boundedSizeClass(physW, Math.max(1, Math.round(width * scale)));
      const poolH = boundedSizeClass(physH, Math.max(1, Math.round(height * scale)));
      const clearRect = { x: 0, y: 0, width: Math.min(poolW, physW), height: Math.min(poolH, physH) };
      const entry = context.session.acquireBoundedLayer(poolW, poolH, { dirty: clearRect });
      try {
        entry.ctx.save();
        if (scale !== 1) entry.ctx.scale(scale, scale);
        entry.ctx.translate(-paddedBounds.x, -paddedBounds.y);
        if (item.ancestorMatrix) applyMatrixToContext(entry.ctx, item.ancestorMatrix);
        await drawClip(entry.ctx, item.activeClip, effCtx, seed, "layer");
        entry.ctx.restore();
        const withEffects = applyEffects(entry.canvas, item.activeClip, effCtx, undefined, undefined, {
          width: physW,
          height: physH,
        });
        const blendMode = resolveBlendMode(item.activeClip.blend ?? item.track?.blendMode ?? item.track?.blend);
        const { mask, matte } = await resolveMaskAndMatte(item.activeClip, effCtx, seed, width, height, drawClip);
        compositeLayers(targetCtx, [{ canvas: withEffects, opacity: item.opacity, blendMode, transform: createDefaultTransform(), mask, matte, sourceRect: { x: 0, y: 0, width: physW, height: physH }, destRect: paddedBounds }], width, height, layerClip, context.session);
      } finally {
        context.session.releaseBoundedLayer(entry);
      }
      return null;
    }
  }

  const clipCanvas = getFullFrameCanvas();
  const clipCtx = createContext(clipCanvas);
  const physW = clipCanvas.width;
  const physH = clipCanvas.height;
  clearCanvas(clipCtx, physW, physH);
  clipCtx.save();
  if (scale !== 1) clipCtx.setTransform(scale, 0, 0, scale, 0, 0);
  if (item.ancestorMatrix) applyMatrixToContext(clipCtx, item.ancestorMatrix);
  await drawClip(clipCtx, item.activeClip, effCtx, seed, "layer");
  clipCtx.restore();
  const withEffects = applyEffects(clipCanvas, item.activeClip, effCtx);
  const blendMode = resolveBlendMode(item.activeClip.blend ?? item.track?.blendMode ?? item.track?.blend);
  const finalCanvas = evaluateClipVisual({ clipCanvas: withEffects, clip: item.activeClip, context: effCtx, underlying });
  const layerClip = compositeClip ?? undefined;
  const { mask, matte } = await resolveMaskAndMatte(item.activeClip, effCtx, seed, width, height, drawClip);
  compositeLayers(targetCtx, [{ canvas: finalCanvas, opacity: item.opacity, blendMode, transform: createDefaultTransform(), mask, matte, ...(scale !== 1 ? { sourceRect: { x: 0, y: 0, width: physW, height: physH }, destRect: { x: 0, y: 0, width, height } } : {}) }], width, height, layerClip, context.session);
  return finalCanvas;
}

let planDirect = 0;
let planLayer = 0;
const planReasons: Record<string, number> = {};

export function resetRenderPlanCounts(): void {
  planDirect = 0;
  planLayer = 0;
  for (const key of Object.keys(planReasons)) delete planReasons[key];
}

export function recordRenderPlanClip(mode: DrawMode, reason: DrawPlanReason): void {
  if (mode === "direct") planDirect += 1;
  else planLayer += 1;
  planReasons[reason] = (planReasons[reason] ?? 0) + 1;
}

export function getRenderPlanCounts(): RenderPlanCounts {
  return { direct: planDirect, layer: planLayer, reasons: { ...planReasons } };
}

export function shouldExplainPlan(context: RenderContext): boolean {
  return context.explainPlan === true || process.env.CINECODE_EXPLAIN_PLAN === "1";
}

export function emitExplainPlan(frame: number, planned: readonly PlannedClip[]): void {
  let direct = 0;
  let layer = 0;
  const reasons: Record<string, number> = {};
  for (const item of planned) {
    if (item.mode === "direct") direct += 1;
    else {
      layer += 1;
      reasons[item.reason] = (reasons[item.reason] ?? 0) + 1;
    }
  }
  const detail = Object.entries(reasons)
    .map(([reason, count]) => `${reason}=${count}`)
    .join(", ");
  process.stderr.write(
    `[render-plan] frame=${frame} direct=${direct} layer=${layer}${detail ? ` (${detail})` : ""}\n`,
  );
}
