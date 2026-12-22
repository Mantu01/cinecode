import type { CameraState, Ctx, Rgb, ScreenPoint, Vec3 } from "../engine/math.ts";
import {
  HAZE_COLOR,
  TAU,
  clamp,
  css,
  dot,
  mixRgb,
  normalize,
  projectPoint,
} from "../engine/math.ts";
import type { BoyPose } from "./rig.ts";
import { SKIN, depthHaze, drawCapsule3d } from "./boy-parts.ts";

const HAIR_DARK: Rgb = [24, 18, 15];
const HAIR_MID: Rgb = [46, 34, 26];
const HAIR_HI: Rgb = [92, 68, 48];

function rotY(v: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot: number, fill: string | CanvasGradient): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

export function drawHead(ctx: Ctx, cam: CameraState, pose: BoyPose, sun: readonly [number, number]): void {
  const head = pose.head;
  const f = normalize(rotY(pose.forwardAxis, pose.headYaw));
  const r = normalize(rotY(pose.rightAxis, pose.headYaw));
  const up: Vec3 = [0, 1, 0];
  const toCam: Vec3 = [cam.pos[0] - head[0], 0, cam.pos[2] - head[2]];
  const d = normalize(toCam);
  const cosA = dot(d, f);
  const p = projectPoint(cam, head);
  if (!p) return;
  const depth = p.depth;
  const rpx = (pose.headRadius * cam.focal) / depth;
  const ppm = cam.focal / depth;
  const haze = depthHaze(depth);
  const local = (a: number, b: number, c: number): Vec3 => [
    head[0] + f[0] * a + r[0] * c + up[0] * b,
    head[1] + f[1] * a + r[1] * c + up[1] * b,
    head[2] + f[2] * a + r[2] * c + up[2] * b,
  ];
  const lp = (a: number, b: number, c: number): ScreenPoint | null => projectPoint(cam, local(a, b, c));
  const fS = lp(0.1, 0, 0);
  const rS = lp(0, 0, 0.1);
  let fdx = 0;
  let fdy = 0;
  let rdx = 1;
  let rdy = 0;
  if (fS) {
    const l = Math.hypot(fS.x - p.x, fS.y - p.y) || 1;
    fdx = (fS.x - p.x) / l;
    fdy = (fS.y - p.y) / l;
  }
  if (rS) {
    const l = Math.hypot(rS.x - p.x, rS.y - p.y) || 1;
    rdx = (rS.x - p.x) / l;
    rdy = (rS.y - p.y) / l;
  }
  const rAngle = Math.atan2(rdy, rdx);
  const backX = -fdx;
  const backY = -fdy;

  const neckBase: Vec3 = [pose.neck[0], pose.neck[1] - 0.02, pose.neck[2]];
  const neckTop: Vec3 = [head[0] - f[0] * 0.012, head[1] - 0.072, head[2] - f[2] * 0.012];
  drawCapsule3d(ctx, cam, neckBase, neckTop, 0.052, 0.047, SKIN, sun);

  const skinGrad = (cx: number, cy: number, radius: number): CanvasGradient => {
    const g = ctx.createLinearGradient(cx - sun[0] * radius, cy - sun[1] * radius, cx + sun[0] * radius, cy + sun[1] * radius);
    g.addColorStop(0, css(mixRgb(SKIN.shade, HAZE_COLOR, haze)));
    g.addColorStop(0.42, css(mixRgb(SKIN.base, HAZE_COLOR, haze)));
    g.addColorStop(0.8, css(mixRgb(SKIN.light, HAZE_COLOR, haze)));
    g.addColorStop(1, css(mixRgb(SKIN.hi, HAZE_COLOR, haze)));
    return g;
  };
  const hairGrad = (cx: number, cy: number, radius: number): CanvasGradient => {
    const g = ctx.createLinearGradient(cx - sun[0] * radius, cy - sun[1] * radius, cx + sun[0] * radius, cy + sun[1] * radius);
    g.addColorStop(0, css(mixRgb(HAIR_DARK, HAZE_COLOR, haze * 0.6)));
    g.addColorStop(0.55, css(mixRgb(HAIR_MID, HAZE_COLOR, haze * 0.6)));
    g.addColorStop(1, css(mixRgb([74, 54, 40], HAZE_COLOR, haze * 0.6)));
    return g;
  };

  const drawEar = (side: number): void => {
    const facing = dot(r, d) * side;
    if (facing < -0.35) return;
    const ep = lp(-0.004, -0.004, side * 0.1);
    if (!ep) return;
    const erx = rpx * 0.2;
    const ery = rpx * 0.31;
    ellipse(ctx, ep.x, ep.y, erx, ery, rAngle, css(mixRgb(SKIN.base, SKIN.shade, 0.35 + haze)));
    ellipse(ctx, ep.x + rdx * side * erx * 0.12, ep.y + rdy * side * erx * 0.12, erx * 0.52, ery * 0.62, rAngle, css(mixRgb(SKIN.shade, HAZE_COLOR, haze), 0.75));
  };

  const drawEye = (side: number): void => {
    const eyeLocal: Vec3 = [0.086, 0.018, side * 0.038];
    const normal = normalize([f[0] * 0.91 + r[0] * side * 0.42, 0.05, f[2] * 0.91 + r[2] * side * 0.42]);
    const vis = dot(normal, d);
    if (vis < 0.12) return;
    const ep = lp(eyeLocal[0], eyeLocal[1], eyeLocal[2]);
    if (!ep) return;
    const squeeze = clamp(vis, 0.32, 1);
    const ew = 0.037 * ppm * squeeze;
    const eh = 0.022 * ppm;
    ctx.save();
    ctx.translate(ep.x, ep.y);
    ctx.rotate(rAngle);
    if (pose.blink > 0.22) {
      ctx.strokeStyle = css(mixRgb([58, 36, 24], HAZE_COLOR, haze * 0.5));
      ctx.lineWidth = Math.max(1.2, 0.006 * ppm);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-ew * 0.5, 0);
      ctx.quadraticCurveTo(0, eh * 0.32, ew * 0.5, 0);
      ctx.stroke();
      ctx.restore();
      return;
    }
    ellipse(ctx, 0, 0, ew * 0.5, eh * 0.5, 0, css(mixRgb([244, 236, 224], HAZE_COLOR, haze * 0.4)));
    const irisR = eh * 0.46;
    ellipse(ctx, side * -ew * 0.04, 0.2, irisR, irisR, 0, css(mixRgb([74, 44, 26], HAZE_COLOR, haze * 0.35)));
    ellipse(ctx, side * -ew * 0.04, 0.2, irisR * 0.5, irisR * 0.5, 0, "#1a100c");
    ellipse(ctx, side * -ew * 0.04 - irisR * 0.32, 0.2 - irisR * 0.34, irisR * 0.24, irisR * 0.24, 0, "rgba(255,250,238,0.95)");
    ctx.strokeStyle = css(mixRgb([48, 30, 20], HAZE_COLOR, haze * 0.4));
    ctx.lineWidth = Math.max(1.2, 0.0065 * ppm);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-ew * 0.52, -eh * 0.1);
    ctx.quadraticCurveTo(0, -eh * 0.62, ew * 0.52, -eh * 0.1);
    ctx.stroke();
    ctx.restore();
    const browA = lp(0.086, 0.056, side * 0.062);
    const browB = lp(0.088, 0.06, side * 0.018);
    if (browA && browB) {
      ctx.save();
      ctx.strokeStyle = css(mixRgb(HAIR_DARK, HAZE_COLOR, haze * 0.5), 0.92);
      ctx.lineWidth = Math.max(1.6, 0.0095 * ppm);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(browA.x, browA.y);
      ctx.lineTo(browB.x, browB.y);
      ctx.stroke();
      ctx.restore();
    }
  };

  if (cosA >= -0.12) {
    ellipse(ctx, p.x + backX * rpx * 0.17 - sun[0] * rpx * 0.02, p.y + backY * rpx * 0.17 - rpx * 0.03, rpx * 1.0, rpx * 1.07, 0, hairGrad(p.x, p.y, rpx));
    drawEar(-1);
    drawEar(1);
    const faceCx = p.x + fdx * rpx * 0.07;
    const faceCy = p.y + fdy * rpx * 0.07;
    ellipse(ctx, faceCx, faceCy, rpx * 0.88, rpx * 1.02, 0, skinGrad(faceCx, faceCy, rpx));
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(faceCx, faceCy, rpx * 0.88, rpx * 1.02, 0, 0, TAU);
    ctx.clip();
    const shadeX = p.x + backX * rpx * 0.45;
    const shadeY = p.y + rpx * 0.5;
    const sg = ctx.createRadialGradient(shadeX, shadeY, rpx * 0.05, shadeX, shadeY, rpx * 0.78);
    sg.addColorStop(0, css(mixRgb(SKIN.shade, HAZE_COLOR, haze * 0.5), 0.32));
    sg.addColorStop(1, css(mixRgb(SKIN.shade, HAZE_COLOR, haze * 0.5), 0));
    ctx.fillStyle = sg;
    ctx.fillRect(faceCx - rpx * 1.05, faceCy - rpx * 1.1, rpx * 2.1, rpx * 2.2);
    if (cosA > 0.2) {
      const cheek = lp(0.082, -0.028, 0.05);
      if (cheek) {
        const cg = ctx.createRadialGradient(cheek.x, cheek.y, 0, cheek.x, cheek.y, rpx * 0.32);
        cg.addColorStop(0, "rgba(214,116,94,0.22)");
        cg.addColorStop(1, "rgba(214,116,94,0)");
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(cheek.x, cheek.y, rpx * 0.32, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();

    if (cosA > -0.04) {
      drawEye(-1);
      drawEye(1);
      const bridge = lp(0.099, 0.024, 0);
      const tip = lp(0.128, -0.024, 0);
      const base = lp(0.102, -0.04, 0);
      const wingL = lp(0.098, -0.036, -0.02);
      const wingR = lp(0.098, -0.036, 0.02);
      if (bridge && tip && base) {
        ctx.beginPath();
        ctx.moveTo(bridge.x, bridge.y);
        ctx.lineTo(tip.x, tip.y);
        ctx.lineTo(base.x, base.y);
        ctx.closePath();
        ctx.fillStyle = css(mixRgb(mixRgb(SKIN.base, SKIN.light, 0.55), HAZE_COLOR, haze * 0.5), 0.92);
        ctx.fill();
        ctx.strokeStyle = css(mixRgb(SKIN.shade, HAZE_COLOR, haze * 0.5), 0.38);
        ctx.lineWidth = Math.max(1.1, 0.0055 * ppm);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(bridge.x, bridge.y);
        ctx.quadraticCurveTo(tip.x, tip.y - rpx * 0.02, tip.x, tip.y);
        ctx.stroke();
        if (wingL && wingR) {
          ctx.strokeStyle = css(mixRgb(SKIN.shade, HAZE_COLOR, haze * 0.5), 0.5);
          ctx.lineWidth = Math.max(1, 0.005 * ppm);
          ctx.beginPath();
          ctx.moveTo(wingL.x, wingL.y);
          ctx.lineTo(base.x, base.y);
          ctx.lineTo(wingR.x, wingR.y);
          ctx.stroke();
        }
      }
      const mL = lp(0.088, -0.058, -0.03);
      const mC = lp(0.096, -0.066, 0);
      const mR = lp(0.088, -0.058, 0.03);
      if (mL && mC && mR) {
        ctx.save();
        ctx.strokeStyle = css(mixRgb([118, 62, 48], HAZE_COLOR, haze * 0.4), 0.9);
        ctx.lineWidth = Math.max(1.4, 0.0075 * ppm);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(mL.x, mL.y);
        ctx.quadraticCurveTo(mC.x, mC.y + rpx * 0.035, mR.x, mR.y);
        ctx.stroke();
        ctx.strokeStyle = "rgba(228,152,128,0.5)";
        ctx.lineWidth = Math.max(1, 0.006 * ppm);
        ctx.beginPath();
        ctx.moveTo(mC.x - rpx * 0.1, mC.y + rpx * 0.12);
        ctx.quadraticCurveTo(mC.x, mC.y + rpx * 0.18, mC.x + rpx * 0.1, mC.y + rpx * 0.12);
        ctx.stroke();
        ctx.restore();
      }
    }

    const capCx = p.x + backX * rpx * 0.1 - sun[0] * rpx * 0.02;
    const capCy = p.y + backY * rpx * 0.1 - rpx * 0.78;
    ellipse(ctx, capCx, capCy, rpx * 0.93, rpx * 0.42, 0, hairGrad(p.x, p.y, rpx));
    if (cosA > 0.12) {
      const locks = 4;
      for (let i = 0; i < locks; i += 1) {
        const c0 = -0.078 + i * 0.052;
        const c1 = c0 + 0.03;
        const root = lp(0.045, 0.1, c0 * 0.72);
        const mid = lp(0.084, 0.08, c0 + 0.012);
        const tip = lp(0.09, 0.044 + (i % 2) * 0.012, c1);
        if (!root || !mid || !tip) continue;
        const w = rpx * (0.16 - i * 0.012);
        ctx.beginPath();
        ctx.moveTo(root.x - w, root.y);
        ctx.quadraticCurveTo(mid.x - w * 0.72, mid.y, tip.x, tip.y);
        ctx.quadraticCurveTo(mid.x + w * 0.72, mid.y, root.x + w, root.y);
        ctx.closePath();
        ctx.fillStyle = css(mixRgb(i % 2 === 0 ? HAIR_MID : HAIR_DARK, HAZE_COLOR, haze * 0.5));
        ctx.fill();
        ctx.strokeStyle = css(mixRgb(HAIR_HI, HAZE_COLOR, haze * 0.5), 0.42);
        ctx.lineWidth = Math.max(1, rpx * 0.035);
        ctx.beginPath();
        ctx.moveTo(root.x - w * 0.2, root.y + rpx * 0.03);
        ctx.quadraticCurveTo(mid.x - w * 0.1, mid.y, tip.x, tip.y);
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.strokeStyle = css(mixRgb(HAIR_HI, HAZE_COLOR, haze * 0.5), 0.5);
    ctx.lineWidth = Math.max(1.2, rpx * 0.07);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(p.x + backX * rpx * 0.06, p.y - rpx * 0.06, rpx * 0.86, Math.PI * 1.08, Math.PI * 1.62);
    ctx.stroke();
    ctx.restore();
  } else {
    ellipse(ctx, p.x, p.y, rpx * 0.9, rpx * 1.04, 0, skinGrad(p.x, p.y, rpx));
    drawEar(-1);
    drawEar(1);
    const hx = p.x + backX * rpx * 0.03;
    const hy = p.y - rpx * 0.03;
    ellipse(ctx, hx, hy, rpx * 1.0, rpx * 1.06, 0, hairGrad(p.x, p.y, rpx));
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(hx, hy, rpx * 1.0, rpx * 1.06, 0, 0, TAU);
    ctx.clip();
    const napeGrad = ctx.createLinearGradient(p.x, p.y + rpx * 0.1, p.x, p.y + rpx * 1.05);
    napeGrad.addColorStop(0, css(mixRgb(HAIR_DARK, HAZE_COLOR, haze * 0.5), 0));
    napeGrad.addColorStop(1, css(mixRgb(HAIR_DARK, HAZE_COLOR, haze * 0.5), 0.55));
    ctx.fillStyle = napeGrad;
    ctx.fillRect(p.x - rpx * 1.1, p.y - rpx * 1.1, rpx * 2.2, rpx * 2.3);
    ctx.strokeStyle = css(mixRgb(HAIR_MID, HAZE_COLOR, haze * 0.5), 0.5);
    ctx.lineWidth = Math.max(1.2, rpx * 0.045);
    ctx.lineCap = "round";
    for (let i = 0; i < 6; i += 1) {
      const off = (i - 2.5) * rpx * 0.22;
      ctx.beginPath();
      ctx.moveTo(p.x + off * 0.55, p.y - rpx * 0.82);
      ctx.quadraticCurveTo(p.x + off * 1.05 + rpx * 0.04, p.y - rpx * 0.15, p.x + off * 0.8, p.y + rpx * 0.62);
      ctx.stroke();
    }
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = css(mixRgb(HAIR_HI, HAZE_COLOR, haze * 0.5), 0.42);
    ctx.lineWidth = Math.max(1.2, rpx * 0.07);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(p.x, p.y - rpx * 0.04, rpx * 0.84, Math.PI * 1.08, Math.PI * 1.54);
    ctx.stroke();
    ctx.restore();
  }
}
