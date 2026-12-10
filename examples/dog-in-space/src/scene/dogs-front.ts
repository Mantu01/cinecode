import { type CanvasCtx, TAU, blinkFactor, clamp, clamp01 } from "./math.ts";

export interface FrontDogPose {
  readonly x: number;
  readonly y: number;
  readonly scale?: number;
  readonly rotation?: number;
  readonly time: number;
  readonly headTilt?: number;
  readonly lookX?: number;
  readonly lookY?: number;
  readonly waveLeft?: number;
  readonly waveRight?: number;
  readonly paddleAmount?: number;
  readonly tailSpeed?: number;
  readonly earBounce?: number;
  readonly squashX?: number;
  readonly squashY?: number;
  readonly surprised?: number;
  readonly glowColor?: string;
}

const OUTLINE = "#0d0f14";
const FUR_ORANGE = "#df8332";
const FUR_EAR = "#d47626";
const WHITE = "#ffffff";
const NOSE_NAVY = "#183c58";
const NOSE_SHINE = "#5c90b5";
const TONGUE_PINK = "#eb8b80";

function traceFrontEar(ctx: CanvasCtx, side: 1 | -1): void {
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.bezierCurveTo(side * 24, -12, side * 42, 18, side * 46, 52);
  ctx.bezierCurveTo(side * 54, 62, side * 56, 78, side * 44, 86);
  ctx.bezierCurveTo(side * 52, 98, side * 42, 114, side * 28, 112);
  ctx.bezierCurveTo(side * 26, 126, side * 8, 128, side * 2, 114);
  ctx.bezierCurveTo(side * -6, 102, side * -6, 52, 0, -10);
  ctx.closePath();
}

function drawFrontTail(ctx: CanvasCtx, wagAngle: number): void {
  ctx.save();
  ctx.translate(46, 86);
  ctx.rotate(wagAngle);
  ctx.beginPath();
  ctx.moveTo(-4, 8);
  ctx.bezierCurveTo(22, 12, 46, -12, 42, -46);
  ctx.lineTo(30, -34);
  ctx.lineTo(28, -50);
  ctx.lineTo(16, -34);
  ctx.lineTo(12, -46);
  ctx.bezierCurveTo(4, -24, 6, -4, -10, -4);
  ctx.closePath();
  ctx.fillStyle = FUR_EAR;
  ctx.fill();
  ctx.lineWidth = 5.5;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.restore();
}

function drawBackPaw(ctx: CanvasCtx, side: 1 | -1, kickAngle: number): void {
  ctx.save();
  ctx.translate(side * 60, 114);
  ctx.rotate(kickAngle);

  ctx.beginPath();
  ctx.ellipse(0, 0, 25, 17, side * -0.15, 0, TAU);
  ctx.fillStyle = WHITE;
  ctx.fill();
  ctx.lineWidth = 5.5;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(side * 6, 4);
  ctx.lineTo(side * 10, 14);
  ctx.moveTo(side * -6, 6);
  ctx.lineTo(side * -4, 15);
  ctx.lineWidth = 3.4;
  ctx.stroke();
  ctx.restore();
}

function drawFrontArm(ctx: CanvasCtx, side: 1 | -1, liftAmount: number, paddleOffset: number): void {
  const wave = clamp01(liftAmount);
  const paddleRot = Math.sin(paddleOffset) * 0.22;
  const angle = side * (-0.02 + wave * 0.32 + paddleRot);
  const shiftX = side * 27 + side * wave * 3;
  const shiftY = 42 - wave * 6 + Math.cos(paddleOffset) * 4;

  ctx.save();
  ctx.translate(shiftX, shiftY);
  ctx.rotate(angle);

  ctx.beginPath();
  ctx.moveTo(-17, -6);
  ctx.bezierCurveTo(-20, 26, -21, 56, -19, 70);
  ctx.bezierCurveTo(-12, 62, -5, 73, 0, 64);
  ctx.bezierCurveTo(5, 73, 12, 62, 19, 70);
  ctx.bezierCurveTo(20, 48, 18, 22, 15, -6);
  ctx.closePath();
  ctx.fillStyle = FUR_ORANGE;
  ctx.fill();
  ctx.lineWidth = 5.5;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-19, 68);
  ctx.bezierCurveTo(-12, 60, -5, 71, 0, 62);
  ctx.bezierCurveTo(5, 71, 12, 60, 19, 68);
  ctx.bezierCurveTo(25, 80, 20, 93, 0, 93);
  ctx.bezierCurveTo(-20, 93, -25, 80, -19, 68);
  ctx.closePath();
  ctx.fillStyle = WHITE;
  ctx.fill();
  ctx.lineWidth = 5.5;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-7, 80);
  ctx.lineTo(-9, 91);
  ctx.moveTo(7, 80);
  ctx.lineTo(9, 91);
  ctx.lineWidth = 3.4;
  ctx.stroke();
  ctx.restore();
}

