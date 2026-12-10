import { TAU } from "./math.ts";

export type SideGaitMode = "trot" | "bound" | "paddle" | "idle";

export interface SideDogPose {
  readonly x: number;
  readonly y: number;
  readonly scale?: number;
  readonly dir?: 1 | -1;
  readonly tilt?: number;
  readonly time: number;
  readonly gaitMode: SideGaitMode;
  readonly gaitPhase: number;
  readonly lookX?: number;
  readonly lookY?: number;
  readonly tailSpeed?: number;
  readonly squashX?: number;
  readonly squashY?: number;
  readonly earVelocity?: number;
  readonly glowColor?: string;
}

export interface LimbAngles {
  readonly hip: number;
  readonly knee: number;
  readonly paw: number;
}

export interface GaitSolution {
  readonly bodyY: number;
  readonly pitch: number;
  readonly stretchX: number;
  readonly stretchY: number;
  readonly fl: LimbAngles;
  readonly fr: LimbAngles;
  readonly bl: LimbAngles;
  readonly br: LimbAngles;
}

function trotLimb(phase: number, isFront: boolean): LimbAngles {
  const p = ((phase % 1) + 1) % 1;
  const swing = Math.sin(p * TAU);
  const lift = Math.max(0, Math.sin(p * TAU));
  if (isFront) {
    return { hip: swing * 0.54, knee: -lift * 0.65 - 0.1, paw: lift * 0.38 - swing * 0.12 };
  }
  return { hip: swing * 0.5 - 0.06, knee: lift * 0.62 + 0.16, paw: -lift * 0.32 - swing * 0.1 };
}

export function solveSideGait(mode: SideGaitMode, phase: number, time: number): GaitSolution {
  if (mode === "trot") {
    const bob = -Math.abs(Math.sin(phase * TAU)) * 7;
    return {
      bodyY: bob,
      pitch: Math.sin(phase * TAU * 2) * 0.045,
      stretchX: 1 + Math.sin(phase * TAU * 2) * 0.022,
      stretchY: 1 - Math.sin(phase * TAU * 2) * 0.022,
      fl: trotLimb(phase, true),
      br: trotLimb(phase + 0.05, false),
      fr: trotLimb(phase + 0.5, true),
      bl: trotLimb(phase + 0.55, false),
    };
  }
  if (mode === "bound") {
    const s = Math.sin(phase * TAU);
    const c = Math.cos(phase * TAU);
    return {
      bodyY: -Math.max(0, s) * 14,
      pitch: -c * 0.2,
      stretchX: 1 + Math.abs(c) * 0.065,
      stretchY: 1 - Math.abs(c) * 0.045,
      fl: { hip: -0.55 * s + 0.2, knee: -0.34, paw: 0.28 },
      fr: { hip: -0.42 * s + 0.12, knee: -0.42, paw: 0.24 },
      bl: { hip: 0.58 * s - 0.22, knee: 0.34, paw: -0.22 },
      br: { hip: 0.48 * s - 0.15, knee: 0.38, paw: -0.18 },
    };
  }
  if (mode === "paddle") {
    const a1 = Math.sin(time * 7.2);
    const a2 = Math.sin(time * 7.2 + Math.PI);
    return {
      bodyY: Math.sin(time * 2.6) * 6,
      pitch: Math.sin(time * 2.1) * 0.08,
      stretchX: 1,
      stretchY: 1,
      fl: { hip: a1 * 0.46 + 0.24, knee: -0.5 - Math.max(0, a1) * 0.32, paw: 0.32 },
      fr: { hip: a2 * 0.46 + 0.24, knee: -0.5 - Math.max(0, a2) * 0.32, paw: 0.32 },
      bl: { hip: a2 * 0.42 - 0.18, knee: 0.44 + Math.max(0, a2) * 0.28, paw: -0.28 },
      br: { hip: a1 * 0.42 - 0.18, knee: 0.44 + Math.max(0, a1) * 0.28, paw: -0.28 },
    };
  }
  const breath = Math.sin(time * 3.2);
  return {
    bodyY: breath * 1.5,
    pitch: 0,
    stretchX: 1 + breath * 0.012,
    stretchY: 1 - breath * 0.012,
    fl: { hip: 0.03, knee: -0.05, paw: 0.02 },
    fr: { hip: -0.03, knee: 0.03, paw: 0 },
    bl: { hip: 0.06, knee: 0.06, paw: -0.08 },
    br: { hip: -0.03, knee: 0.04, paw: -0.02 },
  };
}
