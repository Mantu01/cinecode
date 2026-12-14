import { Canvas } from "@napi-rs/canvas";
import type { SKRSContext2D } from "@napi-rs/canvas";
import type { Rgba, Gradient } from "../color/types.js";
import type { BlendMode, Transform } from "../shapes/primitives.js";
import { applyBlendMode, applyFill, applyTransform } from "../shapes/primitives.js";
import type { RenderSession } from "../session-types.js";
import {
  applyMaskToContext,
  type Mask,
  type MaskShape,
} from "./mask.js";
export type { Mask, MaskShape };
import {
  canvasOperationForPorterDuff,
  compositeBuffers,
  premultiplyAlpha,
  unpremultiplyAlpha,
  type AlphaMode,
  type BufferCompositeOptions,
  type PorterDuffOperator,
} from "./porter-duff.js";

export interface CompositedLayer {
  readonly canvas: Canvas;
  readonly opacity: number;
  readonly blendMode: BlendMode;
  readonly transform: Transform;
  readonly mask?: Mask;
  readonly matte?: Matte;
  readonly operator?: PorterDuffOperator;
  readonly alphaMode?: AlphaMode;
  readonly sourceRect?: CompositeClipRect;
  readonly destRect?: CompositeClipRect;
}

export type MatteKind = "alpha" | "luminance" | "alpha-inverted" | "luma" | "luma-inverted";

export interface Matte {
  readonly kind: MatteKind;
  readonly source: Canvas;
}

export function createCanvas(width: number, height: number): Canvas {
  return new Canvas(width, height);
}

export function createContext(canvas: Canvas, colorType: "unorm8" | "float16" = "unorm8"): SKRSContext2D {
  if (colorType === "float16") {
    return canvas.getContext("2d", { alpha: true, colorSpace: "srgb", colorType: "float16" } as never);
  }
  return canvas.getContext("2d", { alpha: true, colorSpace: "srgb" });
}

export function paintBackground(
  ctx: SKRSContext2D,
  width: number,
  height: number,
  background?: string | Rgba | Gradient,
): void {
  if (!background || background === "transparent") return;
  if (typeof background === "string") {
    ctx.fillStyle = background;
  } else if ("r" in background) {
    ctx.fillStyle = `rgba(${background.r}, ${background.g}, ${background.b}, ${background.a})`;
  } else {
    applyFill(ctx, background, width, height);
  }
  ctx.fillRect(0, 0, width, height);
}

export function clearCanvas(
  ctx: SKRSContext2D,
  width: number,
  height: number,
  background?: string | Rgba | Gradient,
): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  paintBackground(ctx, width, height, background);
  ctx.restore();
}

export interface CompositeClipRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function compositeLayers(
  targetCtx: SKRSContext2D,
  layers: readonly CompositedLayer[],
  width: number,
  height: number,
  clipRect?: CompositeClipRect,
  session?: RenderSession,
): void {
  for (const layer of layers) {
    targetCtx.save();
    if (clipRect) {
      targetCtx.beginPath();
      targetCtx.rect(clipRect.x, clipRect.y, clipRect.width, clipRect.height);
      targetCtx.clip();
    }
    if (layer.operator !== undefined) {
      targetCtx.globalCompositeOperation = canvasOperationForPorterDuff(layer.operator);
    } else {
      applyBlendMode(targetCtx, layer.blendMode);
    }
    targetCtx.globalAlpha = layer.opacity;
    if (layer.mask) {
      applyMaskToContext(targetCtx, layer.mask, width, height);
    }
    if (layer.matte && layer.matte.source) {
      const layerEntry = session?.acquireBoundedLayer(width, height, {
        dirty: { x: 0, y: 0, width, height },
      });
      const layerCanvas = layerEntry?.canvas ?? getMatteLayerCanvas(width, height);
      const layerCtx = layerEntry?.ctx ?? createContext(layerCanvas);
      try {
        layerCtx.save();
        layerCtx.setTransform(1, 0, 0, 1, 0, 0);
        layerCtx.clearRect(0, 0, width, height);
        applyTransform(layerCtx, layer.transform, width, height);
        if (layer.sourceRect && layer.destRect) {
          layerCtx.drawImage(
            layer.canvas,
            layer.sourceRect.x,
            layer.sourceRect.y,
            layer.sourceRect.width,
            layer.sourceRect.height,
            layer.destRect.x,
            layer.destRect.y,
            layer.destRect.width,
            layer.destRect.height,
          );
        } else {
          layerCtx.drawImage(layer.canvas, 0, 0);
        }
        layerCtx.setTransform(1, 0, 0, 1, 0, 0);
        applyMatte(layerCtx, layer.matte, width, height, session);
        layerCtx.restore();
        targetCtx.drawImage(layerCanvas, 0, 0);
      } finally {
        if (layerEntry) session?.releaseBoundedLayer(layerEntry);
      }
      targetCtx.restore();
      continue;
    }
    applyTransform(targetCtx, layer.transform, width, height);
    if (layer.sourceRect && layer.destRect) {
      targetCtx.drawImage(
        layer.canvas,
        layer.sourceRect.x,
        layer.sourceRect.y,
        layer.sourceRect.width,
        layer.sourceRect.height,
        layer.destRect.x,
        layer.destRect.y,
        layer.destRect.width,
        layer.destRect.height,
      );
    } else {
      targetCtx.drawImage(layer.canvas, 0, 0);
    }
    targetCtx.restore();
  }
}

