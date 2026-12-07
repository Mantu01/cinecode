import type { EffectProcessor } from "./engine.js";
import { defineEffect, type EffectInput } from "./engine.js";
import { kernelChromaKey, withFramePixels } from "./kernels/index.js";
import { uniformMargin } from "../renderer/bounds/margins.js";
import { parseColor } from "../renderer/color/parse.js";
import { rgbToHsv } from "./hsv.js";

export interface ChromaKeyParams {
  keyColor?: string;
  similarity?: number;
  spillSuppress?: number;
  softness?: number;
}

export function chromaKey(input: EffectInput, params: ChromaKeyParams): void {
  let keyRgba;
  try {
    keyRgba = parseColor(params.keyColor ?? "#00ff00");
  } catch {
    keyRgba = parseColor("#00ff00");
  }
  const [keyHue] = rgbToHsv(keyRgba.r, keyRgba.g, keyRgba.b);
  const similarity = clamp01(params.similarity ?? 0.35);
  const softness = clamp01(params.softness ?? 0.05);
  const spill = clamp01(params.spillSuppress ?? 0.1);
  const inner = similarity * 180;
  const outer = Math.min(180, inner + softness * 180);

  withFramePixels(input, (data) => {
    kernelChromaKey(data, keyHue, inner, outer, spill);
  });
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export const chromaKeyEffect: EffectProcessor = defineEffect({
  name: "chroma-key",
  cost: "medium",
  native: false,
  margin: () => uniformMargin(0),
  params: {
    keyColor: { default: "#00ff00", type: "color" },
    similarity: { default: 0.35, type: "number" },
    spillSuppress: { default: 0.1, type: "number" },
    softness: { default: 0.05, type: "number" },
  },
  process: (input, params) => {
    chromaKey(input, {
      keyColor: params.keyColor as string | undefined,
      similarity: params.similarity as number | undefined,
      spillSuppress: params.spillSuppress as number | undefined,
      softness: params.softness as number | undefined,
    });
  },
});
