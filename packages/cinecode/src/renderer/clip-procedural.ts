import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type { ParticleClip, NoiseClip, GradientMeshClip } from "../core/types/index.js";
import type { Rect, ShapeDrawParams } from "./shapes/index.js";
import { createDefaultTransform, applyTransform } from "./shapes/index.js";
import { createContext, clearCanvas } from "./composite/engine.js";
import { resolveEmitterConfig } from "../particles/types.js";
import { getParticleContext, updateParticleContext } from "../particles/emitter.js";
import { renderParticles } from "../particles/render.js";
import { drawMeshGradient, generateRegularAnchors } from "./gradients.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { getFallbackSession } from "./session.js";
import type { RenderContext } from "./engine-types.js";
import { makeNoiseFill } from "./noise.js";

function getNoiseTextureCanvas(
  clip: NoiseClip,
  width: number,
  height: number,
  context: RenderContext,
): Canvas {
  const seed = clip.params.seed ?? context.seed;
  const animSpeed = clip.params.animationSpeed ?? 0;
  const isAnimated = clip.params.dimensions === 3 && animSpeed !== 0;
  const params = { ...clip.params, seed };
  if (isAnimated) {
    return makeNoiseFill(params, width, height, context.time);
  }
  const key = [
    width,
    height,
    clip.params.kind,
    clip.params.dimensions,
    clip.params.scale,
    clip.params.offsetX ?? 0,
    clip.params.offsetY ?? 0,
    seed,
    clip.params.outputType ?? "luminance",
  ].join("|");
  const cache = (context.session ?? getFallbackSession()).noiseTextureCache;
  let cached = cache.get(key);
  if (!cached) {
    cached = makeNoiseFill(params, width, height, 0);
    cache.set(key, cached);
  }
  return cached;
}

export function drawParticleClip(
  ctx: SKRSContext2D,
  clip: ParticleClip,
  params: ShapeDrawParams,
  context: RenderContext,
): void {
  const width = Math.max(1, Math.round(clip.width ?? context.width));
  const height = Math.max(1, Math.round(clip.height ?? context.height));
  const config = resolveEmitterConfig(clip.params, clip.seed);
  const particleContext = getParticleContext(clip, context.frame);
  const elapsed = elapsedSinceClipStart(clip, context);
  const state = updateParticleContext(particleContext, elapsed, context.frame, config, {
    width,
    height,
  });

  const temp = (context.session ?? getFallbackSession()).getParticleCanvas(width, height);
  const tempCtx = createContext(temp);
  clearCanvas(tempCtx, width, height);
  renderParticles(tempCtx, state, config.blending, clip.params.debug === true ? { debugMode: true, viewport: { width, height } } : {});

  ctx.save();
  applyTransform(ctx, { ...createDefaultTransform(), ...params.transform }, width, height);
  ctx.drawImage(temp, 0, 0, width, height);
  ctx.restore();
}

export function elapsedSinceClipStart(clip: ParticleClip, context: RenderContext): number {
  const span = computeClipSpan(clip, context.conversion);
  const elapsed = (context.frame - span.startFrames) / context.conversion.fpsFloat;
  return Math.max(0, elapsed);
}

export function drawNoiseClip(
  ctx: SKRSContext2D,
  clip: NoiseClip,
  params: ShapeDrawParams,
  context: RenderContext,
): void {
  const width = Math.max(1, Math.round(clip.width ?? context.width));
  const height = Math.max(1, Math.round(clip.height ?? context.height));
  const texture = getNoiseTextureCanvas(clip, width, height, context);
  ctx.save();
  applyTransform(ctx, { ...createDefaultTransform(), ...params.transform }, width, height);
  if ((params.opacity ?? 1) < 1) ctx.globalAlpha *= params.opacity ?? 1;
  ctx.drawImage(texture, 0, 0, width, height);
  ctx.restore();
}

export function drawGradientMeshClip(
  ctx: SKRSContext2D,
  clip: GradientMeshClip,
  bounds: Rect,
  params: ShapeDrawParams,
): void {
  const anchors =
    clip.anchors.length > 0
      ? clip.anchors
      : generateRegularAnchors(Math.max(1, clip.gridCols), Math.max(1, clip.gridRows), [
          "#2196f3",
          "#4caf50",
          "#ff9800",
          "#e91e63",
        ]);
  ctx.save();
  applyTransform(
    ctx,
    { ...createDefaultTransform(), ...params.transform },
    bounds.width,
    bounds.height,
  );
  ctx.beginPath();
  ctx.rect(0, 0, bounds.width, bounds.height);
  ctx.clip();
  if ((params.opacity ?? 1) < 1) ctx.globalAlpha *= params.opacity ?? 1;
  drawMeshGradient(ctx, Math.max(1, Math.round(bounds.width)), Math.max(1, Math.round(bounds.height)), anchors);
  ctx.restore();
}
