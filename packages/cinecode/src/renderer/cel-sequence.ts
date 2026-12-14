import type { SKRSContext2D } from "@napi-rs/canvas";
import type { CelClip, Clip, SequenceItem, VisualClip } from "../core/types/index.js";
import { quantizeFrame, timeQuantizeOptionsOf } from "../core/time-quantize.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { resolveClipKeyframes } from "../core/keyframes/engine.js";
import { applyEffects, evaluateClipVisual, isEffectActive } from "./clip-effects.js";
import { resolveClipMatte, type DrawClipFn } from "./clip-matte.js";
import { clearCanvas, compositeLayers } from "./composite/engine.js";
import type { RenderContext } from "./engine-types.js";
import { getMask, resolveBlendMode } from "./shapes-render.js";
import { applyTransform, createDefaultTransform, type Rect, type ShapeDrawParams } from "./shapes/index.js";

function itemHold(item: SequenceItem): number {
  if ("hold" in item && typeof item.hold === "number" && Number.isFinite(item.hold) && item.hold >= 1) {
    return Math.floor(item.hold);
  }
  return 1;
}

/** Resolves the active drawing-swap cel item at `localFrame` for stepped, cue, loop, pingpong, or manual modes. */
export function resolveCelSequenceItem(clip: CelClip, localFrame: number): SequenceItem | null {
  if (clip.muted === true) return null;
  const qOpts = timeQuantizeOptionsOf(clip);
  const qFrame = quantizeFrame(localFrame, qOpts);
  if (qFrame === null) return null;

  const frames = clip.frames;
  const cues = clip.cues;
  if (clip.playMode === "manual" || clip.index !== undefined) {
    const rawIdx = Math.floor(clip.index ?? 0);
    if (frames && frames.length > 0) {
      return frames[Math.max(0, Math.min(frames.length - 1, rawIdx))]!;
    }
    if (cues && cues.length > 0) {
      return cues[Math.max(0, Math.min(cues.length - 1, rawIdx))]!.item;
    }
    return null;
  }

  if (cues && cues.length > 0) {
    let bestAt = Number.NEGATIVE_INFINITY;
    let picked: SequenceItem | null = null;
    for (const cue of cues) {
      if (cue.atFrame <= qFrame && cue.atFrame >= bestAt) {
        bestAt = cue.atFrame;
        picked = cue.item;
      }
    }
    return picked;
  }

  if (!frames || frames.length === 0) return null;
  let totalSlots = 0;
  for (const item of frames) totalSlots += itemHold(item);
  if (totalSlots <= 0) return null;

  const mode = clip.playMode ?? (clip.loop === "pingpong" ? "pingpong" : clip.loop ? "loop" : "once");
  let slot: number;
  if (mode === "loop") {
    slot = ((qFrame % totalSlots) + totalSlots) % totalSlots;
  } else if (mode === "pingpong") {
    if (totalSlots <= 1) {
      slot = 0;
    } else {
      const period = 2 * (totalSlots - 1);
      const m = ((qFrame % period) + period) % period;
      slot = m < totalSlots ? m : period - m;
    }
  } else {
    slot = Math.max(0, Math.min(totalSlots - 1, qFrame));
  }

  let cursor = 0;
  for (const item of frames) {
    const hold = itemHold(item);
    if (slot < cursor + hold) return item;
    cursor += hold;
  }
  return frames[frames.length - 1] ?? null;
}

/** Materializes the selected `SequenceItem` into a renderable `VisualClip`. */
export function celItemToVisualClip(item: SequenceItem, parentClip: CelClip): VisualClip {
  if ("type" in item && typeof item.type === "string") {
    return item as VisualClip;
  }
  const sized = item as { readonly width?: number; readonly height?: number };
  const width = sized.width ?? parentClip.width;
  const height = sized.height ?? parentClip.height;
  switch (item.kind) {
    case "image":
      return {
        type: "image",
        src: item.src,
        ...(item.fit ? { fit: item.fit } : {}),
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        start: 0,
        duration: 1,
      };
    case "svg":
      return {
        type: "svg",
        ...(item.src ? { src: item.src } : {}),
        ...(item.content ? { content: item.content } : {}),
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        start: 0,
        duration: 1,
      };
    case "path":
      return {
        type: "shape",
        shapeType: "path",
        ...(item.d ? { d: item.d } : {}),
        ...(item.segments ? { path: item.segments } : {}),
        fill: item.fill ?? "#ffffff",
        ...(item.stroke ? { stroke: item.stroke } : {}),
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        start: 0,
        duration: 1,
      };
    case "clip":
      return {
        ...item.clip,
        start: item.clip.start ?? 0,
        duration: item.clip.duration ?? 1,
      } as VisualClip;
  }
}

