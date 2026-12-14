import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type { VisualClip, Clip, ParticleClip, NoiseClip, GradientMeshClip } from "../core/types/index.js";
import type { Rect, ShapeDrawParams } from "./shapes/index.js";
import { createDefaultTransform, applyTransform } from "./shapes/index.js";
import { createContext, clearCanvas } from "./composite/engine.js";
import { resolveEmitterConfig } from "../particles/types.js";
import { getParticleContext, updateParticleContext } from "../particles/context.js";
import { renderParticles } from "../particles/render.js";
import { layoutChart, interpolateChartData, drawChart, drawNoData } from "../dataviz/index.js";
import { drawSticker } from "../stickers/index.js";
import { drawMeshGradient, generateRegularAnchors } from "../gradients/index.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { getFallbackSession } from "./session.js";
import type { RenderContext } from "./engine-types.js";
import { makeNoiseFill } from "../noise/index.js";

const STATIC_NOISE_CACHE = new Map<string, Canvas>();
const MAX_STATIC_NOISE_CACHE = 16;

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
  let cached = STATIC_NOISE_CACHE.get(key);
  if (!cached) {
    cached = makeNoiseFill(params, width, height, 0);
    if (STATIC_NOISE_CACHE.size >= MAX_STATIC_NOISE_CACHE) {
      const oldest = STATIC_NOISE_CACHE.keys().next().value;
      if (oldest !== undefined) STATIC_NOISE_CACHE.delete(oldest);
    }
    STATIC_NOISE_CACHE.set(key, cached);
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

export function drawDataVizClip(
  ctx: SKRSContext2D,
  clip: VisualClip & {
    data: readonly number[] | ReadonlyArray<{ label: string; value: number }>;
    chartType: "bar" | "line" | "scatter";
    colors?: readonly string[];
    showValues?: boolean;
    animDuration?: number;
  },
  bounds: Rect,
  params: ShapeDrawParams,
  context: RenderContext,
): void {
  const span = computeClipSpan(clip as unknown as Clip, context.conversion);
  const animDuration = clip.animDuration ?? 1;
  const progress =
    animDuration <= 0
      ? 1
      : Math.min(1, (context.time - span.startFrames / context.conversion.fpsFloat) / animDuration);
  const layout = layoutChart(clip.data, clip.chartType, bounds.width, bounds.height, {
    showValues: clip.showValues,
  });
  const animated = interpolateChartData(layout, progress);

  ctx.save();
  applyTransform(
    ctx,
    { ...createDefaultTransform(), ...params.transform },
    bounds.width,
    bounds.height,
  );
  if (clip.data.length === 0) {
    drawNoData(ctx, bounds.width, bounds.height);
    ctx.restore();
    return;
  }
  drawChart(ctx, animated, { colors: clip.colors, showValues: clip.showValues });
  ctx.restore();
}

export function drawStickerClip(
  ctx: SKRSContext2D,
  clip: VisualClip & { emoji: string; size: number; font?: string },
  bounds: Rect,
  params: ShapeDrawParams,
): void {
  const size = Math.min(clip.size, bounds.width, bounds.height);
  ctx.save();
  applyTransform(
    ctx,
    { ...createDefaultTransform(), ...params.transform },
    bounds.width,
    bounds.height,
  );
  drawSticker(ctx, clip.emoji, bounds.x, bounds.y, size, clip.font, params.opacity);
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