const MAX_STANDALONE_MATTE_POOL = 8;
const matteLayerPool = new Map<string, Canvas>();
const matteCanvasPool = new Map<string, Canvas>();

function acquireLruMatteCanvas(pool: Map<string, Canvas>, width: number, height: number): Canvas {
  const key = `${width}x${height}`;
  const existing = pool.get(key);
  if (existing) {
    pool.delete(key);
    pool.set(key, existing);
    return existing;
  }
  while (pool.size >= MAX_STANDALONE_MATTE_POOL) {
    const oldest = pool.keys().next().value;
    if (oldest === undefined) break;
    pool.delete(oldest);
  }
  const created = new Canvas(width, height);
  pool.set(key, created);
  return created;
}

function getMatteLayerCanvas(width: number, height: number): Canvas {
  return acquireLruMatteCanvas(matteLayerPool, width, height);
}

function getMatteCanvas(width: number, height: number): Canvas {
  return acquireLruMatteCanvas(matteCanvasPool, width, height);
}

export function disposeCompositePools(): void {
  matteLayerPool.clear();
  matteCanvasPool.clear();
}

function applyMatte(
  ctx: SKRSContext2D,
  matte: Matte,
  width: number,
  height: number,
  session?: RenderSession,
): void {
  const tempEntry = session?.acquireBoundedLayer(width, height, {
    dirty: { x: 0, y: 0, width, height },
  });
  const tempCanvas = tempEntry?.canvas ?? getMatteCanvas(width, height);
  const tempCtx = tempEntry?.ctx ?? createContext(tempCanvas);
  try {
    tempCtx.setTransform(1, 0, 0, 1, 0, 0);
    tempCtx.clearRect(0, 0, width, height);
    tempCtx.drawImage(matte.source, 0, 0, width, height);
    const kind = matte.kind;
    if (kind !== "alpha") {
      const imageData = tempCtx.getImageData(0, 0, width, height);
      const data = imageData.data;
      const isLuma = kind === "luma" || kind === "luma-inverted";
      const inverted = kind === "alpha-inverted" || kind === "luma-inverted";
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3] ?? 0;
        let matteAlpha: number;
        if (kind === "alpha-inverted") {
          matteAlpha = 255 - a;
        } else if (isLuma) {
          const lum = Math.round(0.2126 * (data[i] ?? 0) + 0.7152 * (data[i + 1] ?? 0) + 0.0722 * (data[i + 2] ?? 0));
          matteAlpha = inverted ? 255 - lum : lum;
        } else {
          matteAlpha = 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
        }
        data[i + 3] = Math.max(0, Math.min(255, matteAlpha));
      }
      tempCtx.putImageData(imageData, 0, 0);
    }
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(tempCanvas, 0, 0);
    ctx.globalCompositeOperation = "source-over";
  } finally {
    if (tempEntry) session?.releaseBoundedLayer(tempEntry);
  }
}

export interface CanvasCompositeOptions extends BufferCompositeOptions {
  readonly width?: number;
  readonly height?: number;
}

export function compositeCanvases(target: Canvas, source: Canvas, options: CanvasCompositeOptions = {}): Canvas {
  const width = options.width ?? Math.min(target.width, source.width);
  const height = options.height ?? Math.min(target.height, source.height);
  const targetCtx = createContext(target);
  const sourceCtx = createContext(source);
  const targetData = targetCtx.getImageData(0, 0, width, height);
  const sourceData = sourceCtx.getImageData(0, 0, width, height);
  compositeBuffers(sourceData.data, targetData.data, options);
  targetCtx.putImageData(targetData, 0, 0);
  return target;
}

export function convertCanvasAlphaMode(canvas: Canvas, from: AlphaMode, to: AlphaMode = "premultiplied"): Canvas {
  if (from === to) return canvas;
  const ctx = createContext(canvas);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (to === "premultiplied") premultiplyAlpha(data.data);
  else unpremultiplyAlpha(data.data);
  ctx.putImageData(data, 0, 0);
  return canvas;
}

export function copyCanvas(source: Canvas): Canvas {
  const copy = createCanvas(source.width, source.height);
  const ctx = createContext(copy);
  ctx.drawImage(source, 0, 0);
  return copy;
}

export function applyOpacity(canvas: Canvas, opacity: number): Canvas {
  const result = createCanvas(canvas.width, canvas.height);
  const ctx = createContext(result);
  ctx.globalAlpha = opacity;
  ctx.drawImage(canvas, 0, 0);
  return result;
}
