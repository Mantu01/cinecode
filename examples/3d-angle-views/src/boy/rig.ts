import type { Vec3 } from "../engine/math.ts";
import { TAU, add, clamp, dot, length, lerp, mul, normalize, smoothstep, sub } from "../engine/math.ts";
import { BOY_SPEED, BOY_START_X, BOY_Z, WALK_CYCLE, boyXAt, walkDistanceAt } from "../engine/motion.ts";

export const STANCE_FRACTION = 0.6;
export const THIGH_LENGTH = 0.47;
export const SHIN_LENGTH = 0.465;
export const ANKLE_HEIGHT = 0.08;
export const FOOT_AMP = (BOY_SPEED * WALK_CYCLE * STANCE_FRACTION) / 2;
const TOE_UP = 0.22;
const PUSH_OFF = -0.55;
const FOOT_LENGTH = 0.205;
const HEEL_LENGTH = 0.062;
const STEP_WIDTH = 0.086;

export interface FootState {
  readonly relX: number;
  readonly lift: number;
  readonly pitch: number;
}

export interface BoyPose {
  readonly time: number;
  readonly x: number;
  readonly z: number;
  readonly phase: number;
  readonly pelvis: Vec3;
  readonly chest: Vec3;
  readonly neck: Vec3;
  readonly head: Vec3;
  readonly headRadius: number;
  readonly rightAxis: Vec3;
  readonly forwardAxis: Vec3;
  readonly torsoYaw: number;
  readonly headYaw: number;
  readonly shoulderL: Vec3;
  readonly shoulderR: Vec3;
  readonly elbowL: Vec3;
  readonly elbowR: Vec3;
  readonly wristL: Vec3;
  readonly wristR: Vec3;
  readonly handL: Vec3;
  readonly handR: Vec3;
  readonly hipL: Vec3;
  readonly hipR: Vec3;
  readonly kneeL: Vec3;
  readonly kneeR: Vec3;
  readonly ankleL: Vec3;
  readonly ankleR: Vec3;
  readonly heelL: Vec3;
  readonly toeL: Vec3;
  readonly heelR: Vec3;
  readonly toeR: Vec3;
  readonly footPitchL: number;
  readonly footPitchR: number;
  readonly blink: number;
}

function swingHermite(s: number): number {
  const s2 = s * s;
  const s3 = s2 * s;
  return -6.6666667 * s3 + 10 * s2 - 1.3333333 * s - 1;
}

function footState(phase: number): FootState {
  const p = ((phase % TAU) + TAU) % TAU;
  const stanceEnd = TAU * STANCE_FRACTION;
  if (p < stanceEnd) {
    const psi = p / stanceEnd;
    const relX = FOOT_AMP * (1 - 2 * psi);
    const toeUp = TOE_UP * (1 - smoothstep(psi / 0.13));
    const push = PUSH_OFF * smoothstep((psi - 0.62) / 0.38);
    const pitch = toeUp + push;
    const lift = pitch < 0 ? -Math.sin(pitch) * FOOT_LENGTH : 0;
    return { relX, lift, pitch };
  }
  const s = (p - stanceEnd) / (TAU - stanceEnd);
  const relX = FOOT_AMP * swingHermite(s);
  const pitch = lerp(PUSH_OFF, TOE_UP, smoothstep((s - 0.04) / 0.82));
  const toeOffLift = pitch < 0 ? -Math.sin(pitch) * FOOT_LENGTH * (1 - smoothstep(s / 0.3)) : 0;
  const clearance = 0.095 * Math.pow(Math.sin(Math.PI * s), 1.15);
  const lift = toeOffLift + clearance;
  return { relX, lift, pitch };
}

function solveLeg(hip: Vec3, targetAnkle: Vec3, sideSign: number): { knee: Vec3; ankle: Vec3 } {
  const raw = sub(targetAnkle, hip);
  const rawLen = length(raw) || 0.0001;
  const maxLen = THIGH_LENGTH + SHIN_LENGTH - 0.004;
  const d = clamp(rawLen, 0.12, maxLen);
  const dir = normalize(raw);
  const ankle = rawLen > maxLen ? add(hip, mul(dir, maxLen)) : targetAnkle;
  const a = (THIGH_LENGTH * THIGH_LENGTH - SHIN_LENGTH * SHIN_LENGTH + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, THIGH_LENGTH * THIGH_LENGTH - a * a));
  const bend = normalize([1, 0.02, sideSign * 0.15]);
  const perp = normalize(sub(bend, mul(dir, dot(bend, dir))));
  const knee = add(hip, add(mul(dir, a), mul(perp, h)));
  return { knee, ankle };
}

function blinkAt(time: number): number {
  const times = [2.35, 5.1, 7.85];
  let closed = 0;
  for (const t of times) {
    const d = Math.abs(time - t);
    if (d < 0.085) closed = Math.max(closed, 1 - d / 0.085);
  }
  return closed;
}

