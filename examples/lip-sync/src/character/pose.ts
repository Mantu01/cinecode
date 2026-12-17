import type { VisemeCode } from "cinecode";
import { SPEECH_CUES, type SpeechCue } from "../audio/script-cues.ts";
import type { EvaluatedLipSync } from "../audio/lipsync-engine.ts";
import { evaluateMotionProp } from "../motions/defs.ts";
import { blinkCurve, clamp, clamp01, easeOutCubic, lerp, smoothNoise } from "./math.ts";

export type HandShape = "rest" | "open" | "pointUp" | "pointBoard" | "count1" | "count2" | "count3" | "chop";

export interface ArmPose {
  readonly shoulderLift: number;
  readonly upperAngle: number;
  readonly elbowAngle: number;
  readonly wristAngle: number;
  readonly handShape: HandShape;
  readonly energyLift: number;
}

export interface CharacterPose {
  readonly bodyX: number;
  readonly bodyY: number;
  readonly bodyLean: number;
  readonly enterOpacity: number;
  readonly breath: number;
  readonly squashX: number;
  readonly squashY: number;
  readonly shoulderTilt: number;
  readonly headTurn: number;
  readonly headTilt: number;
  readonly headNod: number;
  readonly lookX: number;
  readonly lookY: number;
  readonly blink: number;
  readonly browLiftL: number;
  readonly browLiftR: number;
  readonly browFurrow: number;
  readonly smile: number;
  readonly jawDrop: number;
  readonly viseme: VisemeCode;
  readonly nextViseme: VisemeCode;
  readonly visemeBlend: number;
  readonly openAmount: number;
  readonly speechEnergy: number;
  readonly leftArm: ArmPose;
  readonly rightArm: ArmPose;
}

interface GestureTarget {
  readonly lx: number;
  readonly le: number;
  readonly lw: number;
  readonly ls: HandShape;
  readonly rx: number;
  readonly re: number;
  readonly rw: number;
  readonly rs: HandShape;
  readonly tilt: number;
  readonly turn: number;
  readonly lookY: number;
  readonly browLift: number;
  readonly furrow: number;
  readonly smile: number;
}

function targetForGesture(gesture: SpeechCue["gesture"], attitude: SpeechCue["attitude"]): GestureTarget {
  const smileBase = attitude === "solve" ? 0.56 : attitude === "conclude" ? 0.44 : attitude === "warn" ? 0.08 : 0.26;
  const furrowBase = attitude === "warn" ? 0.34 : attitude === "curious" ? 0.14 : 0;
  const browBase = attitude === "curious" ? 0.36 : attitude === "solve" ? 0.22 : 0.08;

  switch (gesture) {
    case "pointBoard":
      return { lx: 0.26, le: -1.62, lw: -0.1, ls: "open", rx: -0.45, re: -2.4, rw: 0.12, rs: "pointBoard", tilt: -0.05, turn: 0.13, lookY: -0.25, browLift: browBase + 0.12, furrow: furrowBase, smile: smileBase };
    case "pointUp":
      return { lx: 0.2, le: -1.05, lw: -0.06, ls: "rest", rx: -0.44, re: -2.38, rw: 0.05, rs: "pointUp", tilt: 0.04, turn: -0.08, lookY: -0.04, browLift: browBase + 0.24, furrow: furrowBase + 0.1, smile: smileBase };
    case "openTwo":
      return { lx: 0.38, le: -2.36, lw: 0.12, ls: "open", rx: -0.38, re: 2.36, rw: -0.12, rs: "open", tilt: 0.02, turn: 0.02, lookY: 0, browLift: browBase + 0.16, furrow: furrowBase, smile: smileBase + 0.08 };
    case "count1":
      return { lx: 0.2, le: -1.05, lw: -0.05, ls: "rest", rx: -0.42, re: -2.42, rw: 0.06, rs: "count1", tilt: -0.03, turn: 0.06, lookY: -0.06, browLift: browBase + 0.15, furrow: 0.05, smile: smileBase };
    case "count2":
      return { lx: 0.32, le: -1.85, lw: 0.1, ls: "open", rx: -0.42, re: -2.42, rw: 0.06, rs: "count2", tilt: 0.03, turn: -0.05, lookY: -0.04, browLift: browBase + 0.18, furrow: 0.05, smile: smileBase + 0.05 };
    case "count3":
      return { lx: 0.34, le: -1.92, lw: 0.1, ls: "open", rx: -0.44, re: -2.4, rw: 0.06, rs: "count3", tilt: -0.04, turn: 0.07, lookY: -0.08, browLift: browBase + 0.22, furrow: 0.08, smile: smileBase + 0.1 };
    case "approve":
      return { lx: 0.36, le: -2.24, lw: 0.14, ls: "open", rx: -0.44, re: -2.2, rw: 0.14, rs: "open", tilt: 0.04, turn: -0.06, lookY: -0.04, browLift: browBase + 0.25, furrow: 0, smile: 0.62 };
    case "chop":
      return { lx: 0.24, le: -1.52, lw: -0.08, ls: "rest", rx: -0.34, re: 1.82, rw: 0.08, rs: "chop", tilt: -0.03, turn: 0.04, lookY: 0, browLift: browBase + 0.1, furrow: furrowBase + 0.16, smile: smileBase };
    default:
      return { lx: 0.18, le: -0.92, lw: -0.04, ls: "rest", rx: -0.18, re: 0.92, rw: 0.04, rs: "rest", tilt: 0, turn: 0, lookY: 0, browLift: 0.04, furrow: 0, smile: 0.28 };
  }
}

