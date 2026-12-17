import { PALETTE, rgba } from "../theme.ts";
import { drawHead, drawNeck } from "./head-face.ts";
import { type CanvasCtx, clamp } from "./math.ts";
import type { ArmPose, CharacterPose, HandShape } from "./pose.ts";

function drawFingerSegment(
  ctx: CanvasCtx,
  x: number,
  y: number,
  angle: number,
  len: number,
  width: number,
  tint: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = tint;
  ctx.strokeStyle = rgba(PALETTE.skinDeep, 0.38);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(-width * 0.5, -len, width, len, width * 0.48);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawHand(ctx: CanvasCtx, side: -1 | 1, shape: HandShape, wristAngle: number): void {
  ctx.save();
  ctx.rotate(wristAngle);
  ctx.scale(side * 1.24, 1.24);

  const skin = ctx.createLinearGradient(-18, -28, 22, 16);
  skin.addColorStop(0, PALETTE.skinLight);
  skin.addColorStop(1, PALETTE.skinMid);

  if (shape === "pointUp" || shape === "pointBoard") {
    drawFingerSegment(ctx, -8, -22, -0.04, 37, 11.2, PALETTE.skinLight);
    drawFingerSegment(ctx, 2, -16, 0.08, 17, 10.8, PALETTE.skinMid);
    drawFingerSegment(ctx, 11, -13, 0.14, 15, 10.2, PALETTE.skinShadow);
    drawFingerSegment(ctx, 19, -10, 0.18, 13, 9.2, PALETTE.skinShadow);
  } else if (shape === "count1") {
    drawFingerSegment(ctx, -8, -22, -0.05, 36, 11.2, PALETTE.skinLight);
    drawFingerSegment(ctx, 3, -15, 0.15, 16, 10.8, PALETTE.skinShadow);
    drawFingerSegment(ctx, 12, -12, 0.18, 14, 9.8, PALETTE.skinShadow);
  } else if (shape === "count2") {
    drawFingerSegment(ctx, -9, -22, -0.14, 35, 11.2, PALETTE.skinLight);
    drawFingerSegment(ctx, 2, -23, 0.12, 37, 11.2, PALETTE.skinLight);
    drawFingerSegment(ctx, 12, -13, 0.18, 15, 10.2, PALETTE.skinShadow);
    drawFingerSegment(ctx, 19, -10, 0.22, 13, 9.2, PALETTE.skinShadow);
  } else if (shape === "count3") {
    drawFingerSegment(ctx, -11, -21, -0.22, 33, 10.8, PALETTE.skinLight);
    drawFingerSegment(ctx, -1, -23, 0.0, 36, 11.2, PALETTE.skinLight);
    drawFingerSegment(ctx, 9, -21, 0.18, 33, 10.8, PALETTE.skinMid);
    drawFingerSegment(ctx, 18, -12, 0.24, 14, 9.2, PALETTE.skinShadow);
  } else if (shape === "chop") {
    drawFingerSegment(ctx, -11, -20, -0.04, 30, 10.4, PALETTE.skinLight);
    drawFingerSegment(ctx, -2, -22, -0.01, 33, 10.4, PALETTE.skinLight);
    drawFingerSegment(ctx, 7, -21, 0.02, 31, 9.8, PALETTE.skinMid);
    drawFingerSegment(ctx, 15, -18, 0.05, 25, 8.8, PALETTE.skinMid);
  } else if (shape === "open") {
    drawFingerSegment(ctx, -12, -20, -0.26, 30, 10.4, PALETTE.skinLight);
    drawFingerSegment(ctx, -3, -22, -0.07, 34, 10.4, PALETTE.skinLight);
    drawFingerSegment(ctx, 6, -21, 0.12, 31, 9.8, PALETTE.skinMid);
    drawFingerSegment(ctx, 15, -18, 0.28, 25, 9.0, PALETTE.skinMid);
  } else {
    drawFingerSegment(ctx, -10, -16, -0.1, 20, 10.4, PALETTE.skinMid);
    drawFingerSegment(ctx, -1, -17, -0.02, 22, 10.4, PALETTE.skinMid);
    drawFingerSegment(ctx, 8, -16, 0.06, 20, 9.8, PALETTE.skinShadow);
    drawFingerSegment(ctx, 16, -13, 0.14, 17, 8.8, PALETTE.skinShadow);
  }

  ctx.fillStyle = skin;
  ctx.strokeStyle = rgba(PALETTE.skinDeep, 0.4);
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(-18, -24, 38, 34, 14);
  ctx.fill();
  ctx.stroke();

  const thumbAngle = shape === "open" || shape === "chop" ? -0.68 : shape === "count1" ? -0.3 : -0.46;
  drawFingerSegment(ctx, -15, -2, thumbAngle, 25, 11.2, PALETTE.skinLight);

  ctx.restore();
}

interface ElbowEndpoint {
  readonly x: number;
  readonly y: number;
  readonly totalUpperAngle: number;
}

function drawUpperArmSegment(ctx: CanvasCtx, sx: number, sy: number, arm: ArmPose): ElbowEndpoint {
  const upperLen = 148;
  const shoulderY = sy - arm.shoulderLift;

  ctx.save();
  ctx.translate(sx, shoulderY);
  ctx.rotate(arm.upperAngle);

  const upperGrad = ctx.createLinearGradient(-32, 0, 32, upperLen);
  upperGrad.addColorStop(0, PALETTE.jacketLight);
  upperGrad.addColorStop(1, PALETTE.jacketBase);
  ctx.fillStyle = upperGrad;
  ctx.beginPath();
  ctx.roundRect(-30, -8, 60, upperLen + 26, 28);
  ctx.fill();
  ctx.strokeStyle = rgba(PALETTE.jacketShadow, 0.5);
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.restore();

  return {
    x: sx - Math.sin(arm.upperAngle) * upperLen,
    y: shoulderY + Math.cos(arm.upperAngle) * upperLen,
    totalUpperAngle: arm.upperAngle,
  };
}

function drawForearmAndHand(
  ctx: CanvasCtx,
  elbow: ElbowEndpoint,
  side: -1 | 1,
  arm: ArmPose,
): void {
  const foreLen = 138;
  ctx.save();
  ctx.translate(elbow.x, elbow.y);
  ctx.rotate(elbow.totalUpperAngle + arm.elbowAngle);

  const foreGrad = ctx.createLinearGradient(-26, 0, 26, foreLen);
  foreGrad.addColorStop(0, PALETTE.jacketBase);
  foreGrad.addColorStop(1, PALETTE.jacketShadow);
  ctx.fillStyle = foreGrad;
  ctx.beginPath();
  ctx.roundRect(-26, -18, 52, foreLen + 14, 25);
  ctx.fill();

  ctx.fillStyle = PALETTE.shirtBase;
  ctx.beginPath();
  ctx.roundRect(-21, foreLen - 16, 42, 18, 6);
  ctx.fill();

  ctx.translate(0, foreLen + 10);
  ctx.rotate(Math.PI);
  drawHand(ctx, side, arm.handShape, arm.wristAngle);

  ctx.restore();
}

function drawTorso(ctx: CanvasCtx, cx: number, cy: number, pose: CharacterPose): void {
  const breathScale = 1 + pose.breath * 0.014;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(pose.shoulderTilt);
  ctx.scale(breathScale, 1);

  const shoulderW = 196;
  const waistW = 166;
  const torsoH = 445;

  const jacketGrad = ctx.createLinearGradient(-shoulderW, 0, shoulderW, torsoH);
  jacketGrad.addColorStop(0, PALETTE.jacketLight);
  jacketGrad.addColorStop(0.5, PALETTE.jacketBase);
  jacketGrad.addColorStop(1, PALETTE.jacketShadow);
  ctx.fillStyle = jacketGrad;

  ctx.beginPath();
  ctx.moveTo(-66, 0);
  ctx.bezierCurveTo(-124, 10, -shoulderW, 38, -shoulderW, 88);
  ctx.lineTo(-waistW, torsoH);
  ctx.lineTo(waistW, torsoH);
  ctx.lineTo(shoulderW, 88);
  ctx.bezierCurveTo(shoulderW, 38, 124, 10, 66, 0);
  ctx.quadraticCurveTo(0, 62, -66, 0);
  ctx.closePath();
  ctx.fill();

  const teeGrad = ctx.createLinearGradient(-72, 0, 72, 260);
  teeGrad.addColorStop(0, PALETTE.shirtBase);
  teeGrad.addColorStop(1, PALETTE.shirtShade);
  ctx.fillStyle = teeGrad;
  ctx.beginPath();
  ctx.moveTo(-62, 0);
  ctx.quadraticCurveTo(0, 64, 62, 0);
  ctx.lineTo(44, torsoH);
  ctx.lineTo(-44, torsoH);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "#dfd6c7";
  ctx.lineWidth = 8;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-60, 1);
  ctx.quadraticCurveTo(0, 65, 60, 1);
  ctx.stroke();

  ctx.strokeStyle = rgba("#78716c", 0.34);
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-60, 5);
  ctx.quadraticCurveTo(0, 70, 60, 5);
  ctx.stroke();

  ctx.fillStyle = PALETTE.jacketLapel;
  ctx.beginPath();
  ctx.moveTo(-64, 0);
  ctx.lineTo(-94, 108);
  ctx.lineTo(-70, 128);
  ctx.lineTo(-42, torsoH);
  ctx.lineTo(-34, torsoH);
  ctx.lineTo(-56, 20);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(64, 0);
  ctx.lineTo(94, 108);
  ctx.lineTo(70, 128);
  ctx.lineTo(42, torsoH);
  ctx.lineTo(34, torsoH);
  ctx.lineTo(56, 20);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = rgba("#94a3b8", 0.22);
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-90, 106);
  ctx.lineTo(-44, 340);
  ctx.moveTo(90, 106);
  ctx.lineTo(44, 340);
  ctx.stroke();

  ctx.restore();
}

export function drawRealisticCharacter(ctx: CanvasCtx, baseX: number, baseY: number, pose: CharacterPose): void {
  const x = baseX + pose.bodyX;
  const y = baseY + pose.bodyY;

  ctx.save();
  ctx.globalAlpha *= clamp(pose.enterOpacity, 0, 1);
  ctx.translate(x, y);
  ctx.rotate(pose.bodyLean);
  ctx.scale(pose.squashX * 1.04, pose.squashY * 1.04);

  const leftElbow = drawUpperArmSegment(ctx, -168, 66, pose.leftArm);
  const rightElbow = drawUpperArmSegment(ctx, 168, 66, pose.rightArm);
  drawNeck(ctx, 0, -196, pose);
  drawTorso(ctx, 0, 0, pose);
  drawHead(ctx, 0, -196, pose);
  drawForearmAndHand(ctx, leftElbow, -1, pose.leftArm);
  drawForearmAndHand(ctx, rightElbow, 1, pose.rightArm);

  ctx.restore();
}