/** Returns asset paths referenced strictly by the active cel at `localFrame`. */
export function collectActiveCelAssetRefs(clip: CelClip, localFrame: number): readonly string[] {
  const item = resolveCelSequenceItem(clip, localFrame);
  if (!item) return [];
  const inner = celItemToVisualClip(item, clip);
  const src = (inner as { src?: unknown }).src;
  return typeof src === "string" && src.length > 0 ? [src] : [];
}

/** Renders only the currently selected cel frame onto the active canvas context. */
export async function drawCelClip(
  ctx: SKRSContext2D,
  clip: CelClip,
  bounds: Rect,
  params: ShapeDrawParams,
  context: RenderContext,
  seed: number,
  drawClipFn: DrawClipFn,
): Promise<void> {
  if (clip.muted === true) return;
  const span = computeClipSpan(clip as Clip, context.conversion);
  const localFrame = context.frame - span.startFrames;
  const item = resolveCelSequenceItem(clip, localFrame);
  if (!item) return;

  const rawInner = celItemToVisualClip(item, clip);
  const activeInner = resolveClipKeyframes(rawInner, localFrame, context.composition.fps, context.frame);
  if (activeInner.muted === true) return;
  const innerContext: RenderContext = {
    ...context,
    frame: localFrame,
    time: localFrame / context.conversion.fpsFloat,
  };
  const width = Math.max(1, Math.round(bounds.width));
  const height = Math.max(1, Math.round(bounds.height));
  const blend = resolveBlendMode(activeInner.blendMode ?? activeInner.blend);
  const hasEffects = Boolean(activeInner.effects && activeInner.effects.some((e) => isEffectActive(e, innerContext)));
  const mask = getMask(activeInner, width, height);
  const needsIsolation =
    hasEffects ||
    activeInner.matte !== undefined ||
    mask !== undefined ||
    activeInner.dropShadow !== undefined ||
    activeInner.transitionIn !== undefined ||
    activeInner.transitionOut !== undefined ||
    blend !== "source-over" ||
    ((activeInner.opacity ?? 1) < 1 && (activeInner.type === "group" || activeInner.type === "scene" || activeInner.type === "text"));

  ctx.save();
  applyTransform(ctx, { ...createDefaultTransform(), ...params.transform }, bounds.width, bounds.height);
  if (!needsIsolation) {
    await drawClipFn(ctx, activeInner, innerContext, seed, "direct");
    ctx.restore();
    return;
  }

  const scale = context.resolutionScale ?? 1;
  const physW = Math.max(1, Math.round(width * scale));
  const physH = Math.max(1, Math.round(height * scale));
  const layerEntry = context.session.acquireBoundedLayer(physW, physH, { dirty: { x: 0, y: 0, width: physW, height: physH } });
  try {
    clearCanvas(layerEntry.ctx, physW, physH);
    layerEntry.ctx.save();
    if (scale !== 1) layerEntry.ctx.setTransform(scale, 0, 0, scale, 0, 0);
    await drawClipFn(layerEntry.ctx, activeInner, innerContext, seed, "layer");
    layerEntry.ctx.restore();
    const withEffects = applyEffects(layerEntry.canvas, activeInner, innerContext, undefined, undefined, {
      width: physW,
      height: physH,
    });
    const visual = evaluateClipVisual({ clipCanvas: withEffects, clip: activeInner, context: innerContext, underlying: null });
    const matte = await resolveClipMatte(activeInner, innerContext, seed, drawClipFn);
    compositeLayers(
      ctx,
      [
        {
          canvas: visual,
          opacity: activeInner.opacity ?? 1,
          blendMode: blend,
          transform: createDefaultTransform(),
          mask,
          matte,
          sourceRect: { x: 0, y: 0, width: physW, height: physH },
          destRect: { x: 0, y: 0, width, height },
        },
      ],
      width,
      height,
      undefined,
      context.session,
    );
  } finally {
    context.session.releaseBoundedLayer(layerEntry);
    ctx.restore();
  }
}