function cueNeighborTargets(time: number): {
  readonly prev: GestureTarget;
  readonly curr: GestureTarget;
  readonly blend: number;
  readonly cueProgress: number;
} {
  let idx = -1;
  for (let i = 0; i < SPEECH_CUES.length; i += 1) {
    const cue = SPEECH_CUES[i]!;
    if (time >= cue.start && time < cue.end) {
      idx = i;
      break;
    }
    if (time >= cue.end) idx = i;
  }

  if (idx < 0 || time < SPEECH_CUES[0]!.start) {
    const idle = targetForGesture("idle", "explain");
    return { prev: idle, curr: idle, blend: 1, cueProgress: 0 };
  }

  const cue = SPEECH_CUES[idx]!;
  if (time > cue.end + 0.25) {
    const idle = targetForGesture("idle", "conclude");
    const curr = targetForGesture(cue.gesture, cue.attitude);
    const tail = clamp01((time - cue.end - 0.25) / 0.5);
    return { prev: curr, curr: idle, blend: tail, cueProgress: 1 };
  }

  const prevCue = idx > 0 ? SPEECH_CUES[idx - 1] : undefined;
  const prevTarget = prevCue ? targetForGesture(prevCue.gesture, prevCue.attitude) : targetForGesture("idle", "explain");
  const currTarget = targetForGesture(cue.gesture, cue.attitude);
  const transitionDuration = 0.28;
  const elapsed = Math.max(0, time - cue.start);
  const blend = easeOutCubic(clamp01(elapsed / transitionDuration));
  const cueProgress = clamp01(elapsed / Math.max(0.08, cue.end - cue.start));
  return { prev: prevTarget, curr: currTarget, blend, cueProgress };
}

