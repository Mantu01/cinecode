import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type { Clip, GroupClip, VisualClip } from "../core/types/index.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { resolveAnimatedProp, resolveClipKeyframes } from "../core/keyframes/engine.js";
import { quantizeFrame, quantizeOpts } from "../core/time-quantize.js";
import { applyTransform, createDefaultTransform, type Rect } from "./shapes/index.js";
import { compositeLayers, createCanvas, createContext } from "./composite/engine.js";
import type { RenderContext } from "./engine-types.js";
import { getMask, resolveBlendMode } from "./shapes-render.js";
import { measureClipBounds, groupBounds } from "./bounds/index.js";
import { applyEffects, evaluateClipVisual, isEffectActive } from "./clip-effects.js";
import { resolveClipMatte, type DrawClipFn } from "./clip-matte.js";
import { renderAdjustmentClipLayer } from "./adjustment-layer.js";
import { buildClipRigResolution } from "./rig-hierarchy.js";
import { getCompositionVisualClips } from "./composition-index.js";
import { poseTransforms } from "./skeleton.js";
import { buildStaticLayerKey, ensureStaticCacheAsset, isClipStatic, padBounds1px } from "./static-cache.js";
import { applyMatrixToContext, IDENTITY_MATRIX, multiplyMatrices, type Matrix2D } from "./transform-matrix.js";
import { clipUsesPlane3d } from "./plane3d.js";

export { drawSceneClip } from "./clip-scene.js";

export interface GroupRender {
  readonly canvas: Canvas;
  readonly x: number;
  readonly y: number;
  readonly width?: number;
  readonly height?: number;
  readonly physWidth?: number;
  readonly physHeight?: number;
  readonly release?: () => void;
}

function isAudioLike(clip: { type: string }): boolean {
  return clip.type === "audio" || clip.type === "sound" || clip.type === "tts";
}

/** Returns true when a group can render directly onto the active matrix stack without an offscreen canvas. */
export function canPassthroughGroup(
  clip: VisualClip & { readonly children: readonly Clip[] },
  context: RenderContext,
): boolean {
  if (clip.muted === true) return false;
  if ((clip as GroupClip).compositing === "isolated") return false;
  if (resolveBlendMode(clip.blendMode ?? clip.blend) !== "source-over") return false;
  const visibleChildren = clip.children.filter((c) => !isAudioLike(c) && (c as VisualClip).muted !== true);
  if ((clip.opacity ?? 1) < 1 && visibleChildren.length > 1) return false;
  if (getMask(clip, context.width, context.height) !== undefined) return false;
  if (clip.matte !== undefined) return false;
  if (clip.dropShadow !== undefined) return false;
  if (clip.transitionIn !== undefined || clip.transitionOut !== undefined) return false;
  if (clip.effects && clip.effects.some((e) => isEffectActive(e, context))) return false;
  if (clip.children.some((c) => c.type === "adjustment")) return false;
  return true;
}

function childNeedsIsolation(child: VisualClip, context: RenderContext): boolean {
  if (child.type === "adjustment") return true;
  if (resolveBlendMode(child.blendMode ?? child.blend) !== "source-over") return true;
  if (child.matte !== undefined || child.dropShadow !== undefined) return true;
  if (child.transitionIn !== undefined || child.transitionOut !== undefined) return true;
  if (getMask(child, context.width, context.height) !== undefined) return true;
  if (child.effects && child.effects.some((e) => isEffectActive(e, context))) return true;
  if ((child.opacity ?? 1) < 1 && (child.type === "group" || child.type === "scene" || child.type === "text" || clipUsesPlane3d(child))) return true;
  if (child.type === "group") {
    return !canPassthroughGroup(child as VisualClip & { readonly children: readonly Clip[] }, context);
  }
  return false;
}