function drawChestRuff(ctx: CanvasCtx, breath: number): void {
  ctx.save();
  ctx.scale(1 + breath * 0.024, 1 - breath * 0.014);
  ctx.beginPath();
  ctx.moveTo(-40, 10);
  ctx.bezierCurveTo(-54, 24, -52, 46, -38, 54);
  ctx.bezierCurveTo(-46, 68, -32, 82, -16, 82);
  ctx.bezierCurveTo(-10, 96, -3, 102, 0, 104);
  ctx.bezierCurveTo(3, 102, 10, 96, 16, 82);
  ctx.bezierCurveTo(32, 82, 46, 68, 38, 54);
  ctx.bezierCurveTo(52, 46, 54, 24, 40, 10);
  ctx.closePath();
  ctx.fillStyle = WHITE;
  ctx.fill();
  ctx.lineWidth = 5.5;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.restore();
}

function drawFrontHead(ctx: CanvasCtx, pose: FrontDogPose): void {
  const t = pose.time;
  const earWaveL = Math.sin(t * 4.4) * 0.07 + (pose.earBounce ?? 0) * 0.14;
  const earWaveR = Math.sin(t * 4.4 + 0.55) * 0.07 + (pose.earBounce ?? 0) * 0.14;

  ctx.save();
  ctx.translate(0, 6);
  ctx.rotate(pose.headTilt ?? Math.sin(t * 1.4) * 0.05);
  ctx.translate(0, -48);

  ctx.save();
  ctx.translate(-58, -50);
  ctx.rotate(earWaveL);
  traceFrontEar(ctx, -1);
  ctx.fillStyle = FUR_EAR;
  ctx.fill();
  ctx.lineWidth = 5.8;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(58, -50);
  ctx.rotate(-earWaveR);
  traceFrontEar(ctx, 1);
  ctx.fillStyle = FUR_EAR;
  ctx.fill();
  ctx.lineWidth = 5.8;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.restore();

  const traceHeadOutline = () => {
    ctx.beginPath();
    ctx.moveTo(0, -68);
    ctx.bezierCurveTo(46, -68, 72, -38, 68, -4);
    ctx.bezierCurveTo(80, 12, 72, 34, 52, 42);
    ctx.bezierCurveTo(36, 56, -36, 56, -52, 42);
    ctx.bezierCurveTo(-72, 34, -80, 12, -68, -4);
    ctx.bezierCurveTo(-72, -38, -46, -68, 0, -68);
    ctx.closePath();
  };

  traceHeadOutline();
  ctx.fillStyle = FUR_ORANGE;
  ctx.fill();

  ctx.save();
  traceHeadOutline();
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(-42, -72);
  ctx.lineTo(42, -72);
  ctx.bezierCurveTo(22, -46, 15, -24, 18, -8);
  ctx.bezierCurveTo(46, -4, 58, 22, 46, 54);
  ctx.lineTo(-46, 54);
  ctx.bezierCurveTo(-58, 22, -46, -4, -18, -8);
  ctx.bezierCurveTo(-15, -24, -22, -46, -42, -72);
  ctx.closePath();
  ctx.fillStyle = WHITE;
  ctx.fill();
  ctx.restore();

  traceHeadOutline();
  ctx.lineWidth = 6;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  const lookX = clamp(pose.lookX ?? 0, -1, 1) * 2.8;
  const lookY = clamp(pose.lookY ?? 0, -1, 1) * 2.2;
  const blink = blinkFactor(t, 0.35, 3.0);
  const browLift = (pose.surprised ?? 0) * 5 + Math.sin(t * 2.1) * 1.2;

  for (const side of [-1, 1] as const) {
    ctx.beginPath();
    ctx.moveTo(side * 22, -40 - browLift);
    ctx.quadraticCurveTo(side * 36, -48 - browLift, side * 49, -37 - browLift);
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = OUTLINE;
    ctx.stroke();

    const ex = side * 34 + lookX;
    const ey = -17 + lookY;
    if (blink > 0.65) {
      ctx.beginPath();
      ctx.arc(ex, ey + 2, 13, Math.PI * 1.12, Math.PI * 1.88);
      ctx.lineWidth = 4.6;
      ctx.strokeStyle = OUTLINE;
      ctx.stroke();
    } else {
      const openScale = 1 - blink * 0.85;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.scale(1, openScale);
      ctx.beginPath();
      ctx.ellipse(0, 0, 15.5, 17.5, 0, 0, TAU);
      ctx.fillStyle = OUTLINE;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(5.2, -5.8, 5.8, 0, TAU);
      ctx.fillStyle = WHITE;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(-4.8, 5.2, 2.4, 0, TAU);
      ctx.fillStyle = WHITE;
      ctx.fill();
      ctx.restore();
    }
  }

  const tongueBob = Math.sin(t * 7.5) * 1.4;
  ctx.beginPath();
  ctx.moveTo(-13, 18);
  ctx.bezierCurveTo(-15, 34 + tongueBob, -6, 41 + tongueBob, 0, 41 + tongueBob);
  ctx.bezierCurveTo(6, 41 + tongueBob, 15, 34 + tongueBob, 13, 18);
  ctx.closePath();
  ctx.fillStyle = TONGUE_PINK;
  ctx.fill();
  ctx.lineWidth = 3.8;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-26, 12);
  ctx.quadraticCurveTo(-22, 22, -11, 21);
  ctx.quadraticCurveTo(-2, 20, 0, 12);
  ctx.quadraticCurveTo(2, 20, 11, 21);
  ctx.quadraticCurveTo(22, 22, 26, 12);
  ctx.lineWidth = 3.8;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, -5);
  ctx.bezierCurveTo(16, -5, 18, 3, 11, 9);
  ctx.bezierCurveTo(5, 14, -5, 14, -11, 9);
  ctx.bezierCurveTo(-18, 3, -16, -5, 0, -5);
  ctx.closePath();
  ctx.fillStyle = NOSE_NAVY;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(-4, 0, 5.2, 2.2, -0.35, 0, TAU);
  ctx.fillStyle = NOSE_SHINE;
  ctx.fill();

  ctx.restore();
}

