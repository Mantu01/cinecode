import type { CanvasDrawContext } from "cinecode";
import { AUDIO_RMS, AUDIO_SPECTRUM } from "../audio/spectrum-data.ts";

export type CanvasCtx = CanvasDrawContext["ctx"];

export const VIDEO_WIDTH = 1920;
export const VIDEO_HEIGHT = 1080;
export const VIDEO_FPS = 60;
export const VIDEO_DURATION = 20;
export const TAU = Math.PI * 2;

export const FONTS = {
  display: '"Bahnschrift", "Segoe UI", Arial, sans-serif',
  sans: '"Segoe UI", Arial, sans-serif',
  mono: '"Consolas", "Cascadia Mono", monospace',
} as const;

export const SPACE_COLORS = {
  bgTop: "#192442",
  bgMid: "#131c36",
  bgBottom: "#0c1326",
  orbitDot: "rgba(155, 186, 232, 0.36)",
  starGold: "#f8c644",
  starGoldGlow: "rgba(248, 198, 68, 0.45)",
  starWhite: "#e8f2ff",
  moonBase: "#dfd292",
  moonShade: "#c7b978",
  moonCrater: "#bcae6d",
  roverBody: "#edf2f7",
  roverShade: "#99a7b8",
  saturnSphere: "#f3cf68",
  saturnBand: "#e6b84a",
  saturnRing: "#eaa033",
  saturnRingLight: "#f6be4e",
  earthOcean: "#1b82a4",
  earthLandA: "#dad07d",
  earthLandB: "#8dc675",
  marsBase: "#d85959",
  marsShade: "#b84040",
  rocketRed: "#d83b2d",
  rocketWhite: "#f4f6fa",
  rocketTeal: "#4bb7c9",
  rocketTealDark: "#2d899b",
  flameOuter: "#f57c20",
  flameInner: "#ffd44d",
  asteroidBase: "#e66d33",
  asteroidShade: "#bf4f1d",
  ufoBody: "#9cb8c9",
  ufoDark: "#6d8b9e",
  ufoDome: "#f3e18f",
  sunCore: "#f5a623",
  sunBright: "#ffd35a",
} as const;

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function invLerp(a: number, b: number, v: number): number {
  if (b === a) return 0;
  return clamp01((v - a) / (b - a));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = invLerp(edge0, edge1, x);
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

export function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export function springOut(t: number, freq = 10, damping = 6.5): number {
  const x = clamp01(t);
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const decay = Math.exp(-damping * x);
  return clamp(1 - decay * (Math.cos(freq * x) + Math.sin(freq * x) * (damping / freq)), 0, 1.15);
}

export function blinkFactor(time: number, offset = 0.4, period = 3.1): number {
  const m = (time + offset) % period;
  if (m > 0.16) return 0;
  return Math.sin((m / 0.16) * Math.PI);
}

export function getAudioEnergy(time: number): { readonly rms: number; readonly bass: number; readonly sparkle: number } {
  const fExact = clamp(time * VIDEO_FPS, 0, AUDIO_RMS.length - 1);
  const f0 = Math.floor(fExact);
  const f1 = Math.min(AUDIO_RMS.length - 1, f0 + 1);
  const frac = fExact - f0;
  const rms = lerp(AUDIO_RMS[f0] ?? 0, AUDIO_RMS[f1] ?? 0, frac);
  const b0 = AUDIO_SPECTRUM[f0] ?? [];
  const b1 = AUDIO_SPECTRUM[f1] ?? [];
  const bass = lerp(b0[2] ?? 0, b1[2] ?? 0, frac) / 255;
  const sparkle = lerp(b0[22] ?? 0, b1[22] ?? 0, frac) / 255;
  return { rms, bass, sparkle };
}

export function drawSpacedText(
  ctx: CanvasCtx,
  text: string,
  x: number,
  y: number,
  letterSpacing: number,
  align: "left" | "center" | "right" = "center",
): void {
  if (text.length === 0) return;
  let total = 0;
  for (let i = 0; i < text.length; i += 1) {
    total += ctx.measureText(text[i]!).width;
    if (i < text.length - 1) total += letterSpacing;
  }
  let cursor = align === "center" ? x - total * 0.5 : align === "right" ? x - total : x;
  ctx.textAlign = "left";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    ctx.fillText(ch, cursor, y);
    cursor += ctx.measureText(ch).width + letterSpacing;
  }
}
