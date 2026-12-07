import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type { Composition, VisualClip } from "../core/types/index.js";

type Track = Composition["rootTimeline"]["tracks"][number];
import { resolveClipKeyframes } from "../core/keyframes/engine.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import type { RenderContext } from "./engine-types.js";
import { drawClip } from "./clip-dispatch.js";
import { applyEffects, evaluateClipVisual, isEffectActive, transitionFrames } from "./clip-effects.js";
import { clearCanvas, compositeLayers, createCanvas, createContext, type CompositeClipRect } from "./composite/engine.js";
import { intersectBounds, measureClipBounds } from "./bounds/index.js";
import { buildStaticLayerKey, isClipStatic, padBounds1px } from "./static-cache.js";
import { computeMotionBlurSamples, renderMotionBlurLayerClip } from "./motion-blur.js";
import { getDefaultRenderRuntime } from "./runtime.js";
import { createDefaultTransform } from "./shapes/index.js";
import { getMask, getMatte, resolveBlendMode } from "./shapes-render.js";

export type DrawMode = "direct" | "layer";

export type DrawPlanReason =
  | "direct"
  | "legacy-planner"
  | "blend-mode"
  | "effects"
  | "mask"
  | "matte"
  | "transition"
  | "composite-type"
  | "opacity-with-dropShadow"
  | "opacity-multipart"
  | "opacity-complex-clip"
  | "underlying-needed"
  | "motion-blur";

export interface ClipDrawClassification {
  readonly mode: DrawMode;
  readonly reason: DrawPlanReason;
}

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
}

