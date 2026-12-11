import type { ComponentClip, EffectRef, GroupClip, VisualClip } from "../../core/types/index.js";
import { expandComponentClip } from "../../core/define/component-expand.js";
import { compositionConversion } from "../../core/time/index.js";
import { resolveClipKeyframes } from "../../core/keyframes/engine.js";
import { computeClipSpan } from "../../core/validation/timeline.js";
import { resolveEffectMargin } from "../../effects/engine.js";
import {
  measureAudioVisualizerClip,
  measureCanvasClip,
  measureDataVizClip,
  measureGradientMeshClip,
  measureNoiseClip,
  measureSceneClip,
  measureStickerClip as measureSticker,
  measureSubtitleClip,
} from "./misc.js";
import {
  measureChromaKeyClip,
  measureImageClip,
  measureSvgClip,
  measureVideoClip,
} from "./media.js";
import { combineMargins, clipShadowMargin, dropShadowMargin, ZERO_MARGIN } from "./margins.js";
import { measureShapeClip } from "./shape.js";
import { measureTextClip } from "./text.js";
import {
  clipTransform,
  expandBounds,
  intersectBounds,
  pixelAlignedBounds,
  transformBox,
  unionBounds,
} from "./transform.js";
import { recordBoundsMiss } from "./diagnostics.js";
import type { Bounds, BoundsContext, BoundsResult, ContentBox, Margin } from "./types.js";

export * from "./types.js";
export { getBoundsMissCounts, resetBoundsMissCounts } from "./diagnostics.js";
export { clipTransform, transformBox, intersectBounds, unionBounds } from "./transform.js";

function effectIsActive(effect: EffectRef, context: BoundsContext): boolean {
  if (effect.enabled === false) return false;
  const frame = context.frame;
  if (frame === undefined || !context.composition) return true;
  const fps = context.composition.fps;
  const toFrame = (value: number | string): number =>
    typeof value === "number" ? value : parseFloat(value) * fps;
  if (effect.from !== undefined && frame < toFrame(effect.from)) return false;
  if (effect.to !== undefined && frame >= toFrame(effect.to)) return false;
  return true;
}

function activeEffectMargin(clip: VisualClip, context: BoundsContext): Margin | null {
  if (!clip.effects || clip.effects.length === 0) return ZERO_MARGIN;
  let margin = ZERO_MARGIN;
  let any = false;
  for (const effect of clip.effects) {
    if (!effectIsActive(effect, context)) continue;
    any = true;
    const next = resolveEffectMargin(effect.name, effect.params ?? {});
    if (next === null) return null;
    margin = combineMargins(margin, next);
  }
  return any ? margin : ZERO_MARGIN;
}

function measureGroup(
  clip: GroupClip,
  context: BoundsContext,
  measure: (clip: VisualClip, context: BoundsContext) => BoundsResult,
): ContentBox | null {
  const composition = context.composition;
  const conversion = composition ? compositionConversion(composition) : null;
  const groupStart = conversion ? computeClipSpan(clip, conversion).startFrames : 0;
  const relativeFrame = context.frame === undefined ? undefined : context.frame - groupStart;
  const childContext: BoundsContext =
    relativeFrame === undefined
      ? context
      : {
          ...context,
          frame: relativeFrame,
          time: conversion ? relativeFrame / conversion.fpsFloat : context.time,
        };

  const boxes: Bounds[] = [];
  for (const child of clip.children) {
    if (child.type === "audio" || child.type === "sound" || child.type === "tts") continue;
    if (composition && conversion && context.frame !== undefined) {
      const span = computeClipSpan(child, conversion);
      if (relativeFrame! < span.startFrames || relativeFrame! >= span.endFrames) continue;
    }
    const active =
      composition && relativeFrame !== undefined
        ? resolveClipKeyframes(child, relativeFrame, composition.fps)
        : child;
    const measured = measure(active as VisualClip, childContext);
    if (measured === null) return null;
    boxes.push(measured);
  }
  const union = unionBounds(boxes);
  if (!union) return null;
  return {
    bounds: union,
    anchorWidth: union.width,
    anchorHeight: union.height,
    drawWidth: union.width,
    drawHeight: union.height,
    margin: ZERO_MARGIN,
  };
}

