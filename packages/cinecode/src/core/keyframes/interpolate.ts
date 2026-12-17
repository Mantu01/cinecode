import { mixHexColors } from "../../shared/color.js";
import type { Progress } from "../easing/curve.js";
import type { EasingDescriptor } from "../types/easing.js";
import { cubicBezier, curveProgress } from "../easing/curve.js";
import {
  DEFAULT_SPRING,
  normalizeInterpolation,
  type KeyframeInterpolationInput,
  type SpringParameters,
} from "./types.js";

export { cubicBezier as cubicBezierProgress };

export function springSettleDuration(parameters: Partial<SpringParameters> = {}): number {
  const stiffness = parameters.stiffness ?? DEFAULT_SPRING.stiffness;
  const damping = parameters.damping ?? DEFAULT_SPRING.damping;
  const mass = parameters.mass ?? DEFAULT_SPRING.mass;
  const omega = Math.sqrt(Math.max(1e-6, stiffness) / Math.max(1e-6, mass));
  const zeta = damping / (2 * Math.sqrt(Math.max(1e-6, stiffness * mass)));
  const rate = zeta > 0 ? zeta * omega : omega;
  return Math.min(10, Math.max(0.05, 4 / Math.max(1e-6, rate)));
}

export function springEase(parameters: Partial<SpringParameters> = {}): Progress {
  const stiffness = parameters.stiffness ?? DEFAULT_SPRING.stiffness;
  const damping = parameters.damping ?? DEFAULT_SPRING.damping;
  const mass = parameters.mass ?? DEFAULT_SPRING.mass;
  const velocity = parameters.velocity ?? 0;
  const duration = parameters.durationSeconds ?? springSettleDuration(parameters);
  const omega = Math.sqrt(Math.max(1e-6, stiffness) / Math.max(1e-6, mass));
  const zeta = damping / (2 * Math.sqrt(Math.max(1e-6, stiffness * mass)));
  if (zeta < 1 - 1e-6) {
    const dampedOmega = omega * Math.sqrt(1 - zeta * zeta);
    const coefficient = (zeta * omega - velocity) / dampedOmega;
    return (t) => {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      const time = t * duration;
      const envelope = Math.exp(-zeta * omega * time);
      return 1 - envelope * (Math.cos(dampedOmega * time) + coefficient * Math.sin(dampedOmega * time));
    };
  }
  if (zeta <= 1 + 1e-6) {
    return (t) => {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      const time = t * duration;
      return 1 - Math.exp(-omega * time) * (1 + (omega - velocity) * time);
    };
  }
  const root = Math.sqrt(zeta * zeta - 1);
  const slow = -omega * (zeta - root);
  const fast = -omega * (zeta + root);
  const slowWeight = (velocity - fast) / (slow - fast);
  const fastWeight = 1 - slowWeight;
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const time = t * duration;
    return 1 - (slowWeight * Math.exp(slow * time) + fastWeight * Math.exp(fast * time));
  };
}

export function interpolationProgress(input: KeyframeInterpolationInput, _fps: number): Progress {
  const interpolation = normalizeInterpolation(input);
  switch (interpolation.type) {
    case "linear":
      return (t) => t;
    case "hold":
    case "step":
      return () => 0;
    case "bezier":
      return cubicBezier(interpolation.x1, interpolation.y1, interpolation.x2, interpolation.y2);
    case "spring":
      return springEase(interpolation.spring);
  }
}

export function keyframeProgress(
  interpolation: KeyframeInterpolationInput | undefined,
  easing: EasingDescriptor | undefined,
  fps: number,
): Progress {
  if (interpolation !== undefined) return interpolationProgress(interpolation, fps);
  if (easing !== undefined) return curveProgress(easing, fps);
  return (t) => t;
}

export function interpolateNumber(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

export interface VectorLike {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
}

export function interpolateVector(from: VectorLike, to: VectorLike, t: number): VectorLike {
  const fromZ = from.z ?? 0;
  const toZ = to.z ?? 0;
  if (from.z === undefined && to.z === undefined) {
    return { x: interpolateNumber(from.x, to.x, t), y: interpolateNumber(from.y, to.y, t) };
  }
  return {
    x: interpolateNumber(from.x, to.x, t),
    y: interpolateNumber(from.y, to.y, t),
    z: interpolateNumber(fromZ, toZ, t),
  };
}

export interface RgbaLike {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a?: number;
}

export function interpolateRgba(from: RgbaLike, to: RgbaLike, t: number): RgbaLike {
  return {
    r: interpolateNumber(from.r, to.r, t),
    g: interpolateNumber(from.g, to.g, t),
    b: interpolateNumber(from.b, to.b, t),
    a: interpolateNumber(from.a ?? 1, to.a ?? 1, t),
  };
}

export function interpolateColor(from: string, to: string, t: number): string {
  if (t <= 0) return from;
  if (t >= 1) return to;
  return mixHexColors(from, to, t);
}

export function interpolateArray(from: readonly number[], to: readonly number[], t: number): number[] {
  return from.map((value, index) => interpolateNumber(value, to[index] ?? value, t));
}

function isVectorLike(value: unknown): value is VectorLike {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { x?: unknown; y?: unknown };
  return typeof candidate.x === "number" && typeof candidate.y === "number";
}

function isRgbaLike(value: unknown): value is RgbaLike {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { r?: unknown; g?: unknown; b?: unknown };
  return typeof candidate.r === "number" && typeof candidate.g === "number" && typeof candidate.b === "number";
}

export function interpKeyframe(from: unknown, to: unknown, t: number): unknown {
  if (typeof from === "number" && typeof to === "number") return interpolateNumber(from, to, t);
  if (typeof from === "string" && typeof to === "string") return interpolateColor(from, to, t);
  if (isVectorLike(from) && isVectorLike(to)) return interpolateVector(from, to, t);
  if (isRgbaLike(from) && isRgbaLike(to)) return interpolateRgba(from, to, t);
  if (Array.isArray(from) && Array.isArray(to)) {
    const numeric = from.every((value) => typeof value === "number") && to.every((value) => typeof value === "number");
    if (numeric) return interpolateArray(from as readonly number[], to as readonly number[], t);
    return from.map((value, index) => interpKeyframe(value, to[index] ?? value, t));
  }
  return t < 1 ? from : to;
}
