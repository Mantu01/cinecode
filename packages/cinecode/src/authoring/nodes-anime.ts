import type { AudioBuffer } from "../audio/types.js";
import { noise1d } from "../core/random/index.js";
import { parseDurationInput } from "../core/time-input.js";
import { createError, ErrorCode } from "../errors/index.js";
import {
  resolveCelShadeVectors,
  variableWidthPath,
  type CelShadeConfig,
  type VariableWidthPathOptions,
} from "../renderer/cel-ink.js";
import { sampleMotionDriver } from "../renderer/secondary-motion.js";
import { solveTwoBoneIK } from "../renderer/ik-solver.js";
import type { Point } from "../renderer/shapes/index.js";
import { poseSkeletonTransforms, type Bone, type Pose } from "../renderer/skeleton.js";
import { alignBoundariesWithAudioEnvelope, sampleLipSyncCurve } from "../tts/audio-envelope.js";
import { buildPhonemeBoundaries, VISEME_CODES, type PhonemeVisemeCue } from "../tts/phoneme-g2p.js";
import { unwrapNode } from "./chain.js";
import { shape } from "./nodes.js";
import { cel } from "./nodes-advanced.js";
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

/**
 * Declares an articulated 2D character rig compiling directly into a hierarchical group
 * with acyclic validation, bone-attached parts, zIndex sorting, and optional 2-bone IK pre-solve.
 */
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
  const solved = poseSkeletonTransforms(skeleton, pose, { x: 0, y: 0 });
  const ikTargets = optsObj?.ikTargets;
  if (ikTargets && ikTargets.length > 0) {
    const byName = new Map(skeleton.map((b) => [b.name, b]));
    for (const ik of ikTargets) {
      const upper = byName.get(ik.upperBone);
      const lower = byName.get(ik.lowerBone);
      const rootPt = solved.joints[ik.upperBone];
      if (!upper || !lower || !rootPt) continue;
      const parentWorldAngle = upper.parent ? (solved.worldAngles[upper.parent] ?? 0) : 0;
      const res = solveTwoBoneIK(rootPt, upper.length, lower.length, ik.target, ik.bendDirection ?? 1);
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

export interface LipSyncOptions extends Record<string, unknown> {
  readonly audioRef?: string;
  readonly script?: string;
  readonly text?: string;
  readonly cues?: readonly PhonemeVisemeCue[];
  readonly audioSamples?: Float32Array | readonly number[];
  readonly sampleRate?: number;
  readonly fps?: number;
  readonly duration?: number | string;
  readonly threshold?: number;
  readonly minDwellFrames?: number;
  readonly visemes: Readonly<Record<string, ChildInput | Record<string, unknown>>>;
}

/**
 * Automated declarative lip-sync builder combining phoneme G2P timing, optional PCM waveform
 * envelope gating, and hysteresis holding directly into an indexed `cel()` timeline node.
 */
export function lipSync(options: LipSyncOptions): ChainableNode {
  if (options.audioRef !== undefined && options.audioRef.trim().length === 0) {
    throw createError(ErrorCode.CC3007, { kind: "audio", id: "", available: "non-empty audioRef id" });
  }
  const visemeEntries = options.visemes ? Object.entries(options.visemes) : [];
  if (visemeEntries.length === 0) {
    throw createError(ErrorCode.CC3007, { kind: "viseme", id: "visemes", available: VISEME_CODES.join(", ") });
  }

  const fps = Math.max(1, options.fps ?? 30);
  const rawDur = options.duration ?? 3;
  const parsedDur = typeof rawDur === "number" ? { ok: true as const, seconds: rawDur } : parseDurationInput(rawDur, fps);
  const durationSec = Math.max(0.1, parsedDur.ok ? parsedDur.seconds : 3);
  const text = options.script ?? options.text ?? "";
  const minDwellFrames = options.minDwellFrames ?? 2;
  const threshold = options.threshold ?? 0.02;
  const rawCues = options.cues && options.cues.length > 0
    ? options.cues
    : buildPhonemeBoundaries(text, 0, durationSec, { fps, minDwellFrames });

  let alignedCues = rawCues;
  if (options.audioSamples && options.audioSamples.length > 0) {
    const data = options.audioSamples instanceof Float32Array ? options.audioSamples : Float32Array.from(options.audioSamples);
    const buffer: AudioBuffer = { sampleRate: options.sampleRate ?? 48000, channels: 1, length: data.length, data };
    alignedCues = alignBoundariesWithAudioEnvelope(rawCues, buffer, {
      fps,
      silenceThreshold: threshold,
      minDwellFrames,
    });
  }

  const fallbackItem = options.visemes.rest ?? visemeEntries[0]![1];
  const celCues: Array<{ readonly atFrame: number; readonly item: Record<string, unknown> }> = [];
  let prevViseme = "";
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  for (let f = 0; f < totalFrames; f += 1) {
    const sample = sampleLipSyncCurve(alignedCues, f / fps);
    if (sample.viseme === prevViseme && celCues.length > 0) continue;
    prevViseme = sample.viseme;
    const raw = options.visemes[sample.viseme] ?? fallbackItem;
    celCues.push({ atFrame: f, item: unwrapNode(raw as ChildInput) as unknown as Record<string, unknown> });
  }
  if (celCues.length === 0) {
    celCues.push({ atFrame: 0, item: unwrapNode(fallbackItem as ChildInput) as unknown as Record<string, unknown> });
  }

  const {
    audioRef: _a, script: _s, text: _t, cues: _c, audioSamples: _as,
    sampleRate: _sr, fps: _f, threshold: _th, minDwellFrames: _md, visemes: _v, ...rest
  } = options;
  void _a; void _s; void _t; void _c; void _as; void _sr; void _f; void _th; void _md; void _v;
  return cel({ ...rest, duration: durationSec, cues: celCues, playMode: "once" });
}

export interface AutoBlinkOptions extends Record<string, unknown> {
  readonly open: ChildInput | Record<string, unknown>;
  readonly half?: ChildInput | Record<string, unknown>;
  readonly closed: ChildInput | Record<string, unknown>;
  readonly interval?: number;
  readonly duration?: number;
  readonly totalDuration?: number;
  readonly fps?: number;
  readonly seed?: number;
}

/** Deterministic blink timing driver compiled directly into a lightweight `cel()` sequence. */
export function autoBlink(options: AutoBlinkOptions): ChainableNode {
  const fps = Math.max(1, options.fps ?? 30);
  const totalSec = Math.max(0.5, options.totalDuration ?? 10);
  const interval = Math.max(0.4, options.interval ?? 3.2);
  const blinkFrames = Math.max(2, Math.round((options.duration ?? 0.14) * fps));
  const seed = options.seed ?? 17;
  const openItem = unwrapNode(options.open as ChildInput) as unknown as Record<string, unknown>;
  const halfItem = options.half ? (unwrapNode(options.half as ChildInput) as unknown as Record<string, unknown>) : null;
  const closedItem = unwrapNode(options.closed as ChildInput) as unknown as Record<string, unknown>;

  const cues: Array<{ readonly atFrame: number; readonly item: Record<string, unknown> }> = [{ atFrame: 0, item: openItem }];
  const randUnit = (i: number): number => noise1d(seed, i) * 0.5 + 0.5;
  let t = interval * (0.6 + 0.4 * randUnit(1));
  let idx = 2;
  while (t < totalSec) {
    const startF = Math.max(1, Math.round(t * fps));
    const midF = startF + Math.max(1, Math.floor(blinkFrames / 3));
    const endF = startF + blinkFrames;
    if (halfItem) cues.push({ atFrame: startF, item: halfItem }, { atFrame: midF, item: closedItem });
    else cues.push({ atFrame: startF, item: closedItem });
    cues.push({ atFrame: endF, item: openItem });
    t += interval * (0.75 + 0.5 * randUnit(idx++));
  }

  const { open: _o, half: _h, closed: _cl, interval: _i, duration: _d, totalDuration: _td, fps: _f, seed: _sd, ...rest } = options;
  void _o; void _h; void _cl; void _i; void _d; void _td; void _f; void _sd;
  return cel({ ...rest, duration: totalSec, cues, playMode: "loop" });
}

/** Tapered variable-width vector ink stroke node built cleanly over analytical ribbon polygons. */
export function inkStroke(
  spine: readonly Point[],
  options: VariableWidthPathOptions & { readonly fill?: string } & Record<string, unknown> = {},
): ChainableNode {
  const { width, widths, taperStart, taperEnd, closed, fill = "#111827", ...rest } = options;
  const ribbon = variableWidthPath(spine, { width, widths, taperStart, taperEnd, closed });
  return shape("path", { ...rest, d: ribbon.d, fill });
}

/** Wraps a visual child with directional anime cel shadow and rim-light passes. */
export function celShade(
  child: ChildInput,
  config: CelShadeConfig & Record<string, unknown> = {},
): ChainableNode {
  const { lightAngle, shadowColor, rimColor, shadowOffset, rimOffset, ...rest } = config;
  const vec = resolveCelShadeVectors({ lightAngle, shadowColor, rimColor, shadowOffset, rimOffset });
  const raw = unwrapNode(child) as Record<string, unknown>;
  const px = typeof (raw.position as { x?: number } | undefined)?.x === "number" ? Number((raw.position as { x: number }).x) : 0;
  const py = typeof (raw.position as { y?: number } | undefined)?.y === "number" ? Number((raw.position as { y: number }).y) : 0;
  const shadowChild = { ...raw, position: { x: px + vec.shadowDx, y: py + vec.shadowDy }, opacity: 0.35 };
  const rimChild = { ...raw, position: { x: px + vec.rimDx, y: py + vec.rimDy }, opacity: 0.45, blendMode: "screen" };
  return group([shadowChild as never, child, rimChild as never], rest);
}

/** Samples a deterministic math motion function into a `keyframes` map entry ready for AIR nodes. */
export function drive(
  property: string,
  fn: (time: number, progress: number) => number | string | boolean,
  options: { readonly from?: number; readonly to: number; readonly fps?: number; readonly samplesPerSec?: number },
): Record<string, ReadonlyArray<{ readonly at: number; readonly value: unknown }>> {
  const samples = sampleMotionDriver(fn, options);
  return { [property]: samples.map(([at, value]) => ({ at, value })) };
}

export interface SmearFrameOptions extends Record<string, unknown> {
  readonly stretchX?: number;
  readonly stretchY?: number;
  readonly angle?: number;
  readonly blur?: number;
}

/** Creates an anime smear-frame stylized child stretched along motion with optional directional blur. */
export function smearFrame(
  child: ChildInput,
  options: SmearFrameOptions = {},
): ChainableNode {
  const { stretchX = 1.65, stretchY = 0.72, angle, blur = 4, ...rest } = options;
  const raw = unwrapNode(child) as Record<string, unknown>;
  const existingEffects = Array.isArray(raw.effects) ? raw.effects : [];
  const blurEffect = blur > 0 ? [{ name: "blur", params: { radius: blur } }] : [];
  const nextTransform = {
    ...(typeof raw.transform === "object" && raw.transform ? raw.transform : {}),
    scaleX: stretchX,
    scaleY: stretchY,
    ...(angle !== undefined ? { rotation: angle } : {}),
  };
  return group([{ ...raw, ...rest, transform: nextTransform, effects: [...existingEffects, ...blurEffect] } as never], rest);
}

export interface ImpactFrameOptions extends Record<string, unknown> {
  readonly duration?: number;
  readonly width?: number;
  readonly height?: number;
  readonly color?: string;
  readonly flashColor?: string;
}

/** Creates a high-contrast 2-frame anime impact flash cel clip (`impactColor` -> `flashColor`). */
export function impactFrame(options: ImpactFrameOptions = {}): ChainableNode {
  const {
    duration = 2 / 24,
    width = 1920,
    height = 1080,
    color = "#000000",
    flashColor = "#ffffff",
    ...rest
  } = options;
  return cel({
    ...rest,
    duration,
    playMode: "once",
    frames: [
      shape("rectangle", { width, height, fill: flashColor }),
      shape("rectangle", { width, height, fill: color }),
    ],
  });
}
