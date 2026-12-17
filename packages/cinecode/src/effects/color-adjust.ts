import type { EffectInput, EffectProcessor } from "./engine.js";
import { defineEffect } from "./engine.js";
import { kernelChromaKey, kernelColorGrade, kernelRgbLut, withFramePixels } from "./kernels/index.js";
import { uniformMargin } from "../renderer/bounds/types.js";
import { colorDistanceHsv, hsvToRgb, hueDifference, parseColor, rgbToHsv, type Hsv } from "../shared/color.js";
import { clamp01 } from "../shared/math.js";

export { colorDistanceHsv, hsvToRgb, hueDifference, rgbToHsv, type Hsv };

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
    } catch {
      return undefined;
    }
  }
  return typeof value === "object" ? value as RgbAdjustment : undefined;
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

export interface CurvePoint {
  readonly x: number;
  readonly y: number;
}

export interface ColorCurves {
  red?: CurvePoint[];
  green?: CurvePoint[];
  blue?: CurvePoint[];
  master?: CurvePoint[];
}

const DEFAULT_CURVE: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 0.5, y: 0.5 },
  { x: 1, y: 1 },
];

function buildLookupTable(points: CurvePoint[]): Uint8Array {
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    let prev = points[0]!;
    let next = points[points.length - 1]!;
    for (let j = 0; j < points.length - 1; j++) {
      if (x >= points[j]!.x && x <= points[j + 1]!.x) {
        prev = points[j]!;
        next = points[j + 1]!;
        break;
      }
    }
    const t = next.x !== prev.x ? (x - prev.x) / (next.x - prev.x) : 0;
    lut[i] = Math.round((prev.y + (next.y - prev.y) * t) * 255);
  }
  return lut;
}

export function applyColorCurves(input: EffectInput, curves: ColorCurves): void {
  const master = curves.master ?? DEFAULT_CURVE;
  const redLut = buildLookupTable(curves.red ?? master);
  const greenLut = buildLookupTable(curves.green ?? master);
  const blueLut = buildLookupTable(curves.blue ?? master);
  withFramePixels(input, (data) => kernelRgbLut(data, redLut, greenLut, blueLut));
}

function parseCurvePoints(flat: number[]): CurvePoint[] {
  const points: CurvePoint[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    points.push({ x: flat[i]!, y: flat[i + 1]! });
  }
  return points.sort((a, b) => a.x - b.x);
}

export const rgbCurvesEffect: EffectProcessor = defineEffect({
  name: "rgb-curves",
  cost: "light",
  native: false,
  margin: () => uniformMargin(0),
  params: {},
  process: (input, params) => {
    const curves: ColorCurves = {};
    if (params.red) curves.red = parseCurvePoints(params.red as number[]);
    if (params.green) curves.green = parseCurvePoints(params.green as number[]);
    if (params.blue) curves.blue = parseCurvePoints(params.blue as number[]);
    if (params.master) curves.master = parseCurvePoints(params.master as number[]);
    applyColorCurves(input, curves);
  },
});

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
  withFramePixels(input, (data) => kernelChromaKey(data, keyHue, inner, outer, spill));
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