export function computeBoyPose(time: number): BoyPose {
  const x = boyXAt(time);
  const z = BOY_Z;
  const phase = (walkDistanceAt(time) / (BOY_SPEED * WALK_CYCLE)) * TAU;
  const midStance = 0.3 * TAU;
  const pelvisY = 0.952 + 0.037 * Math.cos(2 * (phase - midStance));
  const swayZ = -0.024 * Math.cos(phase - midStance);
  const pelvis: Vec3 = [x + 0.005 * Math.sin(2 * phase), pelvisY, z + swayZ];
  const torsoYaw = 0.12 * Math.cos(phase) + 0.015 * Math.sin(2 * phase);
  const rightAxis: Vec3 = [Math.sin(torsoYaw), 0, Math.cos(torsoYaw)];
  const forwardAxis: Vec3 = [Math.cos(torsoYaw), 0, -Math.sin(torsoYaw)];
  const chest: Vec3 = [
    pelvis[0] + 0.026 + 0.007 * Math.sin(2 * phase + 0.4),
    pelvis[1] + 0.455,
    pelvis[2] + 0.006 * Math.sin(phase),
  ];
  const shoulderCenter: Vec3 = [chest[0] + 0.008, chest[1] + 0.036, chest[2]];
  const shoulderL: Vec3 = add(shoulderCenter, add(mul(rightAxis, -0.19), [0, 0.004, 0]));
  const shoulderR: Vec3 = add(shoulderCenter, add(mul(rightAxis, 0.19), [0, 0.004, 0]));
  const neck: Vec3 = [chest[0] + 0.03, chest[1] + 0.096, chest[2]];
  const headYaw = 0.04 * Math.sin(phase) + 0.025 * Math.sin(time * 0.7);
  const head: Vec3 = [neck[0] + 0.016, neck[1] + 0.142, neck[2] + 0.004 * Math.sin(2 * phase + 0.5)];
  const headRadius = 0.116;

  const arm = (shoulder: Vec3, side: number): { elbow: Vec3; wrist: Vec3; hand: Vec3 } => {
    const fwd = (side > 0 ? 1 : -1) * Math.cos(phase);
    const a = 0.37 * fwd + 0.045;
    const elbow: Vec3 = [
      shoulder[0] + Math.sin(a) * 0.3,
      shoulder[1] - Math.cos(a) * 0.3,
      shoulder[2] + side * 0.02 + 0.006 * Math.sin(phase * 2 + side),
    ];
    const a2 = a + 0.3 + 0.22 * Math.max(0, fwd) + 0.05 * Math.max(0, -fwd);
    const wrist: Vec3 = [
      elbow[0] + Math.sin(a2) * 0.265,
      elbow[1] - Math.cos(a2) * 0.265,
      elbow[2] + side * 0.014,
    ];
    const dir = normalize(sub(wrist, elbow));
    const hand: Vec3 = add(wrist, mul(dir, 0.055));
    return { elbow, wrist, hand };
  };
  const armL = arm(shoulderL, -1);
  const armR = arm(shoulderR, 1);

  const hipRot = 0.022 * Math.cos(phase);
  const hipL: Vec3 = [pelvis[0] + hipRot, pelvis[1] + 0.015, pelvis[2] - 0.092];
  const hipR: Vec3 = [pelvis[0] - hipRot, pelvis[1] + 0.015, pelvis[2] + 0.092];
  const fsL = footState(phase);
  const fsR = footState(phase + Math.PI);
  const ankleTargetL: Vec3 = [x + fsL.relX, ANKLE_HEIGHT + fsL.lift, z - STEP_WIDTH];
  const ankleTargetR: Vec3 = [x + fsR.relX, ANKLE_HEIGHT + fsR.lift, z + STEP_WIDTH];
  const legL = solveLeg(hipL, ankleTargetL, -1);
  const legR = solveLeg(hipR, ankleTargetR, 1);
  const footPoints = (ankle: Vec3, pitch: number): { heel: Vec3; toe: Vec3 } => {
    const c = Math.cos(pitch);
    const s = Math.sin(pitch);
    return {
      heel: [ankle[0] - c * HEEL_LENGTH, ankle[1] - s * HEEL_LENGTH, ankle[2]],
      toe: [ankle[0] + c * FOOT_LENGTH, ankle[1] + s * FOOT_LENGTH, ankle[2]],
    };
  };
  const footL = footPoints(legL.ankle, fsL.pitch);
  const footR = footPoints(legR.ankle, fsR.pitch);

  return {
    time,
    x,
    z,
    phase,
    pelvis,
    chest,
    neck,
    head,
    headRadius,
    rightAxis,
    forwardAxis,
    torsoYaw,
    headYaw,
    shoulderL,
    shoulderR,
    elbowL: armL.elbow,
    elbowR: armR.elbow,
    wristL: armL.wrist,
    wristR: armR.wrist,
    handL: armL.hand,
    handR: armR.hand,
    hipL,
    hipR,
    kneeL: legL.knee,
    kneeR: legR.knee,
    ankleL: legL.ankle,
    ankleR: legR.ankle,
    heelL: footL.heel,
    toeL: footL.toe,
    heelR: footR.heel,
    toeR: footR.toe,
    footPitchL: fsL.pitch,
    footPitchR: fsR.pitch,
    blink: blinkAt(time),
  };
}

export function torsoRingPoints(pose: BoyPose, yOff: number, rLat: number, rDepth: number, samples = 12): Vec3[] {
  const t = clamp(yOff / 0.455, 0, 1);
  const center: Vec3 = [
    lerp(pose.pelvis[0], pose.chest[0], t),
    pose.pelvis[1] + yOff,
    lerp(pose.pelvis[2], pose.chest[2], t),
  ];
  const pts: Vec3[] = [];
  for (let i = 0; i < samples; i += 1) {
    const a = (i / samples) * TAU;
    const c = Math.cos(a) * rLat;
    const s = Math.sin(a) * rDepth;
    pts.push([
      center[0] + pose.rightAxis[0] * c + pose.forwardAxis[0] * s,
      center[1],
      center[2] + pose.rightAxis[2] * c + pose.forwardAxis[2] * s,
    ]);
  }
  return pts;
}

export function boyStartX(): number {
  return BOY_START_X;
}
