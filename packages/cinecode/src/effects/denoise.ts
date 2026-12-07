import type { EffectProcessor } from "./engine.js";
import { defineEffect, type EffectInput } from "./engine.js";
import { kernelBilateralDenoise, kernelMedianDenoise, withFramePixels } from "./kernels/index.js";
import { uniformMargin } from "../renderer/bounds/margins.js";

export interface DenoiseParams {
  strength?: number;
  spatialRadius?: number;
  colorSigma?: number;
  mode?: "bilateral" | "median";
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function denoise(input: EffectInput, params: DenoiseParams): void {
  const strength = clamp01(params.strength ?? 0.5);
  if (strength === 0) return;
  const radius = Math.max(1, Math.min(5, Math.round(params.spatialRadius ?? 3)));
  const colorSigma = Math.max(1, params.colorSigma ?? 30);

  withFramePixels(input, (data, width, height) => {
    if (params.mode === "median") {
      kernelMedianDenoise(data, width, height, radius, strength);
    } else {
      kernelBilateralDenoise(data, width, height, radius, colorSigma, strength);
    }
  });
}

export const denoiseEffect: EffectProcessor = defineEffect({
  name: "denoise",
  cost: "heavy",
  native: false,
  margin: (params) => {
    const r = Math.max(1, Math.min(5, Math.round(Number(params.spatialRadius ?? 3))));
    return uniformMargin(r);
  },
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