export interface RenderPlanCounts {
  readonly direct: number;
  readonly layer: number;
  readonly reasons: Readonly<Record<string, number>>;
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

function getActiveTransitionState(
  clip: VisualClip,
  context: RenderContext,
): { readonly inEntry: boolean; readonly inExit: boolean } | "unknown" {
  const inRef = clip.transitionIn;
  const outRef = clip.transitionOut;
  if (!inRef && !outRef) return { inEntry: false, inExit: false };

  const runtime = context.runtime ?? getDefaultRenderRuntime();
  const inProcessor = inRef ? runtime.resolveTransition(inRef.name) : undefined;
  const outProcessor = outRef ? runtime.resolveTransition(outRef.name) : undefined;
  if ((inRef && !inProcessor) || (outRef && !outProcessor)) return "unknown";

  const span = computeClipSpan(clip, context.conversion);
  const durationFrames = Math.max(1, span.endFrames - span.startFrames);
  let entryFrames = inRef && inProcessor ? transitionFrames(inRef, inProcessor, context.conversion) : 0;
  let exitFrames = outRef && outProcessor ? transitionFrames(outRef, outProcessor, context.conversion) : 0;
  if (entryFrames + exitFrames > durationFrames) {
    const factor = durationFrames / (entryFrames + exitFrames);
    entryFrames *= factor;
    exitFrames *= factor;
  }

  const inEntry = entryFrames > 0 && context.frame < span.startFrames + entryFrames;
  const exitStart = span.endFrames - exitFrames;
  const inExit = exitFrames > 0 && context.frame >= exitStart;
  return { inEntry, inExit };
}

function isSinglePartClip(clip: VisualClip): { readonly ok: boolean; readonly reason: DrawPlanReason } {
  if (clip.dropShadow) {
    return { ok: false, reason: "opacity-with-dropShadow" };
  }
  switch (clip.type) {
    case "solid":
    case "image":
    case "video":
      return { ok: true, reason: "direct" };
    case "shape":
    case "text": {
      const styled = clip as { stroke?: unknown; shadow?: unknown };
      if (styled.stroke || styled.shadow) {
        return { ok: false, reason: "opacity-multipart" };
      }
      return { ok: true, reason: "direct" };
    }
    default:
      return { ok: false, reason: "opacity-complex-clip" };
  }
}

const DIRECT_CLIP_TYPES = new Set(["solid", "shape", "text", "image", "video"]);

export function classifyClipDraw(
  clip: VisualClip,
  track: Track | undefined,
  context: RenderContext,
): ClipDrawClassification {
  if (!DIRECT_CLIP_TYPES.has(clip.type)) {
    return { mode: "layer", reason: "composite-type" };
  }
  if (clip.dropShadow) {
    return { mode: "layer", reason: "opacity-with-dropShadow" };
  }
  if (clip.type === "text" && (clip as { shadow?: unknown }).shadow) {
    return { mode: "layer", reason: "opacity-multipart" };
  }
  if (resolveBlendMode(clip.blend ?? track?.blend) !== "source-over") {
    return { mode: "layer", reason: "blend-mode" };
  }
  if (clip.effects && clip.effects.some((effect) => isEffectActive(effect, context))) {
    return { mode: "layer", reason: "effects" };
  }
  if (getMask(clip, context.width, context.height) !== undefined) {
    return { mode: "layer", reason: "mask" };
  }
  if (getMatte(clip, context.width, context.height) !== undefined) {
    return { mode: "layer", reason: "matte" };
  }
  const transitionState = getActiveTransitionState(clip, context);
  if (transitionState === "unknown" || transitionState.inEntry || transitionState.inExit) {
    return { mode: "layer", reason: "transition" };
  }

  const trackOpacity = typeof track?.opacity === "number" ? track.opacity : 1;
  const effectiveOpacity = (clip.opacity ?? 1) * trackOpacity;
  if (effectiveOpacity < 1) {
    if ((clip.transform?.rotation ?? 0) !== 0) {
      return { mode: "layer", reason: "opacity-multipart" };
    }
    const singlePart = isSinglePartClip(clip);
    if (!singlePart.ok) {
      return { mode: "layer", reason: singlePart.reason };
    }
  }

  return { mode: "direct", reason: "direct" };
}

export function classifyDrawMode(clip: VisualClip, track: Track | undefined, context: RenderContext): DrawMode {
  return classifyClipDraw(clip, track, context).mode;
}

export function planFrameClips(
  activeClips: readonly VisualClip[],
  trackByClip: ReadonlyMap<VisualClip, number>,
  tracks: readonly Track[],
  context: RenderContext,
  planner: "direct" | "legacy" = "direct",
): PlannedClip[] {
  const planned: PlannedClip[] = new Array(activeClips.length);
  const resolved: VisualClip[] = new Array(activeClips.length);
  const trackIndices: number[] = new Array(activeClips.length);

  for (let i = 0; i < activeClips.length; i++) {
    const rawClip = activeClips[i]!;
    resolved[i] = resolveClipKeyframes(rawClip, context.frame, context.composition.fps);
    trackIndices[i] = trackByClip.get(rawClip) ?? 0;
  }

  for (let i = 0; i < activeClips.length; i++) {
    const rawClip = activeClips[i]!;
    const activeClip = resolved[i]!;
    const trackIndex = trackIndices[i]!;
    const track = tracks[trackIndex];
    const trackOpacity = typeof track?.opacity === "number" ? track.opacity : 1;
    const opacity = (activeClip.opacity ?? 1) * trackOpacity;

    const nextNeedsUnderlying =
      i + 1 < activeClips.length &&
      trackIndices[i + 1] === trackIndex &&
      (() => {
        const nextTransition = getActiveTransitionState(resolved[i + 1]!, context);
        return nextTransition === "unknown" || nextTransition.inEntry;
      })();

    let classification: ClipDrawClassification;
    const motionBlurSamples = computeMotionBlurSamples(rawClip, context);
    if (planner === "legacy") {
      classification = { mode: "layer", reason: "legacy-planner" };
    } else {
      classification = classifyClipDraw(activeClip, track, context);
      if (classification.mode === "direct" && motionBlurSamples > 1) {
        classification = { mode: "layer", reason: "motion-blur" };
      } else if (classification.mode === "direct" && nextNeedsUnderlying) {
        classification = { mode: "layer", reason: "underlying-needed" };
      }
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
    };
  }

  return planned;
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
  const transitionState = getActiveTransitionState(item.activeClip, context);
  const inTransition = transitionState === "unknown" || transitionState.inEntry || transitionState.inExit;
  const canBound =
    context.planner !== "legacy" &&
    context.cache?.boundedLayers !== false &&
    !inTransition &&
    !item.providesUnderlying;
  if (item.motionBlurSamples > 1) return renderMotionBlurLayerClip(targetCtx, item, context, seed, underlying, compositeClip, canBound);

  if (canBound) {
    const bounds = measureClipBounds(item.activeClip, { width, height, frame: context.frame, time: context.time, session: context.session, composition: context.composition });
    if (bounds !== null) {
      if (bounds.width <= 0 || bounds.height <= 0) return null;
      const paddedBounds = padBounds1px(bounds, width, height);
      const layerClip = compositeClip ? intersectBounds(paddedBounds, compositeClip) : paddedBounds;
      if (!layerClip || layerClip.width <= 0 || layerClip.height <= 0) return null;
      const physW = Math.max(1, Math.round(paddedBounds.width * scale));
      const physH = Math.max(1, Math.round(paddedBounds.height * scale));

      if (item.activeClip.type !== "adjustment" && context.cache?.staticLayers !== false && isClipStatic(item.activeClip, context)) {
        const key = `${buildStaticLayerKey(item.activeClip, paddedBounds, context)}@s=${scale}`;
        let cached = context.session.staticLayerCache.get(key);
        if (!cached) {
          const canvas = createCanvas(physW, physH);
          const ctx = createContext(canvas);
          ctx.save();
          if (scale !== 1) ctx.scale(scale, scale);
          ctx.translate(-paddedBounds.x, -paddedBounds.y);
          await drawClip(ctx, item.activeClip, context, seed);
          ctx.restore();
          cached = { canvas: applyEffects(canvas, item.activeClip, context), bounds: paddedBounds };
          context.session.staticLayerCache.set(key, cached);
        }
        const blendMode = resolveBlendMode(item.activeClip.blend ?? item.track?.blend);
        compositeLayers(
          targetCtx,
          [{
            canvas: cached.canvas, opacity: item.opacity, blendMode, transform: createDefaultTransform(),
            mask: getMask(item.activeClip, width, height), matte: getMatte(item.activeClip, width, height),
            sourceRect: { x: 0, y: 0, width: cached.canvas.width, height: cached.canvas.height }, destRect: cached.bounds,
          }],
          width, height, layerClip,
        );
        return null;
      }

      const poolW = boundedSizeClass(physW, Math.max(1, Math.round(width * scale)));
      const poolH = boundedSizeClass(physH, Math.max(1, Math.round(height * scale)));
      const clearRect = (item.activeClip.effects?.length ?? 0) > 0
        ? { x: 0, y: 0, width: poolW, height: poolH }
        : { x: 0, y: 0, width: physW, height: physH };
      const entry = context.session.acquireBoundedLayer(poolW, poolH, { dirty: clearRect });
      try {
        if (item.activeClip.type === "adjustment") {
          entry.ctx.drawImage(targetCtx.canvas, Math.floor(paddedBounds.x * scale), Math.floor(paddedBounds.y * scale), physW, physH, 0, 0, physW, physH);
        } else {
          entry.ctx.save();
          if (scale !== 1) entry.ctx.scale(scale, scale);
          entry.ctx.translate(-paddedBounds.x, -paddedBounds.y);
          await drawClip(entry.ctx, item.activeClip, context, seed);
          entry.ctx.restore();
        }
        const withEffects = applyEffects(entry.canvas, item.activeClip, context);
        const blendMode = resolveBlendMode(item.activeClip.blend ?? item.track?.blend);
        compositeLayers(
          targetCtx,
          [{
            canvas: withEffects, opacity: item.opacity, blendMode, transform: createDefaultTransform(),
            mask: getMask(item.activeClip, width, height), matte: getMatte(item.activeClip, width, height),
            sourceRect: { x: 0, y: 0, width: physW, height: physH }, destRect: paddedBounds,
          }],
          width, height, layerClip,
        );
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
  if (item.activeClip.type === "adjustment") {
    clipCtx.drawImage(targetCtx.canvas, 0, 0);
  } else {
    clipCtx.save();
    if (scale !== 1) clipCtx.setTransform(scale, 0, 0, scale, 0, 0);
    await drawClip(clipCtx, item.activeClip, context, seed);
    clipCtx.restore();
  }
  const withEffects = applyEffects(clipCanvas, item.activeClip, context);
  const blendMode = resolveBlendMode(item.activeClip.blend ?? item.track?.blend);
  const finalCanvas = evaluateClipVisual({ clipCanvas: withEffects, clip: item.activeClip, context, underlying });
  let layerClip = compositeClip ?? undefined;
  if (item.activeClip.type === "adjustment") {
    const adj = item.activeClip as { width?: number; height?: number; x?: number; y?: number };
    if (adj.width !== undefined || adj.height !== undefined) {
      const adjRect = { x: adj.x ?? 0, y: adj.y ?? 0, width: adj.width ?? width, height: adj.height ?? height };
      layerClip = layerClip ? (intersectBounds(adjRect, layerClip) ?? adjRect) : adjRect;
    }
  }
  compositeLayers(
    targetCtx,
    [{
      canvas: finalCanvas, opacity: item.opacity, blendMode, transform: createDefaultTransform(),
      mask: getMask(item.activeClip, width, height), matte: getMatte(item.activeClip, width, height),
      ...(scale !== 1 ? { sourceRect: { x: 0, y: 0, width: physW, height: physH }, destRect: { x: 0, y: 0, width, height } } : {}),
    }],
    width, height, layerClip,
  );
  return finalCanvas;
}
