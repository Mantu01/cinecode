import { clamp } from "../../shared/math.js";

export interface ColorGradeKernelParams {
  readonly liftR: number;
  readonly liftG: number;
  readonly liftB: number;
  readonly gammaR: number;
  readonly gammaG: number;
  readonly gammaB: number;
  readonly gainR: number;
  readonly gainG: number;
  readonly gainB: number;
  readonly saturation: number;
}

const clampByte = (value: number): number => clamp(value, 0, 255);

export function kernelBrightness(data: Uint8ClampedArray, amount: number): void {
  if (amount === 0) return;
  const factor = 1 + amount;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = clampByte(data[i]! * factor);
    data[i + 1] = clampByte(data[i + 1]! * factor);
    data[i + 2] = clampByte(data[i + 2]! * factor);
  }
}

export function kernelContrast(data: Uint8ClampedArray, amount: number): void {
  if (amount === 0) return;
  const factor = (259 * (amount * 255 + 255)) / (255 * (259 - amount * 255));
  for (let i = 0; i < data.length; i += 4) {
    data[i] = clampByte(factor * (data[i]! - 128) + 128);
    data[i + 1] = clampByte(factor * (data[i + 1]! - 128) + 128);
    data[i + 2] = clampByte(factor * (data[i + 2]! - 128) + 128);
  }
}

export function kernelSaturation(data: Uint8ClampedArray, amount: number): void {
  if (amount === 1) return;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    data[i] = clampByte(gray + amount * (r - gray));
    data[i + 1] = clampByte(gray + amount * (g - gray));
    data[i + 2] = clampByte(gray + amount * (b - gray));
  }
}

export function kernelHueRotate(data: Uint8ClampedArray, degrees: number): void {
  if (degrees % 360 === 0) return;
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const r0 = 0.213 + cos * 0.787 - sin * 0.213;
  const r1 = 0.715 - cos * 0.715 - sin * 0.715;
  const r2 = 0.072 - cos * 0.072 + sin * 0.928;
  const g0 = 0.213 - cos * 0.213 + sin * 0.143;
  const g1 = 0.715 + cos * 0.285 + sin * 0.14;
  const g2 = 0.072 - cos * 0.072 - sin * 0.283;
  const b0 = 0.213 - cos * 0.213 - sin * 0.787;
  const b1 = 0.715 - cos * 0.715 + sin * 0.715;
  const b2 = 0.072 + cos * 0.928 + sin * 0.072;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    data[i] = clampByte(r * r0 + g * r1 + b * r2);
    data[i + 1] = clampByte(r * g0 + g * g1 + b * g2);
    data[i + 2] = clampByte(r * b0 + g * b1 + b * b2);
  }
}

export function kernelRgbLut(
  data: Uint8ClampedArray,
  redLut: Uint8Array,
  greenLut: Uint8Array,
  blueLut: Uint8Array,
): void {
  for (let i = 0; i < data.length; i += 4) {
    data[i] = redLut[data[i]!]!;
    data[i + 1] = greenLut[data[i + 1]!]!;
    data[i + 2] = blueLut[data[i + 2]!]!;
  }
}

export function kernelColorGrade(data: Uint8ClampedArray, p: ColorGradeKernelParams): void {
  const gammaDmR = p.gammaR - 1;
  const gammaDmG = p.gammaG - 1;
  const gammaDmB = p.gammaB - 1;
  const hasSat = p.saturation !== 1;
  const sat = p.saturation;
  const inv255 = 1 / 255;
  const invWidth = 1 / 0.16;
  const liftMin = 0.33 - 0.08;
  const gainMin = 0.66 - 0.08;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const lum255 = 0.299 * r + 0.587 * g + 0.114 * b;
    const lum = lum255 * inv255;

    let tl = (lum - liftMin) * invWidth;
    tl = tl <= 0 ? 0 : tl >= 1 ? 1 : tl * tl * (3 - 2 * tl);
    let tg = (lum - gainMin) * invWidth;
    tg = tg <= 0 ? 0 : tg >= 1 ? 1 : tg * tg * (3 - 2 * tg);

    const liftW = 1 - tl;
    const gainW = tg;
    const gammaW = tl * (1 - tg);

    let nr = r + p.liftR * liftW + r * gammaDmR * gammaW + p.gainR * gainW;
    let ng = g + p.liftG * liftW + g * gammaDmG * gammaW + p.gainG * gainW;
    let nb = b + p.liftB * liftW + b * gammaDmB * gammaW + p.gainB * gainW;

    if (hasSat) {
      nr = lum255 + (nr - lum255) * sat;
      ng = lum255 + (ng - lum255) * sat;
      nb = lum255 + (nb - lum255) * sat;
    }

    data[i] = nr < 0 ? 0 : nr > 255 ? 255 : nr;
    data[i + 1] = ng < 0 ? 0 : ng > 255 ? 255 : ng;
    data[i + 2] = nb < 0 ? 0 : nb > 255 ? 255 : nb;
  }
}

export function kernelNoise(data: Uint8ClampedArray, seed: number, amount: number): void {
  if (amount === 0) return;
  const scale = amount * 255;
  let state = (seed | 0) ^ 0x9e3779b9;
  for (let i = 0; i < data.length; i += 4) {
    state = (state + 0x9e3779b9) | 0;
    let t = Math.imul(state ^ (state >>> 16), 0x21f0aaad);
    t = Math.imul(t ^ (t >>> 15), 0x735a2d97);
    const n = (((t ^ (t >>> 15)) >>> 0) / 2147483648) - 1;
    const delta = n * scale;
    data[i] = clampByte(data[i]! + delta);
    data[i + 1] = clampByte(data[i + 1]! + delta);
    data[i + 2] = clampByte(data[i + 2]! + delta);
  }
}
