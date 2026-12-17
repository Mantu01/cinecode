import type { VisemeCode } from "cinecode";
import { PALETTE, rgba } from "../theme.ts";
import { type CanvasCtx, clamp01, lerp } from "./math.ts";

interface MouthShapeParams {
  readonly halfWidth: number;
  readonly upperOpen: number;
  readonly lowerOpen: number;
  readonly cornerY: number;
  readonly upperTeethShow: number;
  readonly lowerTeethShow: number;
  readonly tongueLift: number;
  readonly tongueForward: number;
  readonly lipPucker: number;
  readonly biteLip: number;
}

const VISEME_SHAPES: Readonly<Record<VisemeCode, MouthShapeParams>> = {
  rest: { halfWidth: 28, upperOpen: 0.4, lowerOpen: 0.6, cornerY: -2.2, upperTeethShow: 0, lowerTeethShow: 0, tongueLift: 0, tongueForward: 0, lipPucker: 0, biteLip: 0 },
  MBP: { halfWidth: 26, upperOpen: 0, lowerOpen: 0, cornerY: -0.6, upperTeethShow: 0, lowerTeethShow: 0, tongueLift: 0, tongueForward: 0, lipPucker: 0.14, biteLip: 0 },
  FV: { halfWidth: 27, upperOpen: 1.2, lowerOpen: 3.8, cornerY: -1.4, upperTeethShow: 0.72, lowerTeethShow: 0, tongueLift: 0, tongueForward: 0, lipPucker: 0.05, biteLip: 0.85 },
  TH: { halfWidth: 27, upperOpen: 3.4, lowerOpen: 6.2, cornerY: -1.2, upperTeethShow: 0.55, lowerTeethShow: 0.22, tongueLift: 0.52, tongueForward: 0.82, lipPucker: 0.05, biteLip: 0 },
  WQ: { halfWidth: 16.5, upperOpen: 4.5, lowerOpen: 6.8, cornerY: 0.8, upperTeethShow: 0.15, lowerTeethShow: 0.1, tongueLift: 0.1, tongueForward: 0, lipPucker: 0.88, biteLip: 0 },
  L: { halfWidth: 25, upperOpen: 4.4, lowerOpen: 7.4, cornerY: -1.6, upperTeethShow: 0.48, lowerTeethShow: 0.18, tongueLift: 0.92, tongueForward: 0.35, lipPucker: 0.08, biteLip: 0 },
  U: { halfWidth: 19, upperOpen: 5.5, lowerOpen: 8.6, cornerY: 0.5, upperTeethShow: 0.25, lowerTeethShow: 0.12, tongueLift: 0.15, tongueForward: 0, lipPucker: 0.68, biteLip: 0 },
  E: { halfWidth: 33.5, upperOpen: 5.2, lowerOpen: 8.8, cornerY: -3.2, upperTeethShow: 0.78, lowerTeethShow: 0.36, tongueLift: 0.22, tongueForward: 0.12, lipPucker: 0, biteLip: 0 },
  O: { halfWidth: 21, upperOpen: 8.2, lowerOpen: 13.5, cornerY: 1.1, upperTeethShow: 0.32, lowerTeethShow: 0.24, tongueLift: 0.12, tongueForward: 0, lipPucker: 0.62, biteLip: 0 },
  AI: { halfWidth: 30, upperOpen: 8.6, lowerOpen: 16.5, cornerY: -2.0, upperTeethShow: 0.74, lowerTeethShow: 0.45, tongueLift: 0.28, tongueForward: 0.18, lipPucker: 0.04, biteLip: 0 },
};

function interpolateShape(a: MouthShapeParams, b: MouthShapeParams, t: number): MouthShapeParams {
  return {
    halfWidth: lerp(a.halfWidth, b.halfWidth, t),
    upperOpen: lerp(a.upperOpen, b.upperOpen, t),
    lowerOpen: lerp(a.lowerOpen, b.lowerOpen, t),
    cornerY: lerp(a.cornerY, b.cornerY, t),
    upperTeethShow: lerp(a.upperTeethShow, b.upperTeethShow, t),
    lowerTeethShow: lerp(a.lowerTeethShow, b.lowerTeethShow, t),
    tongueLift: lerp(a.tongueLift, b.tongueLift, t),
    tongueForward: lerp(a.tongueForward, b.tongueForward, t),
    lipPucker: lerp(a.lipPucker, b.lipPucker, t),
    biteLip: lerp(a.biteLip, b.biteLip, t),
  };
}

