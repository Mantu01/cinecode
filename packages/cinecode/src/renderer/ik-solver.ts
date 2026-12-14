import type { Point } from "./shapes/index.js";
import type { Pose } from "./skeleton.js";

/** Target coordinate for inverse-kinematics solving. */
export interface IKTarget {
  readonly x: number;
  readonly y: number;
  readonly weight?: number;
}

/** Optional angular constraint bounds in radians relative to parent or root axis. */
export interface BoneConstraint {
  readonly minAngle?: number;
  readonly maxAngle?: number;
}

export interface TwoBoneIKResult {
  readonly angle1: number;
  readonly angle2: number;
  readonly elbow: Point;
  readonly end: Point;
  readonly reached: boolean;
}

export interface FabrikChainLink {
  readonly x: number;
  readonly y: number;
  readonly length: number;
  readonly minAngle?: number;
  readonly maxAngle?: number;
}

export interface FabrikIKResult {
  readonly points: readonly Point[];
  readonly angles: readonly number[];
  readonly end: Point;
  readonly reached: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function clampAngle(angle: number, constraint?: BoneConstraint): number {
  if (!constraint) return angle;
  const min = constraint.minAngle ?? Number.NEGATIVE_INFINITY;
  const max = constraint.maxAngle ?? Number.POSITIVE_INFINITY;
  return clamp(angle, min, max);
}

/** Wraps an angle difference cleanly into `[-Math.PI, Math.PI]`. */
export function normalizeAngleDelta(delta: number): number {
  let d = ((delta + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Solves analytical 2-bone inverse kinematics with reach clamping (zero NaN/singularities)
 * and optional per-bone angle limits.
 */
export function solveTwoBoneIK(
  rootPos: Point,
  l1Raw: number,
  l2Raw: number,
  targetPos: Point,
  bendDirection: 1 | -1 = 1,
  constraint1?: BoneConstraint,
  constraint2?: BoneConstraint,
): TwoBoneIKResult {
  const l1 = Math.max(1e-4, Math.abs(l1Raw));
  const l2 = Math.max(1e-4, Math.abs(l2Raw));
  const dx = targetPos.x - rootPos.x;
  const dy = targetPos.y - rootPos.y;
  const rawDist = Math.hypot(dx, dy);
  const baseAngle = rawDist > 1e-6 ? Math.atan2(dy, dx) : 0;

  const minReach = Math.max(1e-4, Math.abs(l1 - l2) + 1e-4);
  const maxReach = Math.max(minReach, l1 + l2 - 1e-4);
  const dist = clamp(rawDist, minReach, maxReach);
  const reached = rawDist >= minReach - 1e-3 && rawDist <= l1 + l2 + 1e-3;

  const cos1 = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const cos2 = clamp((l1 * l1 + l2 * l2 - dist * dist) / (2 * l1 * l2), -1, 1);

  const rawAngle1 = baseAngle + bendDirection * Math.acos(cos1);
  const rawRelAngle2 = -bendDirection * (Math.PI - Math.acos(cos2));

  const angle1 = clampAngle(rawAngle1, constraint1);
  const relAngle2 = clampAngle(rawRelAngle2, constraint2);
  const worldAngle2 = angle1 + relAngle2;

  const elbow: Point = {
    x: rootPos.x + Math.cos(angle1) * l1,
    y: rootPos.y + Math.sin(angle1) * l1,
  };
  const end: Point = {
    x: elbow.x + Math.cos(worldAngle2) * l2,
    y: elbow.y + Math.sin(worldAngle2) * l2,
  };
  return { angle1, angle2: relAngle2, elbow, end, reached };
}

function projectDir(from: Point, to: Point, length: number): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  if (d <= 1e-6) return { x: from.x + length, y: from.y };
  const s = length / d;
  return { x: from.x + dx * s, y: from.y + dy * s };
}

/**
 * Iterative deterministic FABRIK solver for N-bone chains (arms, tails, capes, tentacles)
 * with optional joint angle limits and straight-reach fallback when target exceeds chain length.
 */
export function solveFabrikIK(
  chain: readonly FabrikChainLink[],
  targetPos: Point,
  constraintsOrIterations?: readonly BoneConstraint[] | number,
  iterationsArg = 12,
  tolerance = 0.25,
): FabrikIKResult {
  if (chain.length === 0) {
    return { points: [{ x: targetPos.x, y: targetPos.y }], angles: [], end: targetPos, reached: true };
  }
  const constraints = Array.isArray(constraintsOrIterations) ? constraintsOrIterations : [];
  const maxIter = typeof constraintsOrIterations === "number" ? Math.max(1, constraintsOrIterations) : Math.max(1, iterationsArg);
  const root: Point = { x: chain[0]!.x, y: chain[0]!.y };
  const lengths = chain.map((c) => Math.max(1e-4, Math.abs(c.length)));
  const totalLen = lengths.reduce((sum, l) => sum + l, 0);
  const pts: Point[] = [root];
  for (let i = 0; i < chain.length; i += 1) {
    const cur = chain[i]!;
    const prev = pts[i]!;
    pts.push({ x: prev.x + cur.length, y: prev.y });
  }

  const distToTarget = Math.hypot(targetPos.x - root.x, targetPos.y - root.y);
  if (distToTarget >= totalLen - 1e-4) {
    const dirAngle = distToTarget > 1e-6 ? Math.atan2(targetPos.y - root.y, targetPos.x - root.x) : 0;
    for (let i = 0; i < lengths.length; i += 1) {
      const lim = constraints[i] ?? chain[i];
      const ang = clampAngle(dirAngle, lim);
      const prev = pts[i]!;
      pts[i + 1] = { x: prev.x + Math.cos(ang) * lengths[i]!, y: prev.y + Math.sin(ang) * lengths[i]! };
    }
  } else {
    for (let iter = 0; iter < maxIter; iter += 1) {
      const tip = pts[pts.length - 1]!;
      if (Math.hypot(targetPos.x - tip.x, targetPos.y - tip.y) <= tolerance) break;

      pts[pts.length - 1] = { x: targetPos.x, y: targetPos.y };
      for (let i = pts.length - 2; i >= 0; i -= 1) {
        pts[i] = projectDir(pts[i + 1]!, pts[i]!, lengths[i]!);
      }

      pts[0] = root;
      for (let i = 0; i < lengths.length; i += 1) {
        const nextPt = projectDir(pts[i]!, pts[i + 1]!, lengths[i]!);
        const lim = constraints[i] ?? chain[i];
        if (lim && (lim.minAngle !== undefined || lim.maxAngle !== undefined)) {
          const parentAng = i > 0 ? Math.atan2(pts[i]!.y - pts[i - 1]!.y, pts[i]!.x - pts[i - 1]!.x) : 0;
          const worldAng = Math.atan2(nextPt.y - pts[i]!.y, nextPt.x - pts[i]!.x);
          const rel = clampAngle(normalizeAngleDelta(worldAng - parentAng), lim);
          const clampedWorld = parentAng + rel;
          pts[i + 1] = {
            x: pts[i]!.x + Math.cos(clampedWorld) * lengths[i]!,
            y: pts[i]!.y + Math.sin(clampedWorld) * lengths[i]!,
          };
        } else {
          pts[i + 1] = nextPt;
        }
      }
    }
  }

  const angles: number[] = [];
  for (let i = 0; i < lengths.length; i += 1) {
    angles.push(Math.atan2(pts[i + 1]!.y - pts[i]!.y, pts[i + 1]!.x - pts[i]!.x));
  }
  const end = pts[pts.length - 1]!;
  return {
    points: pts,
    angles,
    end,
    reached: Math.hypot(targetPos.x - end.x, targetPos.y - end.y) <= Math.max(tolerance, 1.0),
  };
}

/** Smoothly interpolates two skeletal angle poses using shortest-arc angular blending. */
export function interpolatePose(
  poseA: Pose,
  poseB: Pose,
  rawT: number,
  easing?: (t: number) => number,
): Pose {
  const clamped = clamp(rawT, 0, 1);
  const t = easing ? easing(clamped) : clamped;
  const out: Record<string, number> = {};
  const keys = new Set([...Object.keys(poseA), ...Object.keys(poseB)]);
  for (const key of keys) {
    const a = poseA[key] ?? poseB[key] ?? 0;
    const b = poseB[key] ?? poseA[key] ?? 0;
    out[key] = a + normalizeAngleDelta(b - a) * t;
  }
  return out;
}
