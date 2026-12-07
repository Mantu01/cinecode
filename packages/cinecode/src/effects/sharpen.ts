import type { EffectProcessor } from "./engine.js";
import { defineEffect, type EffectInput } from "./engine.js";
import { kernelSharpen, withFramePixels } from "./kernels/index.js";
import { uniformMargin } from "../renderer/bounds/margins.js";

export interface SharpenParams {
  amount?: number;
  radius?: number;
}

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
