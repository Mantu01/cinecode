import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type { Clip, GroupClip, SceneClip, Timeline, VisualClip } from "../core/types/index.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { resolveClipKeyframes } from "../core/keyframes/engine.js";
import { createError, ErrorCode } from "../errors/index.js";
import { applyTransform, createDefaultTransform, type Rect, type ShapeDrawParams } from "./shapes/index.js";
import { clearCanvas, compositeLayers, createContext } from "./composite/engine.js";
import type { RenderContext } from "./engine-types.js";
import { getMask, resolveBlendMode } from "./shapes-render.js";
import { measureGroupLocalBounds } from "./bounds/index.js";
import { applyEffects, evaluateClipVisual } from "./clip-effects.js";
import { resolveClipMatte, type DrawClipFn } from "./clip-matte.js";

export interface GroupRender {
  readonly canvas: Canvas;
  readonly x: number;
  readonly y: number;
  readonly release?: () => void;
}

function isAudioLike(clip: { type: string }): boolean {
  return clip.type === "audio" || clip.type === "sound" || clip.type === "tts";
}

export async function drawGroupClip(
  _ctx: SKRSContext2D,
  clip: VisualClip & { children: readonly VisualClip[] },
  context: RenderContext,
  seed: number,
  drawClipFn: DrawClipFn,
): Promise<GroupRender> {
  const fullWidth = Math.max(1, Math.round(context.width));
  const fullHeight = Math.max(1, Math.round(context.height));
  const local = measureGroupLocalBounds(clip as GroupClip, {
    width: context.width,
    height: context.height,
    frame: context.frame,
    time: context.time,
    session: context.session,
    composition: context.composition,
  });
  const box = local ?? { x: 0, y: 0, width: fullWidth, height: fullHeight };
  const width = Math.max(1, Math.round(box.width));
  const height = Math.max(1, Math.round(box.height));
  const groupEntry = context.session.acquireBoundedLayer(width, height, {
    dirty: { x: 0, y: 0, width, height },
  });
  const groupCanvas = groupEntry.canvas;
  const groupCtx = groupEntry.ctx;

  try {
    const groupStart = computeClipSpan(clip, context.conversion).startFrames;
    const relativeFrame = context.frame - groupStart;
    const childContext: RenderContext = {
      ...context,
      frame: relativeFrame,
      time: relativeFrame / context.conversion.fpsFloat,
    };

    for (const child of clip.children) {
      if (isAudioLike(child)) continue;
      const span = computeClipSpan(child as Clip, context.conversion);
      if (relativeFrame < span.startFrames || relativeFrame >= span.endFrames) continue;
      const activeChild = resolveClipKeyframes(child as VisualClip, relativeFrame, context.composition.fps);
      const childEntry = context.session.acquireBoundedLayer(fullWidth, fullHeight, {
        dirty: { x: 0, y: 0, width: fullWidth, height: fullHeight },
      });
      try {
        await drawClipFn(childEntry.ctx, activeChild, childContext, seed);
        const withEffects = applyEffects(childEntry.canvas, activeChild, childContext);
        const visual = evaluateClipVisual({
          clipCanvas: withEffects,
          clip: activeChild,
          context: childContext,
          underlying: null,
        });
        const matte = await resolveClipMatte(activeChild, childContext, seed, drawClipFn);
        compositeLayers(
          groupCtx,
          [
            {
              canvas: visual,
              opacity: activeChild.opacity ?? 1,
              blendMode: resolveBlendMode(activeChild.blend),
              transform: createDefaultTransform(),
              matte,
              sourceRect: { x: 0, y: 0, width: fullWidth, height: fullHeight },
              destRect: { x: -box.x, y: -box.y, width: fullWidth, height: fullHeight },
            },
          ],
          width,
          height,
        );
      } finally {
        context.session.releaseBoundedLayer(childEntry);
      }
    }

    return {
      canvas: groupCanvas,
      x: box.x,
      y: box.y,
      release: () => context.session.releaseBoundedLayer(groupEntry),
    };
  } catch (error) {
    context.session.releaseBoundedLayer(groupEntry);
    throw error;
  }
}

export async function drawSceneClip(
  ctx: SKRSContext2D,
  clip: SceneClip,
  bounds: Rect,
  params: ShapeDrawParams,
  context: RenderContext,
  seed: number,
  drawClipFn: DrawClipFn,
): Promise<void> {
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
  const speed = nestedTimeline.speed ?? 1;
  const offsetSeconds = typeof nestedTimeline.offset === "number"
    ? nestedTimeline.offset
    : typeof nestedTimeline.offset === "string"
      ? parseFloat(nestedTimeline.offset) || 0
      : 0;
  const offsetFrames = Math.round(offsetSeconds * context.conversion.fpsFloat);
  const nestedFrame = Math.max(0, Math.floor((context.frame - span.startFrames) * speed) + offsetFrames);
  const nestedContext: RenderContext = {
    ...context,
    frame: nestedFrame,
    time: (nestedFrame / context.conversion.fpsFloat) * speed + offsetSeconds,
    width,
    height,
  };

  const sceneEntry = context.session.acquireBoundedLayer(width, height, {
    dirty: { x: 0, y: 0, width, height },
  });
  const clipEntry = context.session.acquireBoundedLayer(width, height, {
    dirty: { x: 0, y: 0, width, height },
  });
  const sceneCanvas = sceneEntry.canvas;
  const sceneCtx = sceneEntry.ctx;
  const clipBuffer = clipEntry.canvas;
  const clipCtx = createContext(clipBuffer);

  try {
    for (const track of nestedTimeline.tracks) {
      if (track.kind === "audio" || track.kind === "subtitle" || track.muted === true) continue;
      const ordered = track.clips
        .map((c, order) => ({ clip: c, order, span: computeClipSpan(c as Clip, context.conversion) }))
        .filter((e) => e.span.startFrames <= nestedFrame && nestedFrame < e.span.endFrames)
        .sort((a, b) => a.span.startFrames - b.span.startFrames || a.order - b.order);

      for (const { clip: nestedClip } of ordered) {
        if (isAudioLike(nestedClip as { type: string })) continue;
        const activeClip = resolveClipKeyframes(nestedClip as VisualClip, nestedFrame, context.composition.fps);
        clearCanvas(clipCtx, width, height);
        await drawClipFn(clipCtx, activeClip, nestedContext, seed);
        const withEffects = applyEffects(clipBuffer, activeClip, nestedContext);
        const finalCanvas = evaluateClipVisual({
          clipCanvas: withEffects,
          clip: activeClip,
          context: nestedContext,
          underlying: null,
        });
        const mask = getMask(activeClip, width, height);
        const matte = await resolveClipMatte(activeClip, nestedContext, seed, drawClipFn);
        const trackOpacity = typeof track.opacity === "number" ? track.opacity : 1;
        compositeLayers(
          sceneCtx,
          [
            {
              canvas: finalCanvas,
              opacity: (activeClip.opacity ?? 1) * trackOpacity,
              blendMode: resolveBlendMode(activeClip.blend ?? track.blend),
              transform: createDefaultTransform(),
              mask,
              matte,
            },
          ],
          width,
          height,
        );
      }
    }

    ctx.save();
    if (params.transform) {
      applyTransform(ctx, { ...createDefaultTransform(), ...params.transform }, bounds.width, bounds.height);
    }
    ctx.drawImage(sceneCanvas, 0, 0, bounds.width, bounds.height);
    ctx.restore();
  } finally {
    context.session.releaseBoundedLayer(clipEntry);
    context.session.releaseBoundedLayer(sceneEntry);
  }
}

