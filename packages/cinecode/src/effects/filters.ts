import type { EffectProcessor } from "./engine.js";
import { defineEffect, gaussianBlur, getData, getEffectsEngine, putData, type EffectInput } from "./engine.js";
import { clamp01 } from "../shared/math.js";
import { bilateralDenoise, medianDenoise, kernelSharpen, withFramePixels } from "./kernels/index.js";
import { uniformMargin } from "../renderer/bounds/types.js";

export interface BoxBlurParams {
  radius?: number;
}

export interface SharpenParams {
  amount?: number;
  radius?: number;
}

export interface DenoiseParams {
  strength?: number;
  spatialRadius?: number;
  colorSigma?: number;
  mode?: "bilateral" | "median";
}

function boxBlurPass(data: Uint8ClampedArray, width: number, height: number, radius: number, vertical: boolean): Uint8ClampedArray {
  const output = new Uint8ClampedArray(data.length);
  const windowSize = radius * 2 + 1;
  const outerLength = vertical ? height : width;
  const innerLength = vertical ? width : height;
  const outerStride = vertical ? width * 4 : 4;
  const innerStride = vertical ? 4 : width * 4;
  for (let outer = 0; outer < outerLength; outer += 1) {
    const base = outer * outerStride;
    const sums = [0, 0, 0, 0];
    for (let inner = -radius; inner <= radius; inner += 1) {
      const index = base + Math.max(0, Math.min(innerLength - 1, inner)) * innerStride;
      for (let c = 0; c < 4; c += 1) sums[c]! += data[index + c]!;
    }
    for (let inner = 0; inner < innerLength; inner += 1) {
      const index = base + inner * innerStride;
      for (let c = 0; c < 4; c += 1) output[index + c] = sums[c]! / windowSize;
      const addIndex = base + Math.min(innerLength - 1, inner + radius + 1) * innerStride;
      const removeIndex = base + Math.max(0, inner - radius) * innerStride;
      for (let c = 0; c < 4; c += 1) sums[c]! += data[addIndex + c]! - data[removeIndex + c]!;
    }
  }
  return output;
}

export function boxBlur(input: EffectInput, params: BoxBlurParams): void {
  const radius = Math.max(0, Math.min(50, Math.round(params.radius ?? 2)));
  if (radius === 0) return;
  if (getEffectsEngine() !== "legacy") {
    gaussianBlur(input, Math.max(1, radius * 0.6));
    return;
  }
  const horizontal = boxBlurPass(getData(input), input.width, input.height, radius, false);
  putData(input, boxBlurPass(horizontal, input.width, input.height, radius, true));
}

export const boxBlurEffect: EffectProcessor = defineEffect({
  name: "box-blur",
  cost: "medium",
  native: true,
  params: { radius: { default: 2, type: "number" } },
  margin: (params) => uniformMargin(Math.max(0, Math.min(50, Math.round(Number(params.radius ?? 2)))) * 3),
  process: (input, params) => boxBlur(input, { radius: params.radius as number | undefined }),
});

export const gaussianBlurEffect: EffectProcessor = defineEffect({
  name: "gaussian-blur",
  cost: "medium",
  native: true,
  params: { radius: { default: 5, type: "number" } },
  margin: (params) => uniformMargin(Math.max(0, Math.min(100, Number(params.radius ?? 5))) * 3),
  process: (input, params) => {
    const radius = Math.max(0, Math.min(100, (params.radius as number | undefined) ?? 5));
    if (radius > 0) gaussianBlur(input, radius);
  },
});

export function sharpen(input: EffectInput, params: SharpenParams): void {
  const amount = params.amount ?? 1;
  if (amount === 0) return;
  const radiusScale = Math.max(0.25, Math.min(4, params.radius ?? 1));
  withFramePixels(input, (data, width, height) => {
    kernelSharpen(data, width, height, amount, radiusScale);
  });
}

export const sharpenEffect: EffectProcessor = defineEffect({
  name: "sharpen",
  cost: "medium",
  native: false,
  margin: () => uniformMargin(1),
  params: {
    amount: { default: 1, type: "number" },
    radius: { default: 1, type: "number" },
  },
  process: (input, params) => {
    sharpen(input, {
      amount: params.amount as number | undefined,
      radius: params.radius as number | undefined,
    });
  },
});

export function denoise(input: EffectInput, params: DenoiseParams): void {
  const strength = clamp01(params.strength ?? 0.5);
  if (strength === 0) return;
  const radius = Math.max(1, Math.min(5, Math.round(params.spatialRadius ?? 3)));
  const colorSigma = Math.max(1, params.colorSigma ?? 30);
  withFramePixels(input, (data, width, height) => {
    if (params.mode === "median") medianDenoise(data, width, height, radius, strength);
    else bilateralDenoise(data, width, height, radius, colorSigma, strength);
  });
}

export const denoiseEffect: EffectProcessor = defineEffect({
  name: "denoise",
  cost: "heavy",
  native: false,
  margin: (params) => uniformMargin(Math.max(1, Math.min(5, Math.round(Number(params.spatialRadius ?? 3))))),
  params: {
    strength: { default: 0.5, type: "number" },
    spatialRadius: { default: 3, type: "number" },
    colorSigma: { default: 30, type: "number" },
    mode: { default: "bilateral", type: "string" },
  },
  process: (input, params) => {
    denoise(input, {
      strength: params.strength as number | undefined,
      spatialRadius: params.spatialRadius as number | undefined,
      colorSigma: params.colorSigma as number | undefined,
      mode: params.mode as "bilateral" | "median" | undefined,
    });
  },
});
