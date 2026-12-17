import { motionDriver } from "../renderer/secondary-motion.js";
import { limbIk } from "../renderer/ik-solver.js";
import { ribbonPath, type VariableWidthPathOptions } from "../renderer/cel-ink.js";
import type { Point } from "../renderer/shapes/index.js";
import { poseTransforms, type Bone, type Pose } from "../renderer/skeleton.js";
import { unwrapNode } from "./chain.js";
import { shape } from "./nodes.js";
import { group, type ChildInput } from "./nodes-containers.js";
import type { ChainableNode } from "./types.js";

export interface BoneNodeSpec extends Bone {
  readonly kind: "bone";
  readonly parts?: readonly ChildInput[];
}

export interface BoneOptions {
  readonly parent?: string | null;
  readonly length?: number;
  readonly angle?: number;
  readonly minAngle?: number;
  readonly maxAngle?: number;
  readonly offset?: Point;
  readonly zIndex?: number;
  readonly parts?: readonly ChildInput[];
}

export interface RigIKConstraint {
  readonly upperBone: string;
  readonly lowerBone: string;
  readonly target: Point;
  readonly bendDirection?: 1 | -1;
}

export interface RigOptions extends Record<string, unknown> {
  readonly id?: string;
  readonly bones?: readonly (Bone | BoneNodeSpec)[];
  readonly pose?: Pose;
  readonly ikTargets?: readonly RigIKConstraint[];
  readonly parts?: readonly ChildInput[];
}

/** Declares a skeletal bone with optional bounds, zIndex sorting, and directly attached visual parts. */
export function bone(name: string, options: BoneOptions = {}): BoneNodeSpec {
  return Object.freeze({
    kind: "bone",
    name,
    parent: options.parent ?? null,
    length: options.length ?? 32,
    angle: options.angle ?? 0,
    ...(options.minAngle !== undefined ? { minAngle: options.minAngle } : {}),
    ...(options.maxAngle !== undefined ? { maxAngle: options.maxAngle } : {}),
    ...(options.offset !== undefined ? { offset: options.offset } : {}),
    ...(options.zIndex !== undefined ? { zIndex: options.zIndex } : {}),
    ...(options.parts ? { parts: options.parts } : {}),
  });
}

function attachPartToBone(part: ChildInput, boneName: string): Record<string, unknown> {
  const raw = unwrapNode(part) as Record<string, unknown>;
  return raw.attachBone ? raw : { ...raw, attachBone: boneName };
}

/** Declares an articulated 2D skeletal rig compiling directly into a hierarchical group. */
export function rig(
  bonesOrOptions: readonly (Bone | BoneNodeSpec)[] | RigOptions,
  parts: readonly ChildInput[] = [],
  extraOptions: Record<string, unknown> = {},
): ChainableNode {
  const optsObj: RigOptions | null = Array.isArray(bonesOrOptions) ? null : (bonesOrOptions as RigOptions);
  const rawBones = optsObj ? (optsObj.bones ?? []) : (bonesOrOptions as readonly (Bone | BoneNodeSpec)[]);
  const allParts: ChildInput[] = [...(optsObj ? (optsObj.parts ?? []) : parts)];
  const skeleton: Bone[] = [];

  for (const b of rawBones) {
    skeleton.push({
      name: b.name,
      parent: b.parent,
      length: b.length,
      angle: b.angle,
      ...(b.minAngle !== undefined ? { minAngle: b.minAngle } : {}),
      ...(b.maxAngle !== undefined ? { maxAngle: b.maxAngle } : {}),
      ...(b.offset !== undefined ? { offset: b.offset } : {}),
      ...(b.zIndex !== undefined ? { zIndex: b.zIndex } : {}),
    });
    if ("parts" in b && Array.isArray(b.parts)) {
      for (const p of b.parts) allParts.push(attachPartToBone(p, b.name) as never);
    }
  }

  const pose: Record<string, number> = { ...(optsObj?.pose ?? {}) };
  const solved = poseTransforms(skeleton, pose, { x: 0, y: 0 });
  const ikTargets = optsObj?.ikTargets;
  if (ikTargets && ikTargets.length > 0) {
    const byName = new Map(skeleton.map((b) => [b.name, b]));
    for (const ik of ikTargets) {
      const upper = byName.get(ik.upperBone);
      const lower = byName.get(ik.lowerBone);
      const rootPt = solved.joints[ik.upperBone];
      if (!upper || !lower || !rootPt) continue;
      const parentWorldAngle = upper.parent ? (solved.worldAngles[upper.parent] ?? 0) : 0;
      const res = limbIk(rootPt, upper.length, lower.length, ik.target, ik.bendDirection ?? 1);
      pose[upper.name] = res.angle1 - parentWorldAngle;
      pose[lower.name] = res.angle2;
    }
  }

  const optsRest: Record<string, unknown> = optsObj ? { ...optsObj, ...extraOptions } : { ...extraOptions };
  delete optsRest.bones;
  delete optsRest.parts;
  delete optsRest.ikTargets;
  delete optsRest.pose;
  return group(allParts, {
    ...optsRest,
    skeleton,
    ...(Object.keys(pose).length > 0 ? { pose } : {}),
  });
}

/** Tapered variable-width vector ink stroke node built over analytical ribbon polygons. */
export function ink(
  spine: readonly Point[],
  options: VariableWidthPathOptions & { readonly fill?: string } & Record<string, unknown> = {},
): ChainableNode {
  const { width, widths, taperStart, taperEnd, closed, fill = "#111827", ...rest } = options;
  const ribbon = ribbonPath(spine, { width, widths, taperStart, taperEnd, closed });
  return shape("path", { ...rest, d: ribbon.d, fill });
}

/** Samples a deterministic math motion function into a `keyframes` map entry ready for AIR nodes. */
export function drive(
  property: string,
  fn: (time: number, progress: number) => number | string | boolean,
  options: { readonly from?: number; readonly to: number; readonly fps?: number; readonly samplesPerSec?: number },
): Record<string, ReadonlyArray<{ readonly at: number; readonly value: unknown }>> {
  const samples = motionDriver(fn, options);
  return { [property]: samples.map(([at, value]) => ({ at, value })) };
}
