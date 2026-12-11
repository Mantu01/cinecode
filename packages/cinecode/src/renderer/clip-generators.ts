import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type {
  VisualClip,
  Clip,
  ParticleClip,
  NoiseClip,
  ChromaKeyClip,
  GradientMeshClip,
  MeshWarpClip,
} from "../core/types/index.js";
import type { Rect, ShapeDrawParams } from "./shapes/index.js";
import { createDefaultTransform, applyTransform } from "./shapes/index.js";
import { createContext, clearCanvas } from "./composite/engine.js";
import { resolveEmitterConfig } from "../particles/types.js";
import { getParticleContext, updateParticleContext } from "../particles/context.js";
import { renderParticles } from "../particles/render.js";
import { chromaKeyEffect } from "../effects/chroma-key.js";
import { createEffectInput } from "../effects/engine.js";
import { layoutChart, interpolateChartData, drawChart, drawNoData } from "../dataviz/index.js";
import { drawSticker } from "../stickers/index.js";
import { drawMeshGradient, generateRegularAnchors } from "../gradients/index.js";
import {
  createWarpGrid,
  applyWarpDisplacements,
  computeAnimatedWarp,
  applyWarp,
  isIdentityWarp,
} from "../warp/index.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { getFallbackSession, type RenderSession } from "./session.js";
import type { RenderContext } from "./engine-types.js";
import { getVideoMetadata, extractVideoFrameCanvas, loadCachedImage } from "./video-cache.js";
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
  ctx.globalAlpha = params.opacity ?? 1;
  ctx.drawImage(texture, 0, 0, width, height);
  ctx.restore();
}

export function getChromaKeyCanvas(width: number, height: number, session?: RenderSession): Canvas {
  return (session ?? getFallbackSession()).getChromaKeyCanvas(width, height);
}

export async function drawChromaKeyClip(
  ctx: SKRSContext2D,
  clip: ChromaKeyClip,
  bounds: Rect,
  params: ShapeDrawParams,
  context: RenderContext,
): Promise<void> {
  const src = clip.src;
  let sourceCanvas: Canvas;
  let srcWidth: number;
  let srcHeight: number;
  const mediaCache = context.session.mediaCache;
  const isVideo = mediaCache !== null && (await getVideoMetadata(src, mediaCache)) !== null;
  if (isVideo) {
    const extracted = await extractVideoFrameCanvas(
      src,
      context,
      clip,
    );
    sourceCanvas = extracted.canvas;
    srcWidth = extracted.width;
    srcHeight = extracted.height;
  } else {
    const imgCanvas = await loadCachedImage(src, context.session);
    srcWidth = imgCanvas.width;
    srcHeight = imgCanvas.height;
    sourceCanvas = getChromaKeyCanvas(srcWidth, srcHeight, context.session);
    const sourceCtx = sourceCanvas.getContext("2d");
    sourceCtx.clearRect(0, 0, srcWidth, srcHeight);
    sourceCtx.drawImage(imgCanvas, 0, 0);
  }

  chromaKeyEffect.apply(
    createEffectInput(sourceCanvas, sourceCanvas.getContext("2d"), context.time, context.seed),
    {
      keyColor: clip.keyColor,
      similarity: clip.similarity,
      spillSuppress: clip.spillSuppress,
      softness: clip.softness,
    },
  );

  let sx = 0,
    sy = 0,
    sw = srcWidth,
    sh = srcHeight;
  if (clip.crop) {
    sx = clip.crop.x;
    sy = clip.crop.y;
    sw = clip.crop.width;
    sh = clip.crop.height;
  }

  let dx = 0,
    dy = 0,
    dw = bounds.width,
    dh = bounds.height;
  const fit = clip.fit ?? "cover";
  if (fit === "contain") {
    const scale = Math.min(bounds.width / sw, bounds.height / sh);
    dw = sw * scale;
    dh = sh * scale;
    dx = (bounds.width - dw) / 2;
    dy = (bounds.height - dh) / 2;
  } else if (fit === "cover") {
    const scale = Math.max(bounds.width / sw, bounds.height / sh);
    dw = sw * scale;
    dh = sh * scale;
    dx = (bounds.width - dw) / 2;
    dy = (bounds.height - dh) / 2;
  } else if (fit === "fill") {
    dw = bounds.width;
    dh = bounds.height;
  } else if (fit === "none") {
    dw = sw;
    dh = sh;
    dx = (bounds.width - dw) / 2;
    dy = (bounds.height - dh) / 2;
  }

  ctx.save();
  if (params.transform)
    applyTransform(
      ctx,
      { ...createDefaultTransform(), ...params.transform },
      bounds.width,
      bounds.height,
    );
  ctx.beginPath();
  ctx.rect(0, 0, bounds.width, bounds.height);
  ctx.clip();
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, dx, dy, dw, dh);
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
  ctx.globalAlpha = params.opacity ?? 1;
  drawMeshGradient(ctx, Math.max(1, Math.round(bounds.width)), Math.max(1, Math.round(bounds.height)), anchors);
  ctx.restore();
}

export async function drawMeshWarpClip(
  ctx: SKRSContext2D,
  clip: MeshWarpClip,
  bounds: Rect,
  params: ShapeDrawParams,
  context: RenderContext,
): Promise<void> {
  const src = clip.src;
  let sourceCanvas: Canvas;
  const mediaCache = context.session.mediaCache;
  const metadata = mediaCache !== null ? await getVideoMetadata(src, mediaCache) : null;
  if (metadata !== null) {
    const extracted = await extractVideoFrameCanvas(
      src,
      context,
      clip,
    );
    sourceCanvas = extracted.canvas;
  } else {
    sourceCanvas = await loadCachedImage(src, context.session);
  }

  const cols = Math.max(1, Math.round(clip.cols));
  const rows = Math.max(1, Math.round(clip.rows));
  const outWidth = Math.max(1, Math.round(bounds.width));
  const outHeight = Math.max(1, Math.round(bounds.height));
  const srcWidth = Math.max(1, sourceCanvas.width);
  const srcHeight = Math.max(1, sourceCanvas.height);
  const rawGrid =
    clip.animated === true
      ? computeAnimatedWarp(context.time, cols, rows, srcWidth, srcHeight)
      : applyWarpDisplacements(
          createWarpGrid(cols, rows, srcWidth, srcHeight),
          clip.warpPoints ?? [],
        );
  const sx = outWidth / srcWidth;
  const sy = outHeight / srcHeight;
  const grid =
    sx === 1 && sy === 1
      ? rawGrid
      : {
          ...rawGrid,
          cells: rawGrid.cells.map((cell) => ({
            ...cell,
            dstPoints: cell.dstPoints.map((pt) => ({ x: pt.x * sx, y: pt.y * sy })) as unknown as typeof cell.dstPoints,
          })),
        };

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
  ctx.globalAlpha = params.opacity ?? 1;
  if (isIdentityWarp(rawGrid)) {
    ctx.drawImage(sourceCanvas, 0, 0, bounds.width, bounds.height);
  } else {
    const warped = applyWarp(
      sourceCanvas,
      grid,
      outWidth,
      outHeight,
    );
    ctx.drawImage(warped, 0, 0, bounds.width, bounds.height);
  }
  ctx.restore();
}
