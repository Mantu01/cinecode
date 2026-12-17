import { Canvas } from "@napi-rs/canvas";
import type { EffectInput, EffectProcessor } from "./engine.js";
import { defineEffect, gaussianBlur, getData, getEffectsEngine, getTempCanvas, putData, recordEffectAllocation } from "./engine.js";
import { withFramePixels } from "./kernels/index.js";
import { calculateCoC, type DepthBuffer } from "../3d/shadows.js";
import { clamp01 } from "../shared/math.js";
import { uniformMargin } from "../renderer/bounds/types.js";

export interface BloomParams {
  threshold?: number;
  intensity?: number;
  blurRadius?: number;
}

export type BokehShape = "circular" | "hexagonal" | "octagonal";

export interface DepthOfFieldParams {
  focusDistance?: number;
  aperture?: number;
  fStop?: number;
  focalLength?: number;
  bokehShape?: BokehShape;
  depthMap?: Canvas;
  depthBuffer?: Float32Array | DepthBuffer;
  near?: number;
  far?: number;
}

export function bloom(input: EffectInput, params: BloomParams): void {
  const { width, height } = input;
  if (width <= 0 || height <= 0) return;
  const threshold = (params.threshold ?? 0.8) * 255;
  const intensity = params.intensity ?? 0.5;
  const blurRadius = params.blurRadius ?? 30;
  if (intensity <= 0) return;

  if (getEffectsEngine() === "legacy") {
    const brightCanvas = new Canvas(width, height);
    recordEffectAllocation("canvas");
    const brightCtx = brightCanvas.getContext("2d");
    brightCtx.drawImage(input.canvas, 0, 0);
    const brightData = getData({ ...input, canvas: brightCanvas, ctx: brightCtx });
    for (let i = 0; i < brightData.length; i += 4) {
      if ((brightData[i]! + brightData[i + 1]! + brightData[i + 2]!) / 3 < threshold) {
        brightData[i] = brightData[i + 1] = brightData[i + 2] = 0;
      }
    }
    putData({ ...input, canvas: brightCanvas, ctx: brightCtx }, brightData);
    gaussianBlur({ canvas: brightCanvas, ctx: brightCtx, width, height, time: input.time, seed: input.seed, session: input.session }, blurRadius);
    input.ctx.save();
    input.ctx.globalCompositeOperation = "lighter";
    input.ctx.globalAlpha = intensity;
    input.ctx.drawImage(brightCanvas, 0, 0);
    input.ctx.globalCompositeOperation = "source-over";
    input.ctx.globalAlpha = 1;
    input.ctx.restore();
    return;
  }

  const smallW = Math.max(1, Math.round(width / 4));
  const smallH = Math.max(1, Math.round(height / 4));
  const brightCanvas = getTempCanvas(smallW, smallH, "bloom-bright", input.session);
  const brightCtx = brightCanvas.getContext("2d");
  brightCtx.clearRect(0, 0, smallW, smallH);
  brightCtx.imageSmoothingEnabled = true;
  brightCtx.drawImage(input.canvas, 0, 0, smallW, smallH);

  const imageData = brightCtx.getImageData(0, 0, smallW, smallH);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    if ((data[i]! + data[i + 1]! + data[i + 2]!) / 3 < threshold) {
      data[i] = data[i + 1] = data[i + 2] = 0;
    }
  }
  brightCtx.putImageData(imageData, 0, 0);

  let sourceCanvas = brightCanvas;
  if (blurRadius > 0) {
    const blurCanvas = getTempCanvas(smallW, smallH, "bloom-blur", input.session);
    const blurCtx = blurCanvas.getContext("2d");
    blurCtx.clearRect(0, 0, smallW, smallH);
    blurCtx.filter = `blur(${blurRadius / 4}px)`;
    blurCtx.drawImage(brightCanvas, 0, 0);
    blurCtx.filter = "none";
    sourceCanvas = blurCanvas;
  }

  input.ctx.save();
  input.ctx.imageSmoothingEnabled = true;
  input.ctx.globalCompositeOperation = "lighter";
  input.ctx.globalAlpha = intensity;
  input.ctx.drawImage(sourceCanvas, 0, 0, width, height);
  input.ctx.restore();
}

export const bloomEffect: EffectProcessor = defineEffect({
  name: "bloom",
  cost: "medium",
  native: true,
  params: {
    threshold: { default: 0.8, type: "number" },
    intensity: { default: 0.5, type: "number" },
    blurRadius: { default: 30, type: "number" },
  },
  margin: (params) => uniformMargin(Math.max(0, Number(params.blurRadius ?? 30)) * 3),
  process: (input, params) => {
    bloom(input, {
      threshold: params.threshold as number,
      intensity: params.intensity as number,
      blurRadius: params.blurRadius as number,
    });
  },
});

