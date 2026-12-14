import type { SKRSContext2D } from "@napi-rs/canvas";
import type { Composition, SceneClip, Timeline } from "../core/types/index.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { resolveAnimatedProp } from "../core/keyframes/engine.js";
import { quantizeFrame, timeQuantizeOptionsOf } from "../core/time-quantize.js";
import { createError, ErrorCode } from "../errors/index.js";
import { applyTransform, createDefaultTransform, type Rect, type ShapeDrawParams } from "./shapes/index.js";
import { clearCanvas } from "./composite/engine.js";
import { resolveBlendMode } from "./shapes-render.js";
import type { RenderContext } from "./engine-types.js";
import type { DrawClipFn } from "./clip-matte.js";
import { renderTrackHierarchyWithDraw } from "./track-hierarchy-engine.js";
import { needsHierarchicalTrackPass } from "./track-tree.js";

export async function drawSceneClip(
  ctx: SKRSContext2D,
  clip: SceneClip,
  bounds: Rect,
  params: ShapeDrawParams,
  context: RenderContext,
  seed: number,
  drawClipFn: DrawClipFn,
): Promise<void> {
  if (clip.muted === true) return;
  const nestedTimeline =
    clip.timeline ??
    (context.composition.scenes ? (context.composition.scenes as Record<string, Timeline>)[clip.ref] : undefined);
  if (!nestedTimeline) {
    throw createError(ErrorCode.CC3007, {
      kind: "scene",
      id: clip.ref,
      available: Object.keys(context.composition.scenes ?? {}).join(", ") || "none",
    });
  }
  const width = Math.max(1, Math.round(clip.width ?? bounds.width));
  const height = Math.max(1, Math.round(clip.height ?? bounds.height));
  const span = computeClipSpan(clip, context.conversion);
  const clipDurationFrames = Math.max(1, span.endFrames - span.startFrames);
  const speed = nestedTimeline.speed ?? 1;
  const offsetSeconds = typeof nestedTimeline.offset === "number"
    ? nestedTimeline.offset
    : typeof nestedTimeline.offset === "string"
      ? parseFloat(nestedTimeline.offset) || 0
      : 0;
  const offsetFrames = Math.round(offsetSeconds * context.conversion.fpsFloat);
  const rawLocal = context.frame - span.startFrames;
  const localFrame = quantizeFrame(rawLocal, {
    ...timeQuantizeOptionsOf(clip),
    ...(clip.loop ? { durationFrames: clipDurationFrames } : {}),
  });
  if (localFrame === null) return;

  const remappedTrack = (clip as { readonly timeRemap?: readonly unknown[] }).timeRemap;
  const remappedSeconds = remappedTrack && remappedTrack.length > 0
    ? resolveAnimatedProp<number>(remappedTrack, localFrame, context.conversion.fpsFloat)
    : undefined;
  const nestedFrame = typeof remappedSeconds === "number" && Number.isFinite(remappedSeconds)
    ? Math.max(0, Math.round(remappedSeconds * context.conversion.fpsFloat))
    : Math.max(0, Math.floor(localFrame * speed) + offsetFrames);
  const nestedTime = typeof remappedSeconds === "number" && Number.isFinite(remappedSeconds)
    ? Math.max(0, remappedSeconds)
    : nestedFrame / context.conversion.fpsFloat;

  const nestedComp: Composition = {
    ...context.composition,
    width,
    height,
    rootTimeline: nestedTimeline,
  };
  const nestedContext: RenderContext = {
    ...context,
    composition: nestedComp,
    frame: nestedFrame,
    time: nestedTime,
    width,
    height,
  };

  const canPassthrough =
    !needsHierarchicalTrackPass(nestedComp) &&
    clip.dropShadow === undefined &&
    (clip as { readonly shadow?: unknown }).shadow === undefined &&
    (clip.opacity ?? 1) >= 1 &&
    resolveBlendMode(clip.blendMode ?? clip.blend) === "source-over" &&
    width === Math.round(bounds.width) &&
    height === Math.round(bounds.height);
  if (canPassthrough) {
    ctx.save();
    if (params.transform) {
      applyTransform(ctx, { ...createDefaultTransform(), ...params.transform }, bounds.width, bounds.height);
    }
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();
    await renderTrackHierarchyWithDraw(ctx, nestedComp, nestedContext, seed, null, drawClipFn, false);
    ctx.restore();
    return;
  }

  const scale = context.resolutionScale ?? 1;
  const physW = Math.max(1, Math.round(width * scale));
  const physH = Math.max(1, Math.round(height * scale));
  const sceneEntry = context.session.acquireBoundedLayer(physW, physH, { dirty: { x: 0, y: 0, width: physW, height: physH } });
  try {
    clearCanvas(sceneEntry.ctx, physW, physH);
    sceneEntry.ctx.setTransform(scale, 0, 0, scale, 0, 0);
    await renderTrackHierarchyWithDraw(sceneEntry.ctx, nestedComp, nestedContext, seed, null, drawClipFn, false);
    ctx.save();
    if (params.transform) {
      applyTransform(ctx, { ...createDefaultTransform(), ...params.transform }, bounds.width, bounds.height);
    }
    ctx.drawImage(sceneEntry.canvas, 0, 0, physW, physH, 0, 0, bounds.width, bounds.height);
    ctx.restore();
  } finally {
    context.session.releaseBoundedLayer(sceneEntry);
  }
}