export function drawFrontDog(ctx: CanvasCtx, pose: FrontDogPose): void {
  const t = pose.time;
  const sc = pose.scale ?? 1;
  const breath = Math.sin(t * 3.1);
  const sx = (pose.squashX ?? 1) * (1 + breath * 0.014);
  const sy = (pose.squashY ?? 1) * (1 - breath * 0.014);
  const tailFreq = pose.tailSpeed ?? 8.5;
  const wag = Math.sin(t * tailFreq) * 0.32;
  const paddle = pose.paddleAmount ?? 0;

  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.rotate(pose.rotation ?? 0);
  ctx.scale(sc * sx, sc * sy);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  if (pose.glowColor) {
    const g = ctx.createRadialGradient(0, 18, 18, 0, 18, 175);
    g.addColorStop(0, pose.glowColor);
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 18, 175, 0, TAU);
    ctx.fill();
  }

  drawFrontTail(ctx, wag);
  drawBackPaw(ctx, -1, Math.sin(t * 5.0) * 0.09);
  drawBackPaw(ctx, 1, -Math.sin(t * 5.0 + 0.6) * 0.09);

  ctx.beginPath();
  ctx.moveTo(-40, 18);
  ctx.bezierCurveTo(-60, 44, -64, 88, -50, 116);
  ctx.bezierCurveTo(-28, 126, 28, 126, 50, 116);
  ctx.bezierCurveTo(64, 88, 60, 44, 40, 18);
  ctx.closePath();
  ctx.fillStyle = FUR_ORANGE;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();

  drawFrontArm(ctx, -1, pose.waveLeft ?? 0, paddle > 0 ? t * 7.2 : 0);
  drawFrontArm(ctx, 1, pose.waveRight ?? 0, paddle > 0 ? t * 7.2 + Math.PI : 0);
  drawChestRuff(ctx, breath);
  drawFrontHead(ctx, pose);

  ctx.restore();
}
