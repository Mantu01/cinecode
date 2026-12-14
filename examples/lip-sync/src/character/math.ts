import { noise1d } from "cinecode/random";
import type { CanvasDrawContext } from "cinecode";

export type CanvasCtx = CanvasDrawContext["ctx"];

export const TAU = Math.PI * 2;

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function smoothNoise(seed: number, time: number, freq: number): number {
  const scaled = time * freq;
  const i = Math.floor(scaled);
  const f = scaled - i;
  const u = f * f * (3 - 2 * f);
  const a = noise1d(seed + i * 17, i * 0.37) * 2 - 1;
  const b = noise1d(seed + (i + 1) * 17, (i + 1) * 0.37) * 2 - 1;
  return lerp(a, b, u);
}

export function blinkCurve(time: number, seed: number): number {
  const period = 3.7;
  const cycle = Math.floor(time / period);
  const jitter = (noise1d(seed + cycle * 31, cycle * 0.71) - 0.5) * 0.9;
  const phase = time - cycle * period;
  const center = 2.1 + jitter * 0.4;
  const dist = Math.abs(phase - center);
  if (dist > 0.11) return 0;
  const norm = 1 - dist / 0.11;
  return norm * norm;
}

export function roundedRectPath(ctx: CanvasCtx, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}
