import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type {
  VisualClip,
  SceneClip,
  Timeline,
  Clip,
  AudioClip,
  SoundClip,
  TtsClip,
  SubtitleClip,
  Model3dClip,
  MultiCameraClip,
  GradientMeshClip,
  MeshWarpClip,
  Text3dClip,
  GroupClip,
} from "../core/types/index.js";
import { computeClipSpan, CLIP_TYPES } from "../core/validation/timeline.js";
import { resolveClipKeyframes } from "../core/keyframes/engine.js";
import { createError, ErrorCode } from "../errors/index.js";
import { applyBlendMode, applyTransform, createDefaultTransform, type ShapeDrawParams, type Rect } from "./shapes/index.js";
import { createCanvas, createContext, clearCanvas, compositeLayers } from "./composite/engine.js";
import { renderSubtitles } from "../subtitles/render.js";
import {
  type RenderContext,
  REJECTED_CLIP_TYPES,
  SUPPORTED_VISUAL_CLIP_TYPES,
} from "./engine-types.js";
import {
  getClipTransform,
  resolveBlendMode,
  toRgba,
  toStroke,
  toShadow,
  getClipFill,
  getClipStroke,
  getClipShadow,
  getMask,
  getMatte,
} from "./shapes-render.js";
import { drawSolidOrShapeClip } from "./clip-shapes.js";
import { drawImageClip, drawVideoClip, drawSvgClip } from "./clip-visual.js";
import { drawTextClip } from "./clip-text.js";
import { measureClipDrawBounds, measureGroupLocalBounds } from "./bounds/index.js";
import { drawModel3dClip, drawMultiCameraClip, drawText3dClip } from "./clip-3d.js";
import { drawAudioVisualizerClip } from "./clip-audio-reactive.js";
import {
  drawParticleClip,
  drawNoiseClip,
  drawChromaKeyClip,
  drawDataVizClip,
  drawStickerClip,
  drawGradientMeshClip,
  drawMeshWarpClip,
} from "./clip-generators.js";
import { drawCanvasClip } from "./clip-canvas.js";
import { applyEffects, evaluateClipVisual } from "./clip-effects.js";

export function isAudioClip(clip: { type: string }): clip is AudioClip | SoundClip | TtsClip {
  return clip.type === "audio" || clip.type === "sound" || clip.type === "tts";
}

export interface GroupRender {
  readonly canvas: Canvas;
  readonly x: number;
  readonly y: number;
}

export async function drawGroupClip(
  ctx: SKRSContext2D,
  clip: VisualClip & { children: readonly VisualClip[] },
  context: RenderContext,
  seed: number,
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
  const groupCanvas = createCanvas(width, height);
  const groupCtx = createContext(groupCanvas);
  clearCanvas(groupCtx, width, height);
  groupCtx.save();
  groupCtx.translate(-box.x, -box.y);

  const groupStart = computeClipSpan(clip, context.conversion).startFrames;
  const relativeFrame = context.frame - groupStart;
  const childContext: RenderContext = {
    ...context,
    frame: relativeFrame,
    time: relativeFrame / context.conversion.fpsFloat,
  };

  for (const child of clip.children) {
    if (isAudioClip(child)) continue;
    const span = computeClipSpan(child as Clip, context.conversion);
    if (relativeFrame < span.startFrames || relativeFrame >= span.endFrames) continue;
    const activeChild = resolveClipKeyframes(child as VisualClip, relativeFrame, context.composition.fps);
    // Note: child opacity is composited here; drawClip paints at full opacity
    const childCanvas = createCanvas(fullWidth, fullHeight);
    const childCtx = createContext(childCanvas);
    clearCanvas(childCtx, fullWidth, fullHeight);
    await drawClip(childCtx, activeChild, childContext, seed);
    groupCtx.save();
    applyBlendMode(groupCtx, resolveBlendMode(activeChild.blend));
    groupCtx.globalAlpha = activeChild.opacity ?? 1;
    groupCtx.drawImage(childCanvas, 0, 0);
    groupCtx.restore();
  }
  groupCtx.restore();

  return { canvas: groupCanvas, x: box.x, y: box.y };
}