export function computeCharacterPose(time: number, lipSync: EvaluatedLipSync, seed: number): CharacterPose {
  const enterT = clamp01(time / 0.9);
  const enterOffsetY = evaluateMotionProp("host-enter", "y", enterT, 0);
  const enterOpacity = evaluateMotionProp("host-enter", "opacity", enterT, 1);

  const floatPhase = (time % 4.2) / 4.2;
  const floatY = evaluateMotionProp("host-idle-float", "y", floatPhase, 0);
  const floatRot = evaluateMotionProp("host-idle-float", "rotation", floatPhase, 0);

  const { prev, curr, blend, cueProgress } = cueNeighborTargets(time);
  const gestureT = clamp01(cueProgress * 1.4);
  const accentScaleX = evaluateMotionProp("host-gesture-accent", "scaleX", gestureT, 1);
  const accentScaleY = evaluateMotionProp("host-gesture-accent", "scaleY", gestureT, 1);

  const speech = lipSync.smoothedRms;
  const energyImpulse = clamp01((lipSync.rms - 0.22) * 1.4);
  const breath = Math.sin(time * 1.55) * 0.5 + 0.5;
  const microSwayX = smoothNoise(seed + 11, time, 0.42) * 5.5;
  const microSwayY = smoothNoise(seed + 23, time, 0.55) * 3.0;

  const headTurn = lerp(prev.turn, curr.turn, blend) + smoothNoise(seed + 41, time, 0.65) * 0.045;
  const headTilt = lerp(prev.tilt, curr.tilt, blend) + smoothNoise(seed + 53, time, 0.72) * 0.032 + floatRot * 0.6;
  const headNod = -speech * 0.038 * Math.sin(time * 10.5) + energyImpulse * 0.028 + breath * 0.014;
  const lookX = clamp(-headTurn * 0.78 + smoothNoise(seed + 79, time, 0.48) * 0.14, -0.4, 0.4);
  const lookY = clamp(lerp(prev.lookY, curr.lookY, blend), -0.38, 0.25);

  const blink = blinkCurve(time, seed + 101);
  const browSpeechLift = speech * 0.25;
  const browLiftL = clamp01(lerp(prev.browLift, curr.browLift, blend) + browSpeechLift + smoothNoise(seed + 61, time, 0.9) * 0.05);
  const browLiftR = clamp01(browLiftL + smoothNoise(seed + 67, time, 0.85) * 0.04);
  const browFurrow = clamp01(lerp(prev.furrow, curr.furrow, blend));
  const smile = clamp01(lerp(prev.smile, curr.smile, blend) - lipSync.openAmount * 0.15);
  const jawDrop = clamp(lipSync.openAmount * 14.5 + speech * 2.5, 0, 17);

  const leftPulse = Math.sin(time * 4.2) * (0.03 + speech * 0.08);
  const rightPulse = Math.sin(time * 4.7 + 0.7) * (0.04 + speech * 0.11);
  const chopThrust = curr.rs === "chop" ? Math.sin(Math.min(1, cueProgress * 2.2) * Math.PI) * 0.25 : 0;

  return {
    bodyX: microSwayX,
    bodyY: enterOffsetY + floatY + microSwayY + energyImpulse * 2.4,
    bodyLean: floatRot + headTurn * 0.07 + microSwayX * 0.0012,
    enterOpacity,
    breath,
    squashX: lerp(1, accentScaleX, 0.3 + speech * 0.35),
    squashY: lerp(1, accentScaleY, 0.3 + speech * 0.35),
    shoulderTilt: headTilt * 0.32 + smoothNoise(seed + 97, time, 0.5) * 0.014,
    headTurn: clamp(headTurn, -0.25, 0.25),
    headTilt: clamp(headTilt, -0.14, 0.14),
    headNod,
    lookX,
    lookY,
    blink,
    browLiftL,
    browLiftR,
    browFurrow,
    smile,
    jawDrop,
    viseme: lipSync.viseme,
    nextViseme: lipSync.next.viseme,
    visemeBlend: lipSync.blend,
    openAmount: lipSync.openAmount,
    speechEnergy: speech,
    leftArm: {
      shoulderLift: breath * 2.8 + (curr.ls === "open" ? 4 : 0) + speech * 2.8,
      upperAngle: lerp(prev.lx, curr.lx, blend) + leftPulse,
      elbowAngle: lerp(prev.le, curr.le, blend) - leftPulse * 0.85,
      wristAngle: lerp(prev.lw, curr.lw, blend) + smoothNoise(seed + 131, time, 1.3) * 0.07,
      handShape: blend >= 0.45 ? curr.ls : prev.ls,
      energyLift: speech,
    },
    rightArm: {
      shoulderLift: breath * 2.8 + (curr.rs !== "rest" ? 5 : 0) + speech * 3.5,
      upperAngle: lerp(prev.rx, curr.rx, blend) - rightPulse + chopThrust * 0.35,
      elbowAngle: lerp(prev.re, curr.re, blend) + rightPulse * 0.8 + chopThrust * 0.7,
      wristAngle: lerp(prev.rw, curr.rw, blend) + smoothNoise(seed + 149, time, 1.5) * 0.08,
      handShape: blend >= 0.45 ? curr.rs : prev.rs,
      energyLift: speech,
    },
  };
}
