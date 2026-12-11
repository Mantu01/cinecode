import type { SKRSContext2D } from "@napi-rs/canvas";
import type {
  VisualClip,
  SceneClip,
  SubtitleClip,
  Model3dClip,
  MultiCameraClip,
  GradientMeshClip,
  MeshWarpClip,
  Text3dClip,
  ComponentClip,
} from "../core/types/index.js";
import { expandComponentClip, listComponentDefs } from "../core/define/component-expand.js";
import { CLIP_TYPES } from "../core/validation/timeline.js";
import { createError, ErrorCode } from "../errors/index.js";
import { applyBlendMode, applyTransform, type ShapeDrawParams } from "./shapes/index.js";
import { applyMaskToContext } from "./composite/mask.js";
import { drawGroupClip, drawSceneClip, type GroupRender } from "./clip-containers.js";
export { drawGroupClip, drawSceneClip, type GroupRender };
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
} from "./shapes-render.js";
import { drawSolidOrShapeClip } from "./clip-shapes.js";
import { drawImageClip, drawVideoClip, drawSvgClip } from "./clip-visual.js";
import { drawTextClip } from "./clip-text.js";
import { measureClipDrawBounds } from "./bounds/index.js";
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

export function isAudioClip(clip: { type: string }): clip is VisualClip & { type: "audio" | "sound" | "tts" } {
  return clip.type === "audio" || clip.type === "sound" || clip.type === "tts";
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
  const fill = toRgba(getClipFill(clip, context.session), 1);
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
    applyMaskToContext(ctx, mask, bounds.width, bounds.height);
  }

  switch (clip.type) {
    case "solid":
    case "shape":
      await drawSolidOrShapeClip(ctx, clip, bounds, params, context.session);
      break;
    case "text":
      drawTextClip(ctx, clip, bounds, transform, 1, context.composition.lang, context.session);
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
        drawClip,
      );
      try {
        ctx.save();
        applyTransform(ctx, transform, bounds.width, bounds.height);
        ctx.drawImage(group.canvas, group.x, group.y);
        ctx.restore();
      } finally {
        group.release?.();
      }
      break;
    }
    case "scene":
      await drawSceneClip(ctx, clip as SceneClip, bounds, params, context, seed, drawClip);
      break;
    case "component": {
      const expanded = expandComponentClip(clip as ComponentClip);
      if (!expanded) {
        const compName = clip.name ?? (clip as { ref: string }).ref;
        throw createError(
          ErrorCode.CC3007,
          {
            kind: "component",
            id: `${compName} (ref "${(clip as { ref: string }).ref}")`,
            available: listComponentDefs().join(", ") || "none",
          },
          {
            location: clip.name ? { clip: clip.name } : undefined,
            fixHint: "Register with defineComponent(), flatten the component into the timeline, or render it directly.",
          },
        );
      }
      const rendered = await drawGroupClip(
        ctx,
        expanded.group as VisualClip & { children: readonly VisualClip[] },
        context,
        seed,
        drawClip,
      );
      try {
        ctx.save();
        applyTransform(ctx, transform, bounds.width, bounds.height);
        ctx.drawImage(rendered.canvas, rendered.x, rendered.y);
        ctx.restore();
      } finally {
        rendered.release?.();
      }
      break;
    }
    case "subtitle":
      await renderSubtitles(ctx, [clip as SubtitleClip], context.time, bounds.width, bounds.height, context.composition.fps);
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
      await drawText3dClip(ctx, clip as Text3dClip, bounds, params, context);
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
