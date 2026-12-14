import { PALETTE, rgba } from "../theme.ts";
import { type CanvasCtx, TAU, clamp } from "./math.ts";
import { drawRealisticMouth } from "./mouth-visemes.ts";
import type { CharacterPose } from "./pose.ts";

function drawEar(ctx: CanvasCtx, x: number, y: number, side: 1 | -1, scaleX: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(side * clamp(scaleX, 0.45, 1.15), 1);

  const grad = ctx.createLinearGradient(-10, -24, 14, 24);
  grad.addColorStop(0, PALETTE.skinMid);
  grad.addColorStop(1, PALETTE.skinShadow);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, -24);
  ctx.bezierCurveTo(17, -27, 20, 6, 11, 24);
  ctx.bezierCurveTo(4, 31, -6, 25, -5, 12);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = rgba(PALETTE.skinDeep, 0.42);
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(3, -15);
  ctx.bezierCurveTo(12, -14, 13, 4, 6, 14);
  ctx.moveTo(5, -4);
  ctx.quadraticCurveTo(8, 2, 3, 7);
  ctx.stroke();
  ctx.restore();
}

function drawEye(
  ctx: CanvasCtx,
  x: number,
  y: number,
  side: -1 | 1,
  lookX: number,
  lookY: number,
  blink: number,
  browLift: number,
  browFurrow: number,
): void {
  const openH = Math.max(0.8, 11.4 * (1 - blink * 0.96));
  const ew = 22.0;
  const irisX = clamp(lookX * 6.0, -5.0, 5.0);
  const irisY = clamp(lookY * 4.2, -3.2, 3.2);

  ctx.save();
  ctx.translate(x, y);

  ctx.strokeStyle = rgba(PALETTE.skinDeep, 0.28);
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(-ew * 0.92, -6 - openH * 0.55);
  ctx.quadraticCurveTo(0, -13 - openH * 0.55, ew * 0.92, -5 - openH * 0.5);
  ctx.stroke();

  if (blink < 0.88) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-ew, 1);
    ctx.bezierCurveTo(-ew * 0.45, -openH * 1.16, ew * 0.45, -openH * 1.16, ew, 1);
    ctx.bezierCurveTo(ew * 0.45, openH * 0.76, -ew * 0.45, openH * 0.76, -ew, 1);
    ctx.closePath();

    const scleraGrad = ctx.createLinearGradient(0, -openH, 0, openH * 0.8);
    scleraGrad.addColorStop(0, "#d4ccc2");
    scleraGrad.addColorStop(0.28, "#f7f3ec");
    scleraGrad.addColorStop(1, "#ebe4d8");
    ctx.fillStyle = scleraGrad;
    ctx.fill();
    ctx.clip();

    const rIris = 9.0;
    const irisGrad = ctx.createRadialGradient(irisX - 1.5, irisY - 1.5, 1.5, irisX, irisY, rIris);
    irisGrad.addColorStop(0, "#66422a");
    irisGrad.addColorStop(0.58, "#3b2518");
    irisGrad.addColorStop(0.88, "#22150e");
    irisGrad.addColorStop(1, "#140c08");
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.arc(irisX, irisY, rIris, 0, TAU);
    ctx.fill();

    ctx.fillStyle = "#0e0908";
    ctx.beginPath();
    ctx.arc(irisX, irisY, 4.1, 0, TAU);
    ctx.fill();

    ctx.fillStyle = "rgba(255, 252, 245, 0.94)";
    ctx.beginPath();
    ctx.ellipse(irisX - 2.9, irisY - 3.0, 2.1, 1.6, -0.4, 0, TAU);
    ctx.fill();

    ctx.fillStyle = "rgba(255, 248, 232, 0.55)";
    ctx.beginPath();
    ctx.arc(irisX + 2.7, irisY + 2.5, 0.95, 0, TAU);
    ctx.fill();

    ctx.restore();
  } else {
    ctx.fillStyle = PALETTE.skinMid;
    ctx.beginPath();
    ctx.ellipse(0, 0, ew, 4, 0, 0, TAU);
    ctx.fill();
  }

  ctx.strokeStyle = "#1c120f";
  ctx.lineWidth = blink > 0.75 ? 3.2 : 3.5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-ew - 1, 1.2);
  ctx.bezierCurveTo(-ew * 0.45, -openH * 1.16, ew * 0.45, -openH * 1.16, ew + 1.5, 1.2);
  ctx.stroke();

  ctx.strokeStyle = rgba(PALETTE.skinDeep, 0.25);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-ew * 0.7, 3.6);
  ctx.quadraticCurveTo(0, openH * 0.74 + 1.1, ew * 0.7, 3.6);
  ctx.stroke();

  const lift = browLift * 9.5;
  const innerY = -29 - lift + browFurrow * 6.5;
  const peakY = -35 - lift - browFurrow * 1.2;
  const outerY = -30 - lift * 0.7;
  const innerX = -side * 19;
  const outerX = side * 26;

  ctx.fillStyle = PALETTE.hairBase;
  ctx.beginPath();
  ctx.moveTo(innerX, innerY - 3.6);
  ctx.quadraticCurveTo(side * 4, peakY - 4.2, outerX, outerY - 1.4);
  ctx.quadraticCurveTo(outerX + side * 2, outerY + 1.0, outerX - side * 2, outerY + 2.1);
  ctx.quadraticCurveTo(side * 3, peakY + 2.2, innerX, innerY + 3.4);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawNose(ctx: CanvasCtx, x: number, y: number, headTurn: number): void {
  const tipX = x + headTurn * 18;
  ctx.save();
  ctx.translate(tipX, y);

  ctx.strokeStyle = rgba(PALETTE.skinLight, 0.58);
  ctx.lineWidth = 4.2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-headTurn * 10, -40);
  ctx.quadraticCurveTo(-headTurn * 3, -12, 0, 13);
  ctx.stroke();

  const noseShade = ctx.createRadialGradient(headTurn * 4, 17, 2, headTurn * 4, 19, 21);
  noseShade.addColorStop(0, rgba(PALETTE.skinShadow, 0.42));
  noseShade.addColorStop(1, rgba(PALETTE.skinShadow, 0));
  ctx.fillStyle = noseShade;
  ctx.beginPath();
  ctx.ellipse(0, 18, 19, 10.5, 0, 0, TAU);
  ctx.fill();

  ctx.fillStyle = rgba(PALETTE.skinLight, 0.48);
  ctx.beginPath();
  ctx.ellipse(-2, 12, 6.0, 4.0, 0, 0, TAU);
  ctx.fill();

  ctx.fillStyle = rgba(PALETTE.skinDeep, 0.48);
  ctx.beginPath();
  ctx.ellipse(-8.5, 20, 3.7, 2.2, -0.25, 0, TAU);
  ctx.ellipse(8.5, 20, 3.7, 2.2, 0.25, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = rgba(PALETTE.skinDeep, 0.35);
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(-13.5, 15.5);
  ctx.quadraticCurveTo(-15.5, 20.5, -9.5, 22);
  ctx.moveTo(13.5, 15.5);
  ctx.quadraticCurveTo(15.5, 20.5, 9.5, 22);
  ctx.stroke();
  ctx.restore();
}

