import {
  solveSideGait,
  type LimbAngles,
  type SideDogPose,
  type SideGaitMode,
} from "./dogs-side-gait.ts";
import { type CanvasCtx, TAU, blinkFactor, clamp } from "./math.ts";

export type { SideDogPose, SideGaitMode };

const OUTLINE = "#3b2012";
const FUR_MAIN = "#e38934";
const FUR_SHADE = "#c66d21";
const FUR_LIGHT = "#f2a659";
const PAW_CREAM = "#eab06c";
const MUZZLE_CREAM = "#fbedd9";
const WHITE = "#ffffff";
const RUFF_SHADE = "#dbe3ed";
const NOSE_DARK = "#261814";
const IRIS_BROWN = "#6a371b";
const TONGUE_PINK = "#ee8d83";

function drawLeg(
  ctx: CanvasCtx,
  hipX: number,
  hipY: number,
  angles: LimbAngles,
  isFront: boolean,
  isFar: boolean,
): void {
  const uLen = isFront ? 22 : 24;
  const lLen = isFront ? 20 : 21;
  const coat = isFar ? FUR_SHADE : FUR_MAIN;
  const pawFill = isFar ? "#d4843d" : PAW_CREAM;

  ctx.save();
  ctx.translate(hipX, hipY);
  ctx.rotate(angles.hip);

  const kSin = Math.sin(angles.knee);
  const kCos = Math.cos(angles.knee);
  const ax = 0 - kSin * lLen;
  const ay = uLen + kCos * lLen;

  ctx.beginPath();
  ctx.moveTo(-12, -3);
  ctx.bezierCurveTo(-15, uLen * 0.45, ax - 10, uLen + 4, ax - 7, ay);
  ctx.lineTo(ax + 7, ay);
  ctx.bezierCurveTo(ax + 10, uLen + 2, 15, uLen * 0.45, 12, -3);
  ctx.closePath();
  ctx.fillStyle = coat;
  ctx.fill();
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  ctx.translate(ax, ay);
  ctx.rotate(angles.knee + angles.paw);
  ctx.beginPath();
  ctx.ellipse(5, 3, 13, 8, 0, 0, TAU);
  ctx.fillStyle = pawFill;
  ctx.fill();
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(10, 4);
  ctx.lineTo(11, 10);
  ctx.moveTo(3, 5);
  ctx.lineTo(4, 11);
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.restore();
}

function drawSideTail(ctx: CanvasCtx, wag: number): void {
  ctx.save();
  ctx.translate(-53, 14);
  ctx.rotate(wag);
  ctx.beginPath();
  ctx.moveTo(4, 10);
  ctx.bezierCurveTo(-14, 14, -36, -6, -42, -32);
  ctx.bezierCurveTo(-30, -26, -24, -18, -22, -16);
  ctx.bezierCurveTo(-24, -22, -22, -30, -26, -34);
  ctx.bezierCurveTo(-12, -20, -2, -4, 8, -2);
  ctx.closePath();
  ctx.fillStyle = FUR_MAIN;
  ctx.fill();
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.restore();
}

function drawSideRuff(ctx: CanvasCtx, breath: number): void {
  ctx.save();
  ctx.scale(1 + breath * 0.02, 1 - breath * 0.015);
  const traceRuff = () => {
    ctx.beginPath();
    ctx.moveTo(-4, -2);
    ctx.bezierCurveTo(-10, 14, -4, 28, 8, 32);
    ctx.bezierCurveTo(8, 46, 20, 56, 30, 50);
    ctx.bezierCurveTo(34, 62, 46, 62, 48, 48);
    ctx.bezierCurveTo(58, 52, 64, 38, 56, 26);
    ctx.bezierCurveTo(68, 18, 64, 4, 48, -2);
    ctx.closePath();
  };
  traceRuff();
  ctx.fillStyle = WHITE;
  ctx.fill();

  ctx.save();
  traceRuff();
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(10, 26);
  ctx.bezierCurveTo(28, 40, 48, 36, 66, 16);
  ctx.lineTo(68, 68);
  ctx.lineTo(-4, 68);
  ctx.closePath();
  ctx.fillStyle = RUFF_SHADE;
  ctx.fill();
  ctx.restore();

  traceRuff();
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.restore();
}

