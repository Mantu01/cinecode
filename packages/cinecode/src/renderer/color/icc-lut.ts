import { getGlobalCacheService } from "../../pipeline/global-cache.js";
import { decodeTransfer as decodeSample, encodeTransfer as encodeSample } from "../../shared/color.js";
import { LruCache } from "../../shared/lru-cache.js";
import { clamp01 } from "../../shared/math.js";
import { inflateSync } from "node:zlib";
import { readFileSync } from "node:fs";
import type { ColorSpace, TransferFunction } from "./profiles.js";

export interface IccProfileInfo {
  readonly present: boolean;
  readonly profileName?: string;
  readonly colorSpace: ColorSpace;
  readonly version?: string;
  readonly rawSize?: number;
}

function sniffProfileName(profile: Buffer): string | undefined {
  const ascii = profile.toString("latin1");
  const markers: readonly [RegExp, string][] = [
    [/Display\s*P3/i, "Display P3"],
    [/ACES|ACEScg/i, "ACES"],
    [/Rec\.?\s*2020|BT\.?\s*2020/i, "Rec. 2020"],
    [/Rec\.?\s*709|BT\.?\s*709/i, "Rec. 709"],
    [/sRGB/i, "sRGB"],
  ];
  for (const [pattern, label] of markers) {
    if (pattern.test(ascii)) return label;
  }
  return undefined;
}

function colorSpaceFromProfileName(name: string | undefined): ColorSpace {
  if (!name) return "srgb";
  const normalized = name.toLowerCase();
  if (normalized.includes("display p3") || normalized.includes("p3")) return "display-p3";
  if (normalized.includes("2020")) return "rec2020";
  if (normalized.includes("709")) return "rec709";
  if (normalized.includes("aces")) return "acescg";
  return "srgb";
}

function readPngIcc(buf: Buffer): Buffer | null {
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  let offset = 8;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("latin1", offset + 4, offset + 8);
    const dataStart = offset + 8;
    if (type === "iCCP" && length > 0) {
      const chunk = buf.subarray(dataStart, dataStart + length);
      const nullIndex = chunk.indexOf(0);
      if (nullIndex > 0) {
        const compressed = chunk.subarray(nullIndex + 2);
        try {
          return inflateSync(compressed);
        } catch { // Note: handled: optional value absent; caller handles the fallback
          return null;
        }
      }
    }
    if (type === "IEND") break;
    offset = dataStart + length + 4;
  }
  return null;
}

function readJpegIcc(buf: Buffer): Buffer | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  const segments: Buffer[] = [];
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1]!;
    const length = buf.readUInt16BE(offset + 2);
    const dataStart = offset + 4;
    if (marker === 0xe2 && buf.toString("latin1", dataStart, dataStart + 11) === "ICC_PROFILE") {
      segments.push(buf.subarray(dataStart + 14, dataStart + length - 2));
    }
    if (marker === 0xda) break;
    offset = dataStart + length - 2;
  }
  if (segments.length === 0) return null;
  return Buffer.concat(segments);
}

export function inspectIccProfile(input: Buffer | string): IccProfileInfo {
  const buffer = typeof input === "string" ? readFileSync(input) : input;
  const profile = readPngIcc(buffer) ?? readJpegIcc(buffer);
  if (!profile || profile.length < 128) {
    return { present: false, colorSpace: "srgb" };
  }
  const name = sniffProfileName(profile);
  const versionMajor = profile[8] ?? 0;
  const versionMinor = profile[9] ?? 0;
  return {
    present: true,
    profileName: name,
    colorSpace: colorSpaceFromProfileName(name),
    version: `${versionMajor}.${versionMinor}`,
    rawSize: profile.length,
  };
}

type Matrix3 = readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];

const ENCODE_LUT_STEPS = 65536;
const MAX_COLOR_LUT_CACHE = 32;

export interface CachedColorLut {
  readonly decodeLut: Float32Array;
  readonly encodeLut: Uint8Array;
  readonly direct1D: Uint8Array | null;
}

let syncingLutGlobal = false;
const colorLutCache = new LruCache<string, CachedColorLut>({
  maxEntries: MAX_COLOR_LUT_CACHE,
  onEvict: (evictedKey) => {
    if (!syncingLutGlobal) getGlobalCacheService().delete("lut-cache", evictedKey);
  },
});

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
    suppressReplaceEvict: true,
    onEvict: (evictedKey) => {
      syncingLutGlobal = true;
      try {
        colorLutCache.delete(evictedKey);
      } finally {
        syncingLutGlobal = false;
      }
    },
  });
  return entry;
}

export function clearColorLutCache(): void {
  syncingLutGlobal = true;
  try {
    colorLutCache.clear();
  } finally {
    syncingLutGlobal = false;
  }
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