export function drawNeck(ctx: CanvasCtx, cx: number, cy: number, pose: CharacterPose): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(pose.headTilt * 0.5 + pose.headNod * 0.15);

  const neckGrad = ctx.createLinearGradient(-46, 80, 46, 248);
  neckGrad.addColorStop(0, PALETTE.skinMid);
  neckGrad.addColorStop(0.55, PALETTE.skinMid);
  neckGrad.addColorStop(1, PALETTE.skinShadow);
  ctx.fillStyle = neckGrad;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-45, 86);
  ctx.quadraticCurveTo(-48, 162, -68, 254);
  ctx.lineTo(68, 254);
  ctx.quadraticCurveTo(48, 162, 45, 86);
  ctx.closePath();
  ctx.fill();
  ctx.clip();

  ctx.strokeStyle = rgba(PALETTE.skinDeep, 0.22);
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-22, 186);
  ctx.quadraticCurveTo(0, 204, 22, 186);
  ctx.stroke();

  const jawDrop = pose.jawDrop;
  const jawShadowGrad = ctx.createLinearGradient(0, 95 + jawDrop, 0, 172 + jawDrop);
  jawShadowGrad.addColorStop(0, rgba(PALETTE.skinDeep, 0.5));
  jawShadowGrad.addColorStop(1, rgba(PALETTE.skinDeep, 0));
  ctx.fillStyle = jawShadowGrad;
  ctx.beginPath();
  ctx.ellipse(pose.headTurn * 12, 126 + jawDrop, 46, 38, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

export function drawHead(ctx: CanvasCtx, cx: number, cy: number, pose: CharacterPose): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(pose.headTilt + pose.headNod * 0.25);

  const jawDrop = pose.jawDrop;
  const shiftX = pose.headTurn * 32;
  ctx.translate(0, pose.headNod * 18);

  const backHairGrad = ctx.createLinearGradient(0, -178, 0, 56);
  backHairGrad.addColorStop(0, PALETTE.hairMid);
  backHairGrad.addColorStop(1, PALETTE.hairBase);
  ctx.fillStyle = backHairGrad;
  ctx.beginPath();
  ctx.ellipse(shiftX * 0.1, -60, 118, 120, 0, 0, TAU);
  ctx.fill();

  const leftEarScale = 1 - pose.headTurn * 1.1;
  const rightEarScale = 1 + pose.headTurn * 1.1;
  drawEar(ctx, -104 + shiftX * 0.35, -4, -1, leftEarScale);
  drawEar(ctx, 104 + shiftX * 0.35, -4, 1, rightEarScale);

  const headW = 104;
  const jawW = 79;
  const chinY = 136 + jawDrop;
  const cheekY = 18;

  const skinGrad = ctx.createRadialGradient(-30 + shiftX * 0.6, -54, 18, shiftX * 0.3, 18, 180);
  skinGrad.addColorStop(0, PALETTE.skinLight);
  skinGrad.addColorStop(0.58, PALETTE.skinMid);
  skinGrad.addColorStop(0.88, PALETTE.skinShadow);
  skinGrad.addColorStop(1, "#9a5d40");
  ctx.fillStyle = skinGrad;

  ctx.beginPath();
  ctx.moveTo(0, -144);
  ctx.bezierCurveTo(headW * 0.74, -144, headW, -84, headW - 2, cheekY);
  ctx.bezierCurveTo(headW - 4, cheekY + 50, jawW, 102 + jawDrop * 0.6, 32 + shiftX * 0.45, chinY - 5);
  ctx.quadraticCurveTo(shiftX * 0.45, chinY + 7, -32 + shiftX * 0.45, chinY - 5);
  ctx.bezierCurveTo(-jawW, 102 + jawDrop * 0.6, -headW + 4, cheekY + 50, -headW + 2, cheekY);
  ctx.bezierCurveTo(-headW, -84, -headW * 0.74, -144, 0, -144);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = rgba(PALETTE.skinDeep, 0.34);
  ctx.lineWidth = 2.0;
  ctx.stroke();

  const blushL = ctx.createRadialGradient(-52 + shiftX * 0.9, 26, 2, -52 + shiftX * 0.9, 26, 32);
  blushL.addColorStop(0, rgba(PALETTE.blush, 0.22));
  blushL.addColorStop(1, rgba(PALETTE.blush, 0));
  ctx.fillStyle = blushL;
  ctx.beginPath();
  ctx.arc(-52 + shiftX * 0.9, 26, 32, 0, TAU);
  ctx.fill();

  const blushR = ctx.createRadialGradient(52 + shiftX * 0.9, 26, 2, 52 + shiftX * 0.9, 26, 32);
  blushR.addColorStop(0, rgba(PALETTE.blush, 0.2));
  blushR.addColorStop(1, rgba(PALETTE.blush, 0));
  ctx.fillStyle = blushR;
  ctx.beginPath();
  ctx.arc(52 + shiftX * 0.9, 26, 32, 0, TAU);
  ctx.fill();

  const faceShift = shiftX;
  const eyeDist = 44 * (1 - Math.abs(pose.headTurn) * 0.14);
  drawEye(ctx, faceShift - eyeDist, -22, -1, pose.lookX, pose.lookY, pose.blink, pose.browLiftL, pose.browFurrow);
  drawEye(ctx, faceShift + eyeDist, -22, 1, pose.lookX, pose.lookY, pose.blink, pose.browLiftR, pose.browFurrow);

  drawNose(ctx, faceShift * 0.95, 6, pose.headTurn);

  drawRealisticMouth(
    ctx,
    faceShift * 0.85,
    66 + jawDrop * 0.22,
    pose.viseme,
    pose.nextViseme,
    pose.visemeBlend,
    pose.openAmount,
    pose.smile,
    pose.headTurn,
  );

  const hairFrontGrad = ctx.createLinearGradient(-84, -182, 70, -54);
  hairFrontGrad.addColorStop(0, PALETTE.hairHighlight);
  hairFrontGrad.addColorStop(0.38, PALETTE.hairMid);
  hairFrontGrad.addColorStop(1, PALETTE.hairBase);
  ctx.fillStyle = hairFrontGrad;

  ctx.beginPath();
  ctx.moveTo(-106 + faceShift * 0.2, -24);
  ctx.bezierCurveTo(-118, -104, -76, -176, 10, -174);
  ctx.bezierCurveTo(84, -172, 114, -112, 106 + faceShift * 0.2, -24);
  ctx.quadraticCurveTo(96, -68, 80 + faceShift * 0.5, -86);
  ctx.bezierCurveTo(54 + faceShift * 0.55, -112, 18 + faceShift * 0.55, -90, -12 + faceShift * 0.55, -72);
  ctx.bezierCurveTo(-40 + faceShift * 0.55, -92, -70 + faceShift * 0.5, -88, -88 + faceShift * 0.35, -72);
  ctx.quadraticCurveTo(-98, -56, -106 + faceShift * 0.2, -24);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = rgba("#8c7066", 0.3);
  ctx.lineWidth = 3.0;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-50, -150);
  ctx.quadraticCurveTo(0, -165, 48, -145);
  ctx.stroke();

  ctx.restore();
}
