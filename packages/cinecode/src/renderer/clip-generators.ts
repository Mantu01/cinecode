import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type { ChromaKeyClip, MeshWarpClip } from "../core/types/index.js";
import type { Rect, ShapeDrawParams } from "./shapes/index.js";
import { createDefaultTransform, applyTransform } from "./shapes/index.js";
import { chromaKeyEffect } from "../effects/chroma-key.js";
import { createEffectInput } from "../effects/engine.js";
import {
  createWarpGrid,
  applyWarpDisplacements,
  computeAnimatedWarp,
  applyWarp,
  isIdentityWarp,
} from "../warp/index.js";
import { getFallbackSession, type RenderSession } from "./session.js";
import type { RenderContext } from "./engine-types.js";
import { getVideoMetadata, extractVideoFrameCanvas, loadCachedImage } from "./video-cache.js";

export {
  drawDataVizClip,
  drawGradientMeshClip,
  drawNoiseClip,
  drawParticleClip,
  drawStickerClip,
  elapsedSinceClipStart,
} from "./clip-procedural.js";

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
    const extracted = await extractVideoFrameCanvas(src, context, clip);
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
    createEffectInput(sourceCanvas, sourceCanvas.getContext("2d"), context.time, context.seed, context.session),
    {
      keyColor: clip.keyColor,
      similarity: clip.similarity,
      spillSuppress: clip.spillSuppress,
      softness: clip.softness,
    },
  );

  let sx = 0, sy = 0, sw = srcWidth, sh = srcHeight;
  if (clip.crop) {
    sx = clip.crop.x;
    sy = clip.crop.y;
    sw = clip.crop.width;
    sh = clip.crop.height;
  }

  let dx = 0, dy = 0, dw = bounds.width, dh = bounds.height;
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
  } else if (fit === "none") {
    dw = sw;
    dh = sh;
    dx = (bounds.width - dw) / 2;
    dy = (bounds.height - dh) / 2;
  }

  ctx.save();
  if (params.transform) {
    applyTransform(ctx, { ...createDefaultTransform(), ...params.transform }, bounds.width, bounds.height);
  }
  ctx.beginPath();
  ctx.rect(0, 0, bounds.width, bounds.height);
  ctx.clip();
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, dx, dy, dw, dh);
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
    const extracted = await extractVideoFrameCanvas(src, context, clip);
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
      : applyWarpDisplacements(createWarpGrid(cols, rows, srcWidth, srcHeight), clip.warpPoints ?? []);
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
  applyTransform(ctx, { ...createDefaultTransform(), ...params.transform }, bounds.width, bounds.height);
  ctx.beginPath();
  ctx.rect(0, 0, bounds.width, bounds.height);
  ctx.clip();
  if ((params.opacity ?? 1) < 1) ctx.globalAlpha *= params.opacity ?? 1;
  if (isIdentityWarp(rawGrid)) {
    ctx.drawImage(sourceCanvas, 0, 0, bounds.width, bounds.height);
  } else {
    const warped = applyWarp(sourceCanvas, grid, outWidth, outHeight);
    ctx.drawImage(warped, 0, 0, bounds.width, bounds.height);
  }
  ctx.restore();
}