function blendWithBlur(input: EffectInput, aperture: number, alphaAt: (pixel: number, x: number, y: number) => number): void {
  const { width, height } = input;
  if (width <= 0 || height <= 0) return;
  const scale = aperture >= 12 ? 4 : aperture >= 4 ? 2 : 1;
  const smallW = Math.max(1, Math.round(width / scale));
  const smallH = Math.max(1, Math.round(height / scale));
  const tmp = getTempCanvas(smallW, smallH, "dof-blur", input.session);
  const tmpCtx = tmp.getContext("2d");
  tmpCtx.clearRect(0, 0, smallW, smallH);
  tmpCtx.imageSmoothingEnabled = true;
  tmpCtx.filter = `blur(${aperture / scale}px)`;
  tmpCtx.drawImage(input.canvas, 0, 0, smallW, smallH);
  tmpCtx.filter = "none";
  const blurredData = tmpCtx.getImageData(0, 0, smallW, smallH).data;

  withFramePixels(input, (data) => {
    for (let y = 0; y < height; y += 1) {
      const fy = Math.max(0, Math.min(smallH - 1, ((y + 0.5) * smallH) / height - 0.5));
      const y0 = Math.floor(fy);
      const y1 = Math.min(smallH - 1, y0 + 1);
      const ty = fy - y0;
      const row0 = y0 * smallW;
      const row1 = y1 * smallW;
      for (let x = 0; x < width; x += 1) {
        const fx = Math.max(0, Math.min(smallW - 1, ((x + 0.5) * smallW) / width - 0.5));
        const x0 = Math.floor(fx);
        const x1 = Math.min(smallW - 1, x0 + 1);
        const tx = fx - x0;
        const i00 = (row0 + x0) * 4;
        const i10 = (row0 + x1) * 4;
        const i01 = (row1 + x0) * 4;
        const i11 = (row1 + x1) * 4;
        const w00 = (1 - tx) * (1 - ty);
        const w10 = tx * (1 - ty);
        const w01 = (1 - tx) * ty;
        const w11 = tx * ty;
        const br = blurredData[i00]! * w00 + blurredData[i10]! * w10 + blurredData[i01]! * w01 + blurredData[i11]! * w11;
        const bg = blurredData[i00 + 1]! * w00 + blurredData[i10 + 1]! * w10 + blurredData[i01 + 1]! * w01 + blurredData[i11 + 1]! * w11;
        const bb = blurredData[i00 + 2]! * w00 + blurredData[i10 + 2]! * w10 + blurredData[i01 + 2]! * w01 + blurredData[i11 + 2]! * w11;
        const pixel = y * width + x;
        const alpha = clamp01(alphaAt(pixel, x, y));
        const inv = 1 - alpha;
        const idx = pixel * 4;
        data[idx] = Math.round(br * inv + data[idx]! * alpha);
        data[idx + 1] = Math.round(bg * inv + data[idx + 1]! * alpha);
        data[idx + 2] = Math.round(bb * inv + data[idx + 2]! * alpha);
      }
    }
  });
}

export function depthOfField(input: EffectInput, params: DepthOfFieldParams): void {
  const focusDistance = params.focusDistance ?? 0.5;
  const aperture = params.aperture ?? 10;
  const fStop = params.fStop;
  const focalLength = params.focalLength ?? 0.05;

  if (params.depthBuffer) {
    const data = params.depthBuffer instanceof Float32Array ? params.depthBuffer : params.depthBuffer.data;
    const stop = fStop ?? 2.8;
    blendWithBlur(input, aperture, (pixel) => 1 - Math.min(1, calculateCoC(data[pixel] ?? 1.0, focusDistance, focalLength, stop) * 200));
    return;
  }
  if (params.depthMap) {
    const depthData = params.depthMap.getContext("2d").getImageData(0, 0, input.width, input.height).data;
    blendWithBlur(input, aperture, (pixel) => {
      const depth = depthData[pixel * 4]! / 255;
      if (fStop !== undefined) return clamp01(1 - calculateCoC(depth, focusDistance, focalLength, fStop) * 200);
      return clamp01(1 - Math.abs(depth - focusDistance) * 2);
    });
    return;
  }
  const cx = input.width * 0.5;
  const cy = input.height * 0.5;
  const maxR = Math.hypot(cx, cy) || 1;
  blendWithBlur(input, aperture, (_pixel, x, y) => clamp01(1 - Math.abs(Math.hypot(x - cx, y - cy) / maxR - focusDistance) * 2));
}

export const depthOfFieldEffect: EffectProcessor = defineEffect({
  name: "depth-of-field",
  cost: "heavy",
  native: false,
  margin: (params) => uniformMargin(Math.max(0, Number(params.aperture ?? 10)) * 3),
  params: {
    focusDistance: { default: 0.5, type: "number" },
    aperture: { default: 10, type: "number" },
  },
  process: (input, params) => {
    depthOfField(input, {
      focusDistance: params.focusDistance as number,
      aperture: params.aperture as number,
    });
  },
});