function drawSideEar(ctx: CanvasCtx, isFar: boolean): void {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  if (isFar) {
    ctx.bezierCurveTo(18, -4, 34, 18, 34, 48);
    ctx.bezierCurveTo(32, 62, 18, 66, 8, 56);
    ctx.bezierCurveTo(0, 40, -4, 18, 0, 0);
  } else {
    ctx.bezierCurveTo(-18, 2, -34, 24, -36, 56);
    ctx.bezierCurveTo(-34, 68, -22, 72, -12, 66);
    ctx.bezierCurveTo(-4, 70, 4, 60, 4, 44);
    ctx.bezierCurveTo(6, 24, 6, 8, 0, 0);
  }
  ctx.closePath();
  ctx.fillStyle = isFar ? FUR_SHADE : FUR_MAIN;
  ctx.fill();
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
}

function drawSideHead(ctx: CanvasCtx, pose: SideDogPose, earLag: number): void {
  const t = pose.time;
  ctx.save();
  ctx.translate(28, -6);
  ctx.rotate(Math.sin(t * 4.2) * 0.03);
  ctx.translate(-8, -32);

  ctx.save();
  ctx.translate(34, -22);
  ctx.rotate(-0.18 + earLag * 0.65);
  drawSideEar(ctx, true);
  ctx.restore();

  const traceHead = () => {
    ctx.beginPath();
    ctx.moveTo(8, -46);
    ctx.bezierCurveTo(44, -46, 60, -18, 58, 8);
    ctx.bezierCurveTo(56, 30, 34, 42, 6, 40);
    ctx.bezierCurveTo(-24, 38, -36, 16, -34, -10);
    ctx.bezierCurveTo(-32, -34, -14, -46, 8, -46);
    ctx.closePath();
  };

  traceHead();
  ctx.fillStyle = FUR_MAIN;
  ctx.fill();

  ctx.save();
  traceHead();
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(15, -50);
  ctx.bezierCurveTo(23, -26, 29, -6, 38, 6);
  ctx.lineTo(18, 8);
  ctx.bezierCurveTo(14, -14, 12, -32, 4, -50);
  ctx.closePath();
  ctx.fillStyle = WHITE;
  ctx.fill();
  ctx.restore();

  traceHead();
  ctx.lineWidth = 3.4;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(6, -45);
  ctx.bezierCurveTo(2, -55, 6, -59, 10, -51);
  ctx.bezierCurveTo(12, -61, 18, -59, 16, -48);
  ctx.bezierCurveTo(22, -55, 26, -51, 20, -44);
  ctx.closePath();
  ctx.fillStyle = WHITE;
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = "#8a756c";
  ctx.stroke();

  const lookX = clamp(pose.lookX ?? 0.35, -1, 1) * 2.2;
  const lookY = clamp(pose.lookY ?? 0, -1, 1) * 1.8;
  const blink = blinkFactor(t, 1.1, 3.4);

  for (const e of [{ x: 10, y: -8, rx: 11, ry: 12 }, { x: 44, y: -13, rx: 9.5, ry: 10.8 }] as const) {
    if (blink > 0.65) {
      ctx.beginPath();
      ctx.arc(e.x, e.y + 1, e.rx * 0.8, Math.PI * 1.15, Math.PI * 1.85);
      ctx.lineWidth = 3;
      ctx.strokeStyle = OUTLINE;
      ctx.stroke();
    } else {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.scale(1, 1 - blink * 0.85);
      ctx.beginPath();
      ctx.ellipse(0, 0, e.rx, e.ry, 0, 0, TAU);
      ctx.fillStyle = WHITE;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = OUTLINE;
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(lookX * 0.6, lookY * 0.6, e.rx * 0.78, e.ry * 0.8, 0, 0, TAU);
      ctx.fillStyle = IRIS_BROWN;
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(lookX * 0.85, lookY * 0.85, e.rx * 0.56, e.ry * 0.6, 0, 0, TAU);
      ctx.fillStyle = "#140c0a";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(lookX * 0.7 - 3.2, lookY * 0.7 - 3.6, e.rx * 0.28, 0, TAU);
      ctx.fillStyle = WHITE;
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.beginPath();
  ctx.ellipse(34, 12, 23, 14.5, -0.05, 0, TAU);
  ctx.fillStyle = MUZZLE_CREAM;
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = "#b0764a";
  ctx.stroke();

  ctx.fillStyle = FUR_SHADE;
  for (const [dx, dy] of [[22, 12], [26, 15], [46, 10], [49, 14]] as const) {
    ctx.beginPath();
    ctx.arc(dx, dy, 1.3, 0, TAU);
    ctx.fill();
  }

  const tongueMove = Math.sin(t * 7.8) * 1.1;
  ctx.beginPath();
  ctx.moveTo(30, 17);
  ctx.bezierCurveTo(30, 29 + tongueMove, 38, 32 + tongueMove, 44, 28 + tongueMove);
  ctx.bezierCurveTo(46, 22, 44, 17, 38, 16);
  ctx.closePath();
  ctx.fillStyle = TONGUE_PINK;
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(20, 14);
  ctx.quadraticCurveTo(28, 21, 36, 15);
  ctx.quadraticCurveTo(44, 20, 51, 12);
  ctx.lineWidth = 2.8;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(37, 3, 10.5, 6.5, -0.06, 0, TAU);
  ctx.fillStyle = NOSE_DARK;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(35, 1, 3.8, 1.5, -0.2, 0, TAU);
  ctx.fillStyle = "#8a756c";
  ctx.fill();

  ctx.save();
  ctx.translate(-14, -22);
  ctx.rotate(0.14 + earLag);
  drawSideEar(ctx, false);
  ctx.restore();

  ctx.restore();
}

export function drawSideDog(ctx: CanvasCtx, pose: SideDogPose): void {
  const t = pose.time;
  const sc = pose.scale ?? 1;
  const dir = pose.dir ?? 1;
  const gait = solveSideGait(pose.gaitMode, pose.gaitPhase, t);
  const tailWag = Math.sin(t * (pose.tailSpeed ?? 10.5)) * 0.28;
  const earLag = (pose.earVelocity ?? 0) * 0.16 + Math.sin(pose.gaitPhase * TAU - 0.6) * (pose.gaitMode === "idle" ? 0.03 : 0.14);

  ctx.save();
  ctx.translate(pose.x, pose.y + gait.bodyY);
  ctx.rotate((pose.tilt ?? 0) + dir * gait.pitch);
  ctx.scale(dir * sc * (pose.squashX ?? 1) * gait.stretchX, sc * (pose.squashY ?? 1) * gait.stretchY);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  if (pose.glowColor) {
    const g = ctx.createRadialGradient(0, 12, 14, 0, 12, 165);
    g.addColorStop(0, pose.glowColor);
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 12, 165, 0, TAU);
    ctx.fill();
  }

  drawLeg(ctx, -38, 34, gait.bl, false, true);
  drawLeg(ctx, 28, 34, gait.fr, true, true);
  drawSideTail(ctx, tailWag);

  const traceBody = () => {
    ctx.beginPath();
    ctx.moveTo(-54, 14);
    ctx.bezierCurveTo(-58, -2, -24, -4, 24, 2);
    ctx.bezierCurveTo(44, 6, 48, 36, 36, 52);
    ctx.bezierCurveTo(18, 60, -24, 58, -46, 46);
    ctx.bezierCurveTo(-58, 38, -56, 24, -54, 14);
    ctx.closePath();
  };
  traceBody();
  ctx.fillStyle = FUR_MAIN;
  ctx.fill();

  ctx.save();
  traceBody();
  ctx.clip();
  ctx.beginPath();
  ctx.ellipse(-6, 52, 42, 14, 0, 0, TAU);
  ctx.fillStyle = FUR_SHADE;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-4, 24, 34, 12, -0.05, 0, TAU);
  ctx.fillStyle = FUR_LIGHT;
  ctx.fill();
  ctx.restore();

  traceBody();
  ctx.lineWidth = 3.4;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  drawLeg(ctx, -30, 36, gait.br, false, false);
  drawLeg(ctx, 18, 36, gait.fl, true, false);
  drawSideRuff(ctx, Math.sin(t * 3.5));
  drawSideHead(ctx, pose, earLag);

  ctx.restore();
}