export function drawRealisticMouth(
  ctx: CanvasCtx,
  x: number,
  y: number,
  viseme: VisemeCode,
  nextViseme: VisemeCode,
  blend: number,
  openAmount: number,
  smile: number,
  headTurn: number,
): void {
  const baseA = VISEME_SHAPES[viseme];
  const baseB = VISEME_SHAPES[nextViseme];
  const raw = interpolateShape(baseA, baseB, clamp01(blend));

  const scaleOpen = viseme === "rest" ? 0.35 : 0.72 + openAmount * 0.58;
  const hw = raw.halfWidth * (1 + smile * 0.1 - Math.abs(headTurn) * 0.14);
  const topO = raw.upperOpen * scaleOpen;
  const botO = raw.lowerOpen * scaleOpen;
  const cy = raw.cornerY - smile * 3.2;
  const totalOpen = topO + botO;

  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = rgba(PALETTE.skinShadow, 0.22);
  ctx.beginPath();
  ctx.ellipse(0, -11, 5.2, 7.2, 0, 0, Math.PI * 2);
  ctx.fill();

  const traceAperture = (): void => {
    ctx.beginPath();
    ctx.moveTo(-hw, cy);
    ctx.bezierCurveTo(-hw * 0.45, -topO * 1.05, hw * 0.45, -topO * 1.05, hw, cy);
    ctx.bezierCurveTo(hw * 0.5, botO * 1.12, -hw * 0.5, botO * 1.12, -hw, cy);
    ctx.closePath();
  };

  if (totalOpen > 1.4) {
    ctx.save();
    traceAperture();
    const cavGrad = ctx.createLinearGradient(0, -topO, 0, botO);
    cavGrad.addColorStop(0, "#240a0d");
    cavGrad.addColorStop(0.55, PALETTE.oralDark);
    cavGrad.addColorStop(1, "#4e1e23");
    ctx.fillStyle = cavGrad;
    ctx.fill();
    ctx.clip();

    const tongueY = botO * 0.62 - raw.tongueLift * (totalOpen * 0.48);
    const tongueWidth = hw * (0.76 - raw.lipPucker * 0.2);
    const tGrad = ctx.createRadialGradient(0, tongueY, 2, 0, tongueY + 4, tongueWidth);
    tGrad.addColorStop(0, "#dd8488");
    tGrad.addColorStop(0.65, PALETTE.tongue);
    tGrad.addColorStop(1, "#8c3d42");
    ctx.fillStyle = tGrad;
    ctx.beginPath();
    ctx.ellipse(0, tongueY + (raw.tongueForward > 0.4 ? -2.2 : 1.5), tongueWidth, Math.max(5, totalOpen * 0.42), 0, Math.PI, Math.PI * 2);
    ctx.lineTo(tongueWidth, botO + 8);
    ctx.lineTo(-tongueWidth, botO + 8);
    ctx.closePath();
    ctx.fill();

    if (raw.tongueLift > 0.65) {
      ctx.strokeStyle = rgba("#70292d", 0.35);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, tongueY - 1);
      ctx.lineTo(0, tongueY + 6);
      ctx.stroke();
    }

    if (raw.upperTeethShow > 0.08) {
      const teethDrop = Math.min(7.8, (3.6 + topO * 0.52) * raw.upperTeethShow);
      const tGradUpper = ctx.createLinearGradient(0, -topO, 0, -topO + teethDrop);
      tGradUpper.addColorStop(0, "#ded8cf");
      tGradUpper.addColorStop(0.45, PALETTE.teeth);
      tGradUpper.addColorStop(1, "#e7e1d7");
      ctx.fillStyle = tGradUpper;
      ctx.beginPath();
      ctx.moveTo(-hw * 0.84, -topO - 2);
      ctx.lineTo(hw * 0.84, -topO - 2);
      ctx.quadraticCurveTo(hw * 0.5, -topO + teethDrop, 0, -topO + teethDrop + 0.8);
      ctx.quadraticCurveTo(-hw * 0.5, -topO + teethDrop, -hw * 0.84, -topO - 2);
      ctx.closePath();
      ctx.fill();
    }

    if (raw.lowerTeethShow > 0.12 && totalOpen > 7) {
      const teethRise = Math.min(5.2, botO * 0.36 * raw.lowerTeethShow);
      ctx.fillStyle = "#e6dfd4";
      ctx.beginPath();
      ctx.moveTo(-hw * 0.72, botO + 2);
      ctx.lineTo(hw * 0.72, botO + 2);
      ctx.quadraticCurveTo(0, botO - teethRise, -hw * 0.72, botO + 2);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  const lipThickTop = 5.4 + raw.lipPucker * 1.8;
  const lipThickBot = 7.4 + raw.lipPucker * 2.2;

  const upperLipGrad = ctx.createLinearGradient(0, -topO - lipThickTop, 0, -topO + 1);
  upperLipGrad.addColorStop(0, "#934743");
  upperLipGrad.addColorStop(1, PALETTE.lipUpper);
  ctx.fillStyle = upperLipGrad;
  ctx.beginPath();
  ctx.moveTo(-hw - 2.5, cy);
  ctx.bezierCurveTo(-hw * 0.55, -topO - lipThickTop * 0.55, -7, -topO - lipThickTop * 1.15, -3.4, -topO - lipThickTop * 0.95);
  ctx.quadraticCurveTo(0, -topO - lipThickTop * 0.72, 3.4, -topO - lipThickTop * 0.95);
  ctx.bezierCurveTo(7, -topO - lipThickTop * 1.15, hw * 0.55, -topO - lipThickTop * 0.55, hw + 2.5, cy);
  ctx.bezierCurveTo(hw * 0.45, -topO * 1.05, -hw * 0.45, -topO * 1.05, -hw - 2.5, cy);
  ctx.closePath();
  ctx.fill();

  const botOffset = raw.biteLip * 1.4;
  const lowerLipGrad = ctx.createLinearGradient(0, botO - botOffset, 0, botO + lipThickBot);
  lowerLipGrad.addColorStop(0, PALETTE.lipLower);
  lowerLipGrad.addColorStop(0.55, PALETTE.lipLower);
  lowerLipGrad.addColorStop(1, "#a65550");
  ctx.fillStyle = lowerLipGrad;
  ctx.beginPath();
  ctx.moveTo(-hw - 1.5, cy);
  ctx.bezierCurveTo(-hw * 0.5, botO * 1.12 - botOffset, hw * 0.5, botO * 1.12 - botOffset, hw + 1.5, cy);
  ctx.bezierCurveTo(hw * 0.58, botO + lipThickBot * 1.15 - botOffset, -hw * 0.58, botO + lipThickBot * 1.15 - botOffset, -hw - 1.5, cy);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = rgba(PALETTE.lipHighlight, 0.52);
  ctx.beginPath();
  ctx.ellipse(0, botO + lipThickBot * 0.45 - botOffset, hw * 0.38, 2.3, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = rgba("#541f1e", totalOpen <= 1.4 ? 0.65 : 0.45);
  ctx.lineWidth = totalOpen <= 1.4 ? 2.1 : 1.3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-hw - 2.5, cy + 0.2);
  ctx.bezierCurveTo(-hw * 0.45, -topO * 1.05, hw * 0.45, -topO * 1.05, hw + 2.5, cy + 0.2);
  ctx.stroke();

  if (totalOpen <= 1.4) {
    ctx.strokeStyle = rgba(PALETTE.skinDeep, 0.35);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-hw - 3.5, cy - 1.5);
    ctx.quadraticCurveTo(-hw - 1.5, cy + 0.8, -hw - 2.5, cy + 2.5);
    ctx.moveTo(hw + 3.5, cy - 1.5);
    ctx.quadraticCurveTo(hw + 1.5, cy + 0.8, hw + 2.5, cy + 2.5);
    ctx.stroke();
  }

  ctx.strokeStyle = rgba(PALETTE.skinDeep, 0.25);
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-hw * 0.5, botO + lipThickBot + 5.5);
  ctx.quadraticCurveTo(0, botO + lipThickBot + 8.5, hw * 0.5, botO + lipThickBot + 5.5);
  ctx.stroke();

  ctx.restore();
}