function measureLocal(
  clip: VisualClip,
  context: BoundsContext,
  measure: (clip: VisualClip, context: BoundsContext) => BoundsResult,
): ContentBox | null {
  switch (clip.type) {
    case "solid":
    case "shape":
      return measureShapeClip(clip, context);
    case "adjustment": {
      const w = clip.width ?? context.width;
      const h = clip.height ?? context.height;
      return { bounds: { x: 0, y: 0, width: w, height: h }, anchorWidth: w, anchorHeight: h, drawWidth: w, drawHeight: h, margin: ZERO_MARGIN };
    }
    case "text":
      return measureTextClip(clip, context);
    case "image":
      return measureImageClip(clip, context);
    case "video":
      return measureVideoClip(clip, context);
    case "chromakey":
      return measureChromaKeyClip(clip, context);
    case "svg":
      return measureSvgClip(clip, context);
    case "noise":
      return measureNoiseClip(clip, context);
    case "audioVisualizer":
      return measureAudioVisualizerClip(clip, context);
    case "gradient-mesh":
      return measureGradientMeshClip(clip, context);
    case "canvas":
      return measureCanvasClip(clip, context);
    case "dataViz":
      return measureDataVizClip(clip, context);
    case "sticker":
      return measureSticker(clip, context);
    case "scene":
      return measureSceneClip(clip);
    case "subtitle":
      return measureSubtitleClip(context);
    case "group":
      return measureGroup(clip, context, measure);
    case "component": {
      const expanded = expandComponentClip(clip as ComponentClip);
      return expanded ? measureGroup(expanded.group, context, measure) : null;
    }
    default:
      return null;
  }
}

const cache = new WeakMap<object, Map<string, BoundsResult>>();

function cacheKey(context: BoundsContext): string {
  return `${context.width}x${context.height}@${context.frame ?? "static"}`;
}

/** Device-space superset of every pixel the clip can change, or `null` when unknown. */
export function measureClipBounds(clip: VisualClip, context: BoundsContext): BoundsResult {
  const key = cacheKey(context);
  const perClip = cache.get(clip);
  const hit = perClip?.get(key);
  if (hit !== undefined) return hit;

  const active =
    context.frame !== undefined && context.composition
      ? resolveClipKeyframes(clip, context.frame, context.composition.fps)
      : clip;
  const local = measureLocal(active, context, measureClipBounds);

  let result: BoundsResult = null;
  const effectMargin = activeEffectMargin(active, context);
  if (local !== null && effectMargin !== null) {
    // Note: stroke is painted in local space, so it scales with the clip transform
    const localBox = { ...local, bounds: expandBounds(local.bounds, local.margin) };
    const transformed = transformBox(localBox, clipTransform(active));
    const shadow = combineMargins(clipShadowMargin(active), dropShadowMargin(active));
    const device = expandBounds(transformed, combineMargins(effectMargin, shadow));
    const viewport = { x: 0, y: 0, width: context.width, height: context.height };
    const clamped = intersectBounds(device, viewport);
    result = clamped
      ? pixelAlignedBounds(clamped, context.width, context.height)
      : { x: 0, y: 0, width: 0, height: 0 };
  }
  if (result === null) {
    recordBoundsMiss(clip.type);
    return null;
  }

  const next = perClip ?? new Map<string, BoundsResult>();
  next.set(key, result);
  if (!perClip) cache.set(clip, next);
  return result;
}

/** Local box the draw path must use; unknown types fall back to the full frame. */
export function measureClipDrawBounds(clip: VisualClip, context: BoundsContext): Bounds {
  const local = measureLocal(clip, context, measureClipBounds);
  if (local !== null) return { x: 0, y: 0, width: local.drawWidth, height: local.drawHeight };
  // Note: asset size may be unknown before decode; the declared size must still size the draw
  const declared = clip as VisualClip & { width?: number; height?: number };
  return { x: 0, y: 0, width: declared.width ?? context.width, height: declared.height ?? context.height };
}

/** Local content union of a group, without the group's own transform. */
export function measureGroupLocalBounds(clip: GroupClip, context: BoundsContext): BoundsResult {
  const box = measureGroup(clip, context, measureClipBounds);
  return box?.bounds ?? null;
}

/** Incremental-path bounds: `null` disables incremental drawing for this frame. */
export function getIncrementalBounds(clip: VisualClip, context: BoundsContext): BoundsResult {
  return measureClipBounds(clip, context);
}

/** Transformed 4 corners of a clip at `context.frame` for velocity estimation. */
export function measureClipCorners(
  clip: VisualClip,
  context: BoundsContext,
): readonly { readonly x: number; readonly y: number }[] | null {
  const active =
    context.frame !== undefined && context.composition
      ? resolveClipKeyframes(clip, context.frame, context.composition.fps)
      : clip;
  const local = measureLocal(active, context, measureClipBounds);
  if (!local) return null;
  const t = clipTransform(active);
  const cx = t.anchorX * local.anchorWidth;
  const cy = t.anchorY * local.anchorHeight;
  const rad = (t.rotate * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const b = local.bounds;
  const raw = [
    { x: b.x, y: b.y },
    { x: b.x + b.width, y: b.y },
    { x: b.x + b.width, y: b.y + b.height },
    { x: b.x, y: b.y + b.height },
  ];
  return raw.map((c) => {
    const sx = (c.x - cx) * t.scaleX;
    const sy = (c.y - cy) * t.scaleY;
    return {
      x: t.translateX + cx + sx * cos - sy * sin,
      y: t.translateY + cy + sx * sin + sy * cos,
    };
  });
}

