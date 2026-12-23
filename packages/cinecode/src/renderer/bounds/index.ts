import type { ComponentClip, EffectRef, GroupClip, VisualClip } from "../../core/types/index.js";
import { expandComponentClip } from "../../core/define/component-expand.js";
import { compositionConversion, quantizeFrame, quantizeOpts } from "../../core/time/index.js";
import { resolveClipKeyframes, resolveEffectParams } from "../../core/keyframes/engine.js";
import { computeClipSpan } from "../../core/validation/timeline.js";
import { resolveEffectMargin } from "../../effects/engine.js";
import {
  measureAudioVisualizerClip,
  measureCanvasClip,
  measureCelClip,
  measureGradientMeshClip,
  measureNoiseClip,
  measureSceneClip,
  measureSubtitleClip,
} from "./clips.js";
import {
  measureChromaKeyClip,
  measureImageClip,
  measureSvgClip,
  measureVideoClip,
} from "./layers.js";
import { combineMargins, clipShadowMargin, dropShadowMargin, ZERO_MARGIN } from "./types.js";
import { measureShapeClip } from "./layers.js";
import { measureTextClip } from "./layers.js";
import {
  clipTransform,
  expandBounds,
  intersectBounds,
  pixelAlignedBounds,
  transformBox,
  unionBounds,
} from "./transform.js";
import {
  buildClipRigResolution,
  type RigResolution,
} from "../rig-hierarchy.js";
import { getCompositionVisualClips } from "../composition-index.js";
import { composeTransformMatrix, multiplyMatrices, projectBoundsWithMatrix, transformCornersWithMatrix, type Matrix2D } from "../transform-matrix.js";
import { poseTransforms } from "../skeleton.js";
import { parseTimeInput } from "../../core/time-input.js";
import { recordBoundsMiss } from "./types.js";
import type { Bounds, BoundsContext, BoundsResult, ContentBox, Margin } from "./types.js";
import { projectPlane3dCorners } from "../plane3d.js";

export * from "./types.js";
export { missCounts, resetMisses } from "./types.js";
export { clipTransform, transformBox, intersectBounds, unionBounds } from "./transform.js";

function effectIsActive(effect: EffectRef, context: BoundsContext): boolean {
  if (effect.enabled === false) return false;
  const frame = context.frame;
  if (frame === undefined || !context.composition) return true;
  const fps = context.composition.fps;
  const toFrame = (value: number | string): number => {
    if (typeof value === "number") return value;
    const parsed = parseTimeInput(value, fps);
    return parsed.ok ? parsed.time.frame : Number.NaN;
  };
  if (effect.from !== undefined && frame < toFrame(effect.from)) return false;
  if (effect.to !== undefined && frame >= toFrame(effect.to)) return false;
  return true;
}