async function renderGroupChildren(
  targetCtx: SKRSContext2D,
  targetCanvas: Canvas | null,
  clip: VisualClip & { readonly children: readonly Clip[] },
  context: RenderContext,
  seed: number,
  drawClipFn: DrawClipFn,
  boxOffsetX: number,
  boxOffsetY: number,
): Promise<void> {
  const fullWidth = Math.max(1, Math.round(context.width));
  const fullHeight = Math.max(1, Math.round(context.height));
  const groupSpan = computeClipSpan(clip as Clip, context.conversion);
  const rawRelative = context.frame - groupSpan.startFrames;
  const groupDuration = Math.max(1, groupSpan.endFrames - groupSpan.startFrames);
  const qOpts = quantizeOpts(clip);
  const quantizedFrame = quantizeFrame(rawRelative, {
    ...qOpts,
    ...(clip.loop ? { durationFrames: groupDuration } : {}),
  });
  if (quantizedFrame === null) return;
  const remappedTrack = (clip as { readonly timeRemap?: readonly unknown[] }).timeRemap;
  const remappedSeconds = remappedTrack && remappedTrack.length > 0
    ? resolveAnimatedProp<number>(remappedTrack, quantizedFrame, context.conversion.fpsFloat)
    : undefined;
  const relativeFrame = typeof remappedSeconds === "number" && Number.isFinite(remappedSeconds)
    ? Math.max(0, Math.round(remappedSeconds * context.conversion.fpsFloat))
    : quantizedFrame;

  const childContext: RenderContext = {
    ...context,
    frame: relativeFrame,
    time: relativeFrame / context.conversion.fpsFloat,
  };

  const visualChildren = clip.children.filter((c): c is VisualClip => !isAudioLike(c));
  const rig = buildClipRigResolution(
    visualChildren,
    relativeFrame,
    context.composition.fps,
    context.conversion,
    fullWidth,
    fullHeight,
    getCompositionVisualClips(context.composition, context.session),
  );
  const groupRec = clip as GroupClip;
  const solvedSkeleton = groupRec.skeleton && groupRec.skeleton.length > 0
    ? poseTransforms(groupRec.skeleton, groupRec.pose ?? {}, { x: 0, y: 0 })
    : null;

  const activeEntries = visualChildren
    .map((child, declIdx) => {
      if (child.muted === true) return null;
      const span = computeClipSpan(child as Clip, context.conversion);
      if (relativeFrame < span.startFrames || relativeFrame >= span.endFrames) return null;
      const baseChildFrame = rig.getBaseFrame(child, relativeFrame, span.startFrames);
      if (baseChildFrame === null) return null;
      const activeChild = resolveClipKeyframes(child, baseChildFrame, context.composition.fps);
      const boneName = activeChild.attachBone;
      const boneTr = boneName && solvedSkeleton ? solvedSkeleton.worldTransforms[boneName] : undefined;
      const zOrder = activeChild.zIndex ?? boneTr?.zIndex ?? 0;
      const baseAncestor = rig.getAncestorMatrix(child);
      let combinedAncestor = baseAncestor;
      if (boneTr) {
        const cosB = Math.cos(boneTr.worldAngle);
        const sinB = Math.sin(boneTr.worldAngle);
        const boneMat: Matrix2D = [cosB, sinB, -sinB, cosB, boneTr.start.x, boneTr.start.y];
        combinedAncestor = baseAncestor === IDENTITY_MATRIX ? boneMat : multiplyMatrices(baseAncestor, boneMat);
      }
      return { child, activeChild, baseChildFrame, combinedAncestor, zOrder, declIdx };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => a.zOrder - b.zOrder || a.declIdx - b.declIdx);

  for (const { child, activeChild, baseChildFrame, combinedAncestor } of activeEntries) {
    const childLocalContext: RenderContext =
      baseChildFrame === relativeFrame
        ? childContext
        : { ...childContext, frame: baseChildFrame, time: baseChildFrame / context.conversion.fpsFloat };
    const ancestorMatrix = combinedAncestor;
    const scale = context.resolutionScale ?? 1;

    if (activeChild.type === "adjustment" && targetCanvas) {
      await renderAdjustmentClipLayer({
        targetCtx,
        captureCanvas: targetCanvas,
        clip: activeChild,
        opacity: activeChild.opacity ?? 1,
        context: childLocalContext,
        seed,
        drawClipFn,
        logicalWidth: fullWidth,
        logicalHeight: fullHeight,
        captureOffsetX: boxOffsetX,
        captureOffsetY: boxOffsetY,
        targetOffsetX: boxOffsetX,
        targetOffsetY: boxOffsetY,
        resolutionScale: scale,
      });
      continue;
    }

    const wantsStaticPart =
      context.cache?.staticLayers !== false &&
      context.session?.staticLayerCache !== undefined &&
      scale === 1 &&
      ancestorMatrix === IDENTITY_MATRIX &&
      !childNeedsIsolation(activeChild, childLocalContext) &&
      (activeChild.staticCache === true || activeChild.cacheStrategy === "static-part") &&
      isClipStatic(activeChild, childLocalContext);

    if (wantsStaticPart) {
      const partBounds = measureClipBounds(child, {
        width: fullWidth, height: fullHeight, frame: baseChildFrame, time: baseChildFrame / context.conversion.fpsFloat,
        session: context.session, composition: context.composition,
      });
      if (partBounds && partBounds.width > 0 && partBounds.height > 0) {
        const padded = padBounds1px(partBounds, fullWidth, fullHeight);
        await ensureStaticCacheAsset(activeChild, childLocalContext);
        const plateKey = `part:${buildStaticLayerKey(activeChild, padded, childLocalContext)}`;
        let plate = context.session.staticLayerCache.get(plateKey);
        if (!plate) {
          const plateCanvas = createCanvas(padded.width, padded.height);
          const plateCtx = createContext(plateCanvas);
          plateCtx.save();
          plateCtx.translate(-padded.x, -padded.y);
          await drawClipFn(plateCtx, activeChild, childLocalContext, seed, "direct");
          plateCtx.restore();
          plate = { canvas: plateCanvas, bounds: padded };
          context.session.staticLayerCache.set(plateKey, plate);
        }
        targetCtx.save();
        if (boxOffsetX !== 0 || boxOffsetY !== 0) targetCtx.translate(-boxOffsetX, -boxOffsetY);
        const plateAlpha = typeof activeChild.opacity === "number" ? activeChild.opacity : 1;
        if (plateAlpha < 1) targetCtx.globalAlpha *= plateAlpha;
        const plateBlend = resolveBlendMode(activeChild.blendMode ?? activeChild.blend);
        if (plateBlend !== "source-over") targetCtx.globalCompositeOperation = plateBlend as never;
        targetCtx.drawImage(plate.canvas, plate.bounds.x, plate.bounds.y);
        targetCtx.restore();
        continue;
      }
    }

    if (!childNeedsIsolation(activeChild, childLocalContext)) {
      targetCtx.save();
      if (boxOffsetX !== 0 || boxOffsetY !== 0) targetCtx.translate(-boxOffsetX, -boxOffsetY);
      applyMatrixToContext(targetCtx, ancestorMatrix);
      await drawClipFn(targetCtx, activeChild, childLocalContext, seed, "direct");
      targetCtx.restore();
      continue;
    }

    const physFullW = Math.max(1, Math.round(fullWidth * scale));
    const physFullH = Math.max(1, Math.round(fullHeight * scale));
    const childEntry = context.session.acquireBoundedLayer(physFullW, physFullH, {
      dirty: { x: 0, y: 0, width: physFullW, height: physFullH },
    });
    try {
      childEntry.ctx.save();
      if (scale !== 1) childEntry.ctx.setTransform(scale, 0, 0, scale, 0, 0);
      await drawClipFn(childEntry.ctx, activeChild, childLocalContext, seed, "layer");
      childEntry.ctx.restore();
      const withEffects = applyEffects(childEntry.canvas, activeChild, childLocalContext, undefined, undefined, {
        width: physFullW,
        height: physFullH,
      });
      const visual = evaluateClipVisual({
        clipCanvas: withEffects,
        clip: activeChild,
        context: childLocalContext,
        underlying: null,
      });
      const mask = getMask(activeChild, fullWidth, fullHeight);
      const matte = await resolveClipMatte(activeChild, childLocalContext, seed, drawClipFn);
      targetCtx.save();
      if (boxOffsetX !== 0 || boxOffsetY !== 0) targetCtx.translate(-boxOffsetX, -boxOffsetY);
      applyMatrixToContext(targetCtx, ancestorMatrix);
      compositeLayers(
        targetCtx,
        [
          {
            canvas: visual,
            opacity: activeChild.opacity ?? 1,
            blendMode: resolveBlendMode(activeChild.blendMode ?? activeChild.blend),
            transform: createDefaultTransform(),
            mask,
            matte,
            sourceRect: { x: 0, y: 0, width: physFullW, height: physFullH },
            destRect: { x: 0, y: 0, width: fullWidth, height: fullHeight },
          },
        ],
        fullWidth,
        fullHeight,
        undefined,
        context.session,
      );
      targetCtx.restore();
    } finally {
      context.session.releaseBoundedLayer(childEntry);
    }
  }
}

/** Draws a passthrough group directly onto the caller's matrix stack with zero offscreen allocations. */
export async function drawGroupMatrixStack(
  ctx: SKRSContext2D,
  clip: VisualClip & { readonly children: readonly Clip[] },
  bounds: Rect,
  transform: Parameters<typeof applyTransform>[1],
  context: RenderContext,
  seed: number,
  drawClipFn: DrawClipFn,
): Promise<void> {
  ctx.save();
  applyTransform(ctx, transform, bounds.width, bounds.height);
  await renderGroupChildren(ctx, null, clip, context, seed, drawClipFn, 0, 0);
  ctx.restore();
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
  const local = groupBounds(clip as GroupClip, {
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
  const scale = context.resolutionScale ?? 1;
  const physWidth = Math.max(1, Math.round(width * scale));
  const physHeight = Math.max(1, Math.round(height * scale));
  const groupEntry = context.session.acquireBoundedLayer(physWidth, physHeight, {
    dirty: { x: 0, y: 0, width: physWidth, height: physHeight },
  });

  try {
    groupEntry.ctx.save();
    if (scale !== 1) groupEntry.ctx.setTransform(scale, 0, 0, scale, 0, 0);
    await renderGroupChildren(groupEntry.ctx, groupEntry.canvas, clip, context, seed, drawClipFn, box.x, box.y);
    groupEntry.ctx.restore();
    return {
      canvas: groupEntry.canvas,
      x: box.x,
      y: box.y,
      width,
      height,
      physWidth,
      physHeight,
      release: () => context.session.releaseBoundedLayer(groupEntry),
    };
  } catch (error) {
    context.session.releaseBoundedLayer(groupEntry);
    throw error;
  }
}
