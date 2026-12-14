import { Canvas } from "@napi-rs/canvas";
import type { EffectInput, EffectProcessor } from "./engine.js";
import { defineEffect, getData, getEffectsEngine, getTempCanvas, putData, gaussianBlur, recordEffectAllocation } from "./engine.js";
import { uniformMargin } from "../renderer/bounds/margins.js";

export interface BloomParams {
  threshold?: number;
  intensity?: number;
  blurRadius?: number;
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
      const lum = (brightData[i]! + brightData[i + 1]! + brightData[i + 2]!) / 3;
      if (lum < threshold) {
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
    const lum = (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
    if (lum < threshold) {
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
  margin: (params) => {
    const r = Math.max(0, Number(params.blurRadius ?? 30));
    return uniformMargin(r * 3);
  },
  process: (input, params) => {
    bloom(input, {
      threshold: params.threshold as number,
      intensity: params.intensity as number,
      blurRadius: params.blurRadius as number,
    });
  },
});