function activeEffectMargin(clip: VisualClip, context: BoundsContext): Margin | null {
  if (!clip.effects || clip.effects.length === 0) return ZERO_MARGIN;
  const conversion = context.composition ? compositionConversion(context.composition) : null;
  const span = conversion ? computeClipSpan(clip, conversion) : null;
  const rawLocal = context.frame !== undefined && span ? context.frame - span.startFrames : 0;
  const localFrame = quantizeFrame(rawLocal, quantizeOpts(clip)) ?? rawLocal;
  const fps = context.composition?.fps ?? 30;
  let margin = ZERO_MARGIN;
  let any = false;
  for (const effect of clip.effects) {
    if (!effectIsActive(effect, context)) continue;
    any = true;
    const resolvedParams = effect.keyframes && context.composition && context.frame !== undefined
      ? resolveEffectParams(effect.params, effect.keyframes, localFrame, fps)
      : (effect.params ?? {});
    const next = resolveEffectMargin(effect.name, resolvedParams);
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
  if (clip.muted === true) return null;
  const composition = context.composition;
  const conversion = composition ? compositionConversion(composition) : null;
  const groupSpan = conversion ? computeClipSpan(clip, conversion) : null;
  const groupStart = groupSpan ? groupSpan.startFrames : 0;
  const rawRelative = context.frame === undefined ? undefined : context.frame - groupStart;
  const qOpts = quantizeOpts(clip);
  const groupDuration = groupSpan ? Math.max(1, groupSpan.endFrames - groupSpan.startFrames) : undefined;
  const relativeFrame =
    rawRelative === undefined
      ? undefined
      : (quantizeFrame(rawRelative, {
          ...qOpts,
          ...(clip.loop && groupDuration !== undefined ? { durationFrames: groupDuration } : {}),
        }) ?? undefined);
  if (rawRelative !== undefined && relativeFrame === undefined) return null;
  const childContext: BoundsContext =
    relativeFrame === undefined
      ? context
      : {
          ...context,
          frame: relativeFrame,
          time: conversion ? relativeFrame / conversion.fpsFloat : context.time,
        };

  const solvedSkeleton = clip.skeleton && clip.skeleton.length > 0
    ? poseTransforms(clip.skeleton, clip.pose ?? {}, { x: 0, y: 0 })
    : null;
  const boxes: Bounds[] = [];
  for (const child of clip.children) {
    if (child.type === "audio" || child.type === "sound" || child.type === "tts" || (child as VisualClip).muted === true) continue;
    if (composition && conversion && context.frame !== undefined) {
      const span = computeClipSpan(child, conversion);
      if (relativeFrame! < span.startFrames || relativeFrame! >= span.endFrames) continue;
    }
    const measured = measure(child as VisualClip, childContext);
    if (measured === null) return null;
    const boneName = (child as VisualClip).attachBone;
    const boneTr = boneName && solvedSkeleton ? solvedSkeleton.worldTransforms[boneName] : undefined;
    if (boneTr) {
      const cosB = Math.cos(boneTr.worldAngle);
      const sinB = Math.sin(boneTr.worldAngle);
      const boneMat: Matrix2D = [cosB, sinB, -sinB, cosB, boneTr.start.x, boneTr.start.y];
      boxes.push(projectBoundsWithMatrix(measured, boneMat));
    } else {
      boxes.push(measured);
    }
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
      const adj = clip as { x?: number; y?: number };
      return { bounds: { x: adj.x ?? 0, y: adj.y ?? 0, width: w, height: h }, anchorWidth: w, anchorHeight: h, drawWidth: w, drawHeight: h, margin: ZERO_MARGIN };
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
    case "scene":
      return measureSceneClip(clip);
    case "subtitle":
      return measureSubtitleClip(context);
    case "group":
      return measureGroup(clip, context, measure);
    case "cel":
      return measureCelClip(clip, context, (inner, ctx) => measureLocal(inner, ctx, measure));
    case "camera2d":
      return null;
    case "component": {
      const expanded = expandComponentClip(clip as ComponentClip, 0, {
        registry: context.componentRegistry,
        fps: context.composition?.fps,
        totalDuration: context.composition?.duration,
      });
      return expanded ? measureGroup(expanded.group, context, measure) : null;
    }
    default:
      return null;
  }
}

const cache = new WeakMap<object, Map<string, BoundsResult>>();
const rigCache = new WeakMap<object, Map<string, RigResolution>>();

function getBoundsRig(context: BoundsContext): RigResolution | null {
  if (!context.composition) return null;
  const f = context.frame ?? 0;
  const key = `${context.width}x${context.height}@${f}`;
  let perComp = rigCache.get(context.composition as unknown as object);
  let rig = perComp?.get(key);
  if (!rig) {
    rig = buildClipRigResolution(
      getCompositionVisualClips(context.composition, context.session),
      f,
      context.composition.fps,
      compositionConversion(context.composition),
      context.width,
      context.height,
    );
    if (!perComp) {
      perComp = new Map();
      rigCache.set(context.composition as unknown as object, perComp);
    }
    perComp.set(key, rig);
  }
  return rig;
}

function cacheKey(context: BoundsContext): string {
  const m = context.extraMatrix ? `@m=${context.extraMatrix.map((v) => v.toFixed(4)).join(",")}` : "";
  return `${context.width}x${context.height}@${context.frame ?? "static"}${m}`;
}

function measureUnclampedDeviceBounds(clip: VisualClip, context: BoundsContext): BoundsResult {
  if (clip.muted === true) return null;
  const rig = clip.parentId !== undefined ? getBoundsRig(context) : null;
  const baseFrame =
    rig && context.frame !== undefined
      ? rig.getBaseFrame(clip, context.frame)
      : context.frame;
  if (baseFrame === null) return null;

  const active =
    baseFrame !== undefined && context.composition
      ? resolveClipKeyframes(clip, baseFrame, context.composition.fps)
      : clip;
  const local = measureLocal(active, context, (c, ctx) =>
    measureUnclampedDeviceBounds(c, ctx.extraMatrix ? { ...ctx, extraMatrix: undefined } : ctx),
  );
  const effectMargin = activeEffectMargin(active, context);
  if (local === null || effectMargin === null) return null;

  // Note: stroke is painted in local space, so it scales with the clip transform
  const localBox = { ...local, bounds: expandBounds(local.bounds, local.margin) };
  const ancestorMatrix = rig?.getAncestorMatrix(clip);
  const outerMatrix = context.extraMatrix
    ? (ancestorMatrix ? multiplyMatrices(context.extraMatrix, ancestorMatrix) : context.extraMatrix)
    : ancestorMatrix;
  const shadow = combineMargins(clipShadowMargin(active), dropShadowMargin(active));
  const outerMargin = combineMargins(effectMargin, shadow);
  const planeCorners = projectPlane3dCorners(active, local, outerMargin, outerMatrix);
  if (planeCorners) {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const pt of planeCorners) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    return { x: minX, y: minY, width: Math.max(0, maxX - minX), height: Math.max(0, maxY - minY) };
  }
  const transformed = outerMatrix
    ? projectBoundsWithMatrix(
        localBox.bounds,
        multiplyMatrices(outerMatrix, composeTransformMatrix(clipTransform(active), localBox.anchorWidth, localBox.anchorHeight)),
      )
    : transformBox(localBox, clipTransform(active));
  return expandBounds(transformed, outerMargin);
}

