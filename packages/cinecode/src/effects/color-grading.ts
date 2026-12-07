import type { EffectProcessor } from "./engine.js";
import { kernelColorGrade, withFramePixels } from "./kernels/index.js";
import { defineEffect, type EffectInput } from "./engine.js";

export interface RgbAdjustment {
  readonly r?: number;
  readonly g?: number;
  readonly b?: number;
}

export interface ColorGradingParams {
  lift?: RgbAdjustment;
  gamma?: RgbAdjustment;
  gain?: RgbAdjustment;
  masterSaturation?: number;
}

export function colorGrade(input: EffectInput, params: ColorGradingParams): void {
  withFramePixels(input, (data) => {
    kernelColorGrade(data, {
      liftR: params.lift?.r ?? 0,
      liftG: params.lift?.g ?? 0,
      liftB: params.lift?.b ?? 0,
      gammaR: params.gamma?.r ?? 1,
      gammaG: params.gamma?.g ?? 1,
      gammaB: params.gamma?.b ?? 1,
      gainR: params.gain?.r ?? 0,
      gainG: params.gain?.g ?? 0,
      gainB: params.gain?.b ?? 0,
      saturation: params.masterSaturation ?? 1,
    });
  });
}

function parseRgbParam(value: unknown): RgbAdjustment | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as RgbAdjustment;
    // Note: handled: optional value absent; caller handles the fallback
    } catch {
      return undefined;
    }
  }
  if (typeof value === "object") return value as RgbAdjustment;
  return undefined;
}

export const colorGradingEffect: EffectProcessor = defineEffect({
  name: "color-grading",
  cost: "medium",
  native: false,
  params: {
    lift: { default: undefined, type: "string" },
    gamma: { default: undefined, type: "string" },
    gain: { default: undefined, type: "string" },
    masterSaturation: { default: 1, type: "number" },
  },
  process: (input, params) => {
    colorGrade(input, {
      lift: parseRgbParam(params.lift),
      gamma: parseRgbParam(params.gamma),
      gain: parseRgbParam(params.gain),
      masterSaturation: params.masterSaturation as number | undefined,
    });
  },
});
