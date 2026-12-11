import type { Canvas } from "@napi-rs/canvas";
import type { DitherMode, RenderPrecision } from "../../core/types/config.js";

export function float16ToFloat(bits: number): number {
  const s = (bits & 0x8000) >> 15;
  const e = (bits & 0x7c00) >> 10;
  const f = bits & 0x03ff;
  if (e === 0) return (s ? -1 : 1) * 5.960464477539063e-8 * f;
  if (e === 31) return f ? Number.NaN : (s ? -Infinity : Infinity);
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}

export function floatToFloat16(value: number): number {
  if (Number.isNaN(value)) return 0x7e00;
  if (value === 0) return 0;
  const sign = value < 0 ? 0x8000 : 0;
  const abs = Math.abs(value);
  if (abs >= 65504) return sign | 0x7bff;
  if (abs < 6.103515625e-5) return sign | Math.round(abs / 5.960464477539063e-8);
  const exp = Math.floor(Math.log2(abs));
  const mant = Math.round((abs / Math.pow(2, exp) - 1) * 1024);
  if (mant === 1024) return sign | ((exp + 16) << 10);
  return sign | ((exp + 15) << 10) | mant;
}

export function readNormalizedPixels(canvas: Canvas, scratch?: Float32Array): Float32Array {
  const { width, height } = canvas;
  const needed = width * height * 4;
  const raw = canvas.data();
  const out = scratch && scratch.length >= needed
    ? (scratch.length === needed ? scratch : scratch.subarray(0, needed))
    : new Float32Array(needed);
  const expectedF16Bytes = width * height * 8;
  if (raw.length === expectedF16Bytes) {
    const u16 = new Uint16Array(raw.buffer, raw.byteOffset, needed);
    for (let i = 0; i < needed; i++) {
      out[i] = float16ToFloat(u16[i]!);
    }
    return out;
  }
  for (let i = 0; i < needed; i++) {
    out[i] = (raw[i] ?? 0) / 255;
  }
  return out;
}

function hash01(x: number, y: number, c: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(c + 1, 1442695041) + Math.imul(seed | 0, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function ign01(x: number, y: number, c: number, seed: number): number {
  const s = ((seed | 0) & 0xffff) * 0.0137 + c * 0.371;
  const v = 52.9829189 * (((0.06711056 * (x + s) + 0.00583715 * (y + s)) % 1 + 1) % 1);
  return ((v % 1) + 1) % 1;
}

function ditherNoise(mode: "off" | "tpdf" | "blue-noise", x: number, y: number, c: number, seed: number): number {
  if (mode === "off") return 0;
  if (mode === "blue-noise") {
    const a = ign01(x, y, c, seed);
    const b = ign01(x + 17, y + 31, c, seed ^ 0x9e3779b9);
    return a - b;
  }
  return hash01(x, y, c, seed) - hash01(x, y, c, seed ^ 0x9e3779b9);
}

export function resolveDitherMode(
  dither: DitherMode | undefined,
  precision: RenderPrecision,
  effectCount: number,
): "off" | "tpdf" | "blue-noise" {
  if (dither === "off" || dither === "tpdf" || dither === "blue-noise") return dither;
  return precision === "high" || effectCount >= 2 ? "tpdf" : "off";
}

export interface DitherOptions {
  readonly mode: "off" | "tpdf" | "blue-noise";
  readonly seed: number;
  readonly frame?: number;
}

export function kernelDitherToUint8(
  src: Float32Array,
  width: number,
  height: number,
  options: DitherOptions & { readonly out?: Uint8ClampedArray },
): Uint8ClampedArray {
  const needed = width * height * 4;
  const out = options.out && options.out.length === needed
    ? options.out
    : new Uint8ClampedArray(needed);
  const seed = (options.seed | 0) ^ Math.imul((options.frame ?? 0) | 0, 2654435761);
  const mode = options.mode;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = Math.min(1, Math.max(0, src[i + c] ?? 0)) * 255;
        const n = ditherNoise(mode, x, y, c, seed);
        out[i + c] = Math.min(255, Math.max(0, Math.round(v + n)));
      }
      out[i + 3] = Math.min(255, Math.max(0, Math.round(Math.min(1, Math.max(0, src[i + 3] ?? 1)) * 255)));
    }
  }
  return out;
}

export function kernelDitherToRgba64LeInto(
  src: Float32Array,
  width: number,
  height: number,
  dest: Uint8Array,
  options: DitherOptions & { readonly targetBits?: 10 | 16 },
): void {
  const seed = (options.seed | 0) ^ Math.imul((options.frame ?? 0) | 0, 2654435761);
  const mode = options.mode;
  const targetMax = options.targetBits === 10 ? 1023 : 65535;
  const scaleTo16 = options.targetBits === 10 ? 65535 / 1023 : 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const byteOff = p * 2;
      for (let c = 0; c < 3; c++) {
        const v = Math.min(1, Math.max(0, src[p + c] ?? 0)) * targetMax;
        const n = ditherNoise(mode, x, y, c, seed);
        const q = Math.min(targetMax, Math.max(0, Math.round(v + n)));
        const u16 = Math.min(65535, Math.round(q * scaleTo16));
        dest[byteOff + c * 2] = u16 & 0xff;
        dest[byteOff + c * 2 + 1] = (u16 >>> 8) & 0xff;
      }
      const a = Math.min(65535, Math.max(0, Math.round(Math.min(1, Math.max(0, src[p + 3] ?? 1)) * 65535)));
      dest[byteOff + 6] = a & 0xff;
      dest[byteOff + 7] = (a >>> 8) & 0xff;
    }
  }
}

export function kernelDitherToRgba64Le(
  src: Float32Array,
  width: number,
  height: number,
  options: DitherOptions & { readonly targetBits?: 10 | 16 },
): Buffer {
  const out = Buffer.allocUnsafe(width * height * 8);
  kernelDitherToRgba64LeInto(src, width, height, out, options);
  return out;
}