/** Device-space superset of every pixel the clip can change, or `null` when unknown. */
export function measureClipBounds(clip: VisualClip, context: BoundsContext): BoundsResult {
  if (clip.muted === true) return { x: 0, y: 0, width: 0, height: 0 };
  const key = cacheKey(context);
  const perClip = cache.get(clip);
  const hit = perClip?.get(key);
  if (hit !== undefined) return hit;

  const rig = clip.parentId !== undefined ? getBoundsRig(context) : null;
  const baseFrame =
    rig && context.frame !== undefined
      ? rig.getBaseFrame(clip, context.frame)
      : context.frame;
  if (baseFrame === null) return { x: 0, y: 0, width: 0, height: 0 };

  const device = measureUnclampedDeviceBounds(clip, context);
  let result: BoundsResult = null;
  if (device !== null) {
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
export function clipSurfaceBox(clip: VisualClip, context: BoundsContext): ContentBox {
  const local = measureLocal(clip, context, measureUnclampedDeviceBounds);
  if (local !== null) return local;
  const declared = clip as VisualClip & { width?: number; height?: number };
  const width = declared.width ?? context.width;
  const height = declared.height ?? context.height;
  return { bounds: { x: 0, y: 0, width, height }, anchorWidth: width, anchorHeight: height, drawWidth: width, drawHeight: height, margin: ZERO_MARGIN };
}

export function clipDrawBounds(clip: VisualClip, context: BoundsContext): Bounds {
  const local = measureLocal(clip, context, measureUnclampedDeviceBounds);
  if (local !== null) return { x: 0, y: 0, width: local.drawWidth, height: local.drawHeight };
  // Note: asset size may be unknown before decode; the declared size must still size the draw
  const declared = clip as VisualClip & { width?: number; height?: number };
  return { x: 0, y: 0, width: declared.width ?? context.width, height: declared.height ?? context.height };
}

/** Local content union of a group, without the group's own transform. */
export function groupBounds(clip: GroupClip, context: BoundsContext): BoundsResult {
  const box = measureGroup(clip, context, measureUnclampedDeviceBounds);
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
  if (clip.muted === true) return null;
  const rig = clip.parentId !== undefined ? getBoundsRig(context) : null;
  const baseFrame =
    rig && context.frame !== undefined
      ? rig.getBaseFrame(clip, context.frame)
      : context.frame;
  if (baseFrame === null) return null;
  const active =
    baseFrame !== undefined && context.composition
      ? resolveClipKeyframes(clip, baseFrame, context.composition.fps)
      : clip;
  const local = measureLocal(active, context, measureClipBounds);
  if (!local) return null;
  const ancestorMatrix = rig?.getAncestorMatrix(clip);
  const outerMatrix = context.extraMatrix
    ? (ancestorMatrix ? multiplyMatrices(context.extraMatrix, ancestorMatrix) : context.extraMatrix)
    : ancestorMatrix;
  const planeCorners = projectPlane3dCorners(active, local, ZERO_MARGIN, outerMatrix);
  if (planeCorners) return planeCorners;
  const t = clipTransform(active);
  const localMatrix = composeTransformMatrix(t, local.anchorWidth, local.anchorHeight);
  const matrix = outerMatrix ? multiplyMatrices(outerMatrix, localMatrix) : localMatrix;
  return transformCornersWithMatrix(local.bounds, matrix);
}

