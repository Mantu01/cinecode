import type { CanvasDrawContext } from "cinecode";

export type CanvasCtx = CanvasDrawContext["ctx"];

export const VIDEO_WIDTH = 1920;
export const VIDEO_HEIGHT = 1080;
export const VIDEO_FPS = 60;
export const VIDEO_DURATION = 60;
export const TOTAL_FRAMES = VIDEO_FPS * VIDEO_DURATION;

export const BPM = 120;
export const BEAT_SEC = 60 / BPM;
export const BAR_SEC = BEAT_SEC * 4;
export const TAU = Math.PI * 2;

export const FONTS = {
  display: '"Segoe UI Variable", "Bahnschrift", "Segoe UI", Arial, sans-serif',
  sans: '"Segoe UI", "Segoe UI Variable", Arial, sans-serif',
  mono: '"Cascadia Code", "Cascadia Mono", Consolas, monospace',
} as const;

export const PALETTE = {
  bg: "#05070e",
  bgDeep: "#03050a",
  bgElevated: "#0a1020",
  cardBg: "rgba(10, 17, 34, 0.76)",
  cardBorder: "rgba(148, 184, 255, 0.18)",
  cardGleam: "rgba(255, 255, 255, 0.28)",
  cyan: "#22d3ee",
  sky: "#38bdf8",
  indigo: "#6366f1",
  violet: "#a855f7",
  magenta: "#ec4899",
  emerald: "#34d399",
  amber: "#f59e0b",
  white: "#f8fafc",
  silver: "#cbd5e1",
  muted: "#64748b",
} as const;

export const ACTS = {
  coldOpen: { start: 0, end: 8 },
  heroReveal: { start: 8, end: 16 },
  codeToCinema: { start: 16, end: 26 },
  proceduralWave: { start: 26, end: 30 },
  geometry3d: { start: 30, end: 34 },
  dataViz: { start: 34, end: 38 },
  audioEngine: { start: 38, end: 48 },
  cliFinale: { start: 48, end: 54 },
  brandLockup: { start: 54, end: 60 },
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

export function easeOutQuart(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u * u;
}

export function easeOutExpo(t: number): number {
  const x = clamp01(t);
  return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function springOut(t: number, freq = 10.5, damping = 6.2): number {
  const x = clamp01(t);
  if (x === 0) return 0;
  if (x >= 1) return 1;
  const decay = Math.exp(-damping * x);
  const osc = Math.cos(freq * x);
  const sin = Math.sin(freq * x) * (damping / freq);
  return clamp(1 - decay * (osc + sin), 0, 1.12);
}

export function beatPhase(timeSec: number): number {
  const b = timeSec / BEAT_SEC;
  return b - Math.floor(b);
}

export function beatPulse(timeSec: number, sharpness = 5.5): number {
  return Math.exp(-beatPhase(timeSec) * sharpness);
}

export function barPulse(timeSec: number, sharpness = 4.2): number {
  const b = timeSec / BAR_SEC;
  const ph = b - Math.floor(b);
  return Math.exp(-ph * sharpness);
}

export function formatTimecode(timeSec: number): string {
  const clamped = clamp(timeSec, 0, VIDEO_DURATION);
  const whole = Math.floor(clamped);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  const frames = Math.floor((clamped - whole) * VIDEO_FPS) % VIDEO_FPS;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  const ff = String(frames).padStart(2, "0");
  return `00:${mm}:${ss}:${ff}`;
}
