import { Canvas } from "@napi-rs/canvas";
import type { SKRSContext2D } from "@napi-rs/canvas";
import type { Rgba, Gradient } from "../color/types.js";
import type { BlendMode, Transform } from "../shapes/primitives.js";
import { applyBlendMode, applyFill, applyTransform } from "../shapes/primitives.js";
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

export interface Matte {
  readonly kind: "alpha" | "luminance";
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
      const layerCanvas = getMatteLayerCanvas(width, height);
      const layerCtx = createContext(layerCanvas);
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
      applyMatte(layerCtx, layer.matte, width, height);
      layerCtx.restore();
      targetCtx.drawImage(layerCanvas, 0, 0);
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

const matteLayerPool = new Map<string, Canvas>();
function getMatteLayerCanvas(width: number, height: number): Canvas {
  const key = `${width}x${height}`;
  let c = matteLayerPool.get(key);
  if (!c) {
    c = new Canvas(width, height);
    matteLayerPool.set(key, c);
  }
  return c;
}

/**
 * Matte support: uses a pooled canvas to avoid per-frame allocation.
 */
const matteCanvasPool = new Map<string, Canvas>();
function getMatteCanvas(width: number, height: number): Canvas {
  const key = `${width}x${height}`;
  let c = matteCanvasPool.get(key);
  if (!c) {
    c = new Canvas(width, height);
    matteCanvasPool.set(key, c);
  }
  return c;
}

function applyMatte(ctx: SKRSContext2D, matte: Matte, width: number, height: number): void {
  const tempCanvas = getMatteCanvas(width, height);
  const tempCtx = createContext(tempCanvas);
  tempCtx.setTransform(1, 0, 0, 1, 0, 0);
  tempCtx.clearRect(0, 0, width, height);
  tempCtx.drawImage(matte.source, 0, 0, width, height);
  if (matte.kind !== "alpha") {
    const imageData = tempCtx.getImageData(0, 0, width, height);
    const data = imageData.data;
    for (let i = 0; i < data.length; i += 4) {
      const luminance = 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
      data[i + 3] = luminance;
    }
    tempCtx.putImageData(imageData, 0, 0);
  }
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(tempCanvas, 0, 0);
  ctx.globalCompositeOperation = "source-over";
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