export async function drawSceneClip(
  ctx: SKRSContext2D,
  clip: SceneClip,
  bounds: Rect,
  params: ShapeDrawParams,
  context: RenderContext,
  seed: number,
): Promise<void> {
  const nestedTimeline =
    clip.timeline ??
    (context.composition.scenes ? (context.composition.scenes as Record<string, Timeline>)[clip.ref] : undefined);
  if (!nestedTimeline) {
    throw createError(ErrorCode.CC3007, {
      reason: `Scene "${clip.ref}" not found in composition scenes`,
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

  const sceneCanvas = createCanvas(width, height);
  const sceneCtx = createContext(sceneCanvas);
  clearCanvas(sceneCtx, width, height);
  const clipBuffer = createCanvas(width, height);

  for (const track of nestedTimeline.tracks) {
    if (track.kind === "audio" || track.kind === "subtitle") continue;
    if (track.muted === true) continue;
    const ordered = track.clips
      .map((c, order) => ({ clip: c, order, span: computeClipSpan(c as Clip, context.conversion) }))
      .filter((e) => e.span.startFrames <= nestedFrame && nestedFrame < e.span.endFrames)
      .sort((a, b) => a.span.startFrames - b.span.startFrames || a.order - b.order);

    for (const { clip: nestedClip } of ordered) {
      if (isAudioClip(nestedClip as { type: string })) continue;
      const activeClip = resolveClipKeyframes(nestedClip as VisualClip, nestedFrame, context.composition.fps);
      const clipCtx = createContext(clipBuffer);
      clearCanvas(clipCtx, width, height);
      await drawClip(clipCtx, activeClip, nestedContext, seed);
      const withEffects = applyEffects(clipBuffer, activeClip, nestedContext);
      const finalCanvas = evaluateClipVisual({ clipCanvas: withEffects, clip: activeClip, context: nestedContext, underlying: null });
      const mask = getMask(activeClip, width, height);
      const matte = getMatte(activeClip, width, height);
      const trackOpacity = typeof track.opacity === "number" ? track.opacity : 1;
      compositeLayers(
        sceneCtx,
        [{
          canvas: finalCanvas,
          opacity: (activeClip.opacity ?? 1) * trackOpacity,
          blendMode: resolveBlendMode(activeClip.blend ?? track.blend),
          transform: createDefaultTransform(),
          mask,
          matte,
        }],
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
}

export async function drawClip(
  ctx: SKRSContext2D,
  clip: VisualClip,
  context: RenderContext,
  seed: number,
): Promise<void> {
  const bounds = measureClipDrawBounds(clip, {
    width: context.width,
    height: context.height,
    frame: context.frame,
    time: context.time,
    session: context.session,
    composition: context.composition,
  });
  const transform = getClipTransform(clip, bounds.width, bounds.height);
  const blendMode = resolveBlendMode(clip.blend);
  const fill = toRgba(getClipFill(clip), 1);
  const stroke = toStroke(getClipStroke(clip));
  const shadow = toShadow(getClipShadow(clip));
  const params: ShapeDrawParams = { transform, opacity: 1, blendMode, fill, stroke, shadow };

  const mask = getMask(clip, bounds.width, bounds.height);

  ctx.save();
  applyBlendMode(ctx, blendMode);
  if (clip.dropShadow) {
    ctx.shadowColor = clip.dropShadow.color;
    ctx.shadowBlur = clip.dropShadow.blur;
    ctx.shadowOffsetX = clip.dropShadow.offsetX ?? 0;
    ctx.shadowOffsetY = clip.dropShadow.offsetY ?? 8;
  }

  if (mask) {
    ctx.beginPath();
    if (mask.shape.kind === "rectangle") {
      ctx.rect(mask.shape.x, mask.shape.y, mask.shape.width, mask.shape.height);
    } else if (mask.shape.kind === "ellipse") {
      ctx.ellipse(
        mask.shape.cx,
        mask.shape.cy,
        mask.shape.radiusX,
        mask.shape.radiusY,
        0,
        0,
        Math.PI * 2,
      );
    }
    if (mask.invert) {
      ctx.rect(0, 0, bounds.width, bounds.height);
      ctx.clip("evenodd");
    } else {
      ctx.clip();
    }
  }

  switch (clip.type) {
    case "solid":
    case "shape":
      await drawSolidOrShapeClip(ctx, clip, bounds, params);
      break;
    case "text":
      drawTextClip(ctx, clip, bounds, transform, 1, context.composition.lang);
      break;
    case "image":
      await drawImageClip(ctx, clip as VisualClip & { src: string }, bounds, params, context);
      break;
    case "video":
      await drawVideoClip(ctx, clip as VisualClip & { src: string }, bounds, params, context);
      break;
    case "group": {
      const group = await drawGroupClip(
        ctx,
        clip as VisualClip & { children: readonly VisualClip[] },
        context,
        seed,
      );
      ctx.save();
      applyTransform(ctx, transform, bounds.width, bounds.height);
      ctx.drawImage(group.canvas, group.x, group.y);
      ctx.restore();
      break;
    }
    case "scene":
      await drawSceneClip(ctx, clip as SceneClip, bounds, params, context, seed);
      break;
    case "component":
      throw createError(ErrorCode.CC3007, {
        reason: `Unsupported clip type "component" (clip "${clip.name ?? "unnamed"}"): flatten the component into the timeline or render it directly`,
      });
    case "subtitle":
      await renderSubtitles(ctx, [clip as SubtitleClip], context.time, bounds.width, bounds.height);
      break;
    case "model3d":
      await drawModel3dClip(ctx, clip as Model3dClip, bounds, params, context);
      break;
    case "multiCamera":
      await drawMultiCameraClip(ctx, clip as MultiCameraClip, bounds, params, context);
      break;
    case "svg":
      await drawSvgClip(ctx, clip, bounds, params);
      break;
    case "particle":
      drawParticleClip(ctx, clip, params, context);
      break;
    case "noise":
      drawNoiseClip(ctx, clip, params, context);
      break;
    case "audioVisualizer":
      await drawAudioVisualizerClip(ctx, clip, params, context);
      break;
    case "chromakey":
      await drawChromaKeyClip(ctx, clip, bounds, params, context);
      break;
    case "dataViz":
      drawDataVizClip(ctx, clip as never, bounds, params, context);
      break;
    case "sticker":
      drawStickerClip(ctx, clip as never, bounds, params);
      break;
    case "gradient-mesh":
      drawGradientMeshClip(ctx, clip as GradientMeshClip, bounds, params);
      break;
    case "meshwarp":
      await drawMeshWarpClip(ctx, clip as MeshWarpClip, bounds, params, context);
      break;
    case "text3d":
      drawText3dClip(ctx, clip as Text3dClip, bounds, params);
      break;
    case "canvas":
      await drawCanvasClip(ctx, clip, bounds, params, context, seed);
      break;
    case "adjustment":
      break;
    default: {
      const unsupported = (clip as { type: string }).type;
      throw createError(ErrorCode.CC1014, {
        kind: "clip type",
        name: unsupported,
        available: SUPPORTED_VISUAL_CLIP_TYPES.join(", "),
      });
    }
  }
  ctx.restore();
}

export function clipCoverageIssues(): string[] {
  const covered = new Set<string>([...SUPPORTED_VISUAL_CLIP_TYPES, ...REJECTED_CLIP_TYPES, "audio", "sound", "tts"]);
  return [...CLIP_TYPES]
    .filter((type) => !covered.has(type))
    .map((type) => `clip type "${type}" is neither renderable nor rejected at validation`);
}
