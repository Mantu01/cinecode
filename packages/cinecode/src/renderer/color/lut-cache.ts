import type { ColorSpace, TransferFunction } from "./profiles.js";
import { getGlobalCacheService } from "../../pipeline/global-cache.js";

type Matrix3 = readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];

const ENCODE_LUT_STEPS = 65536;
const MAX_COLOR_LUT_CACHE = 32;

export interface CachedColorLut {
  readonly decodeLut: Float32Array;
  readonly encodeLut: Uint8Array;
  readonly direct1D: Uint8Array | null;
}

const colorLutCache = new Map<string, CachedColorLut>();

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function decodeSample(value: number, transfer: TransferFunction): number {
  switch (transfer) {
    case "srgb":
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    case "bt709":
      return value < 0.081 ? value / 4.5 : ((value + 0.099) / 1.099) ** (1 / 0.45);
    case "bt2020":
      return value < 0.0181 ? value / 4.5 : ((value - 0.0181) / 1.0993) ** (1 / 0.45);
    case "linear":
      return value;
  }
}

function encodeSample(value: number, transfer: TransferFunction): number {
  switch (transfer) {
    case "srgb":
      return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
    case "bt709":
      return value < 0.018 ? value * 4.5 : 1.099 * value ** 0.45 - 0.099;
    case "bt2020":
      return value < 0.0181 ? value * 4.5 : 1.0993 * value ** 0.45 - 0.0181;
    case "linear":
      return value;
  }
}

export function getCachedColorLut(
  from: ColorSpace,
  to: ColorSpace,
  sourceTransfer: TransferFunction,
  targetTransfer: TransferFunction,
  needsMatrix: boolean,
): CachedColorLut {
  const key = `${from}:${sourceTransfer}->${to}:${targetTransfer}:${needsMatrix ? "m" : "1d"}`;
  const existing = colorLutCache.get(key);
  if (existing) {
    colorLutCache.delete(key);
    colorLutCache.set(key, existing);
    getGlobalCacheService().get("lut-cache", key);
    return existing;
  }

  const decodeLut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    decodeLut[i] = decodeSample(i / 255, sourceTransfer);
  }

  const encodeLut = new Uint8Array(ENCODE_LUT_STEPS + 1);
  for (let i = 0; i <= ENCODE_LUT_STEPS; i++) {
    encodeLut[i] = Math.min(255, Math.max(0, Math.round(encodeSample(i / ENCODE_LUT_STEPS, targetTransfer) * 255)));
  }

  let direct1D: Uint8Array | null = null;
  if (!needsMatrix) {
    direct1D = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      const encoded = encodeSample(clamp01(decodeLut[i]!), targetTransfer);
      direct1D[i] = Math.min(255, Math.max(0, Math.round(encoded * 255)));
    }
  }

  const entry: CachedColorLut = { decodeLut, encodeLut, direct1D };
  colorLutCache.set(key, entry);
  const bytes = decodeLut.byteLength + encodeLut.byteLength + (direct1D?.byteLength ?? 0);
  getGlobalCacheService().set("lut-cache", key, entry, bytes, {
    onEvict: (evictedKey) => colorLutCache.delete(evictedKey),
  });
  while (colorLutCache.size > MAX_COLOR_LUT_CACHE) {
    const oldest = colorLutCache.keys().next().value;
    if (oldest === undefined) break;
    colorLutCache.delete(oldest);
    getGlobalCacheService().delete("lut-cache", oldest);
  }
  return entry;
}

export function clearColorLutCache(): void {
  colorLutCache.clear();
  getGlobalCacheService().clear("lut-cache");
}

export function fastTransformBuffer(
  data: Uint8ClampedArray,
  lut: CachedColorLut,
  matrix: Matrix3,
  layout: "rgba" | "bgra",
): void {
  const { direct1D, decodeLut, encodeLut } = lut;
  if (direct1D) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = direct1D[data[i]!]!;
      data[i + 1] = direct1D[data[i + 1]!]!;
      data[i + 2] = direct1D[data[i + 2]!]!;
    }
    return;
  }

  const m00 = matrix[0][0], m01 = matrix[0][1], m02 = matrix[0][2];
  const m10 = matrix[1][0], m11 = matrix[1][1], m12 = matrix[1][2];
  const m20 = matrix[2][0], m21 = matrix[2][1], m22 = matrix[2][2];
  const rOffset = layout === "bgra" ? 2 : 0;
  const bOffset = layout === "bgra" ? 0 : 2;

  for (let i = 0; i < data.length; i += 4) {
    const r = decodeLut[data[i + rOffset]!]!;
    const g = decodeLut[data[i + 1]!]!;
    const b = decodeLut[data[i + bOffset]!]!;

    const nr = m00 * r + m01 * g + m02 * b;
    const ng = m10 * r + m11 * g + m12 * b;
    const nb = m20 * r + m21 * g + m22 * b;

    const rIdx = nr <= 0 ? 0 : nr >= 1 ? ENCODE_LUT_STEPS : Math.round(nr * ENCODE_LUT_STEPS);
    const gIdx = ng <= 0 ? 0 : ng >= 1 ? ENCODE_LUT_STEPS : Math.round(ng * ENCODE_LUT_STEPS);
    const bIdx = nb <= 0 ? 0 : nb >= 1 ? ENCODE_LUT_STEPS : Math.round(nb * ENCODE_LUT_STEPS);

    data[i + rOffset] = encodeLut[rIdx]!;
    data[i + 1] = encodeLut[gIdx]!;
    data[i + bOffset] = encodeLut[bIdx]!;
  }
}
