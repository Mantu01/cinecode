import type { CameraState, Ctx, Rgb, ScreenPoint, Vec3 } from "../engine/math.ts";
import {
  HAZE_COLOR,
  SUN_DIR,
  SUN_COLOR,
  clamp,
  css,
  dot,
  fillPolygon,
  hash,
  hazeForDistance,
  mixRgb,
  projectPoint,
  projectPolygon,
  scaleRgb,
  sunlitColor,
} from "../engine/math.ts";
import type { Building } from "./layout.ts";

export interface Face {
  readonly kind: "front" | "back" | "sideX0" | "sideX1";
  readonly normal: Vec3;
  readonly originBottom: Vec3;
  readonly uVec: Vec3;
  readonly width: number;
  readonly height: number;
  readonly corners: readonly [Vec3, Vec3, Vec3, Vec3];
}

export function pointOnFace(face: Face, s: number, y: number): Vec3 {
  return [
    face.originBottom[0] + face.uVec[0] * s,
    y,
    face.originBottom[2] + face.uVec[2] * s,
  ];
}

export function quadOnFace(face: Face, s0: number, s1: number, y0: number, y1: number): Vec3[] {
  return [
    pointOnFace(face, s0, y0),
    pointOnFace(face, s1, y0),
    pointOnFace(face, s1, y1),
    pointOnFace(face, s0, y1),
  ];
}

function hazed(col: Rgb, haze: number): Rgb {
  return mixRgb(col, HAZE_COLOR, haze);
}

export function drawAffineText(
  ctx: Ctx,
  tl: ScreenPoint,
  tr: ScreenPoint,
  bl: ScreenPoint,
  widthMeters: number,
  heightMeters: number,
  text: string,
  sizeFraction: number,
  color: string,
  xFraction = 0.5,
  yFraction = 0.55,
  weight = 700,
): void {
  const w = widthMeters * 100;
  const h = heightMeters * 100;
  const a = (tr.x - tl.x) / w;
  const b = (tr.y - tl.y) / w;
  const c = (bl.x - tl.x) / h;
  const d = (bl.y - tl.y) / h;
  let fontPx = heightMeters * 100 * sizeFraction;
  ctx.save();
  ctx.transform(a, b, c, d, tl.x, tl.y);
  ctx.font = `${weight} ${fontPx}px "Bahnschrift", "Segoe UI", Arial, sans-serif`;
  const measured = ctx.measureText(text).width;
  if (measured > w * 0.9) {
    fontPx *= (w * 0.9) / measured;
    ctx.font = `${weight} ${fontPx}px "Bahnschrift", "Segoe UI", Arial, sans-serif`;
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(text, w * xFraction, h * yFraction);
  ctx.restore();
}

function mullion(ctx: Ctx, cam: CameraState, face: Face, s: number, y0: number, y1: number, color: string, meters: number): void {
  const p0 = projectPoint(cam, pointOnFace(face, s, y0));
  const p1 = projectPoint(cam, pointOnFace(face, s, y1));
  if (!p0 || !p1) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.8, (meters * cam.focal) / ((p0.depth + p1.depth) * 0.5));
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.stroke();
  ctx.restore();
}

export function drawWindow(
  ctx: Ctx,
  cam: CameraState,
  b: Building,
  face: Face,
  s0: number,
  s1: number,
  y0: number,
  y1: number,
  floor: number,
  bay: number,
  haze: number,
  litProb: number,
  glassStyle: boolean,
): void {
  const frame = b.palette.frame;
  const frameExpandS = 0.055 / face.width;
  const framePts = projectPolygon(cam, quadOnFace(face, s0 - frameExpandS, s1 + frameExpandS, y0 - 0.075, y1 + 0.07));
  if (framePts.length < 3) return;
  const frameCol = sunlitColor(frame, face.normal, haze, -0.04);
  fillPolygon(ctx, framePts, css(frameCol));
  const glassPts = quadOnFace(face, s0, s1, y0, y1);
  const projGlass = projectPolygon(cam, glassPts);
  if (projGlass.length < 3) return;
  const seed = b.seed + floor * 17.31 + bay * 6.73 + (face.kind === "front" ? 0 : 4.1);
  const r = hash(seed);
  const r2 = hash(seed * 1.7 + 3.1);
  const top = projGlass[2]!;
  const bottom = projGlass[0]!;
  const ndl = clamp(dot(face.normal, SUN_DIR), 0, 1);
  if (r < litProb) {
    const litBase = mixRgb(b.palette.lit, [255, 236, 196], r2 * 0.45);
    const litTop = mixRgb(litBase, [255, 248, 226], 0.25);
    const litBottom = mixRgb(litBase, b.palette.lit, 0.2);
    const g = ctx.createLinearGradient(top.x, top.y, bottom.x, bottom.y);
    g.addColorStop(0, css(hazed(scaleRgb(litTop, 0.94), haze * 0.55)));
    g.addColorStop(0.55, css(hazed(litBase, haze * 0.5)));
    g.addColorStop(1, css(hazed(scaleRgb(litBottom, 0.78), haze * 0.6)));
    fillPolygon(ctx, projGlass, g);
    const curtain = projectPolygon(cam, quadOnFace(face, s0, s1, y1 - (y1 - y0) * 0.22, y1));
    fillPolygon(ctx, curtain, "rgba(126,74,38,0.34)");
    const lamp = projectPoint(cam, pointOnFace(face, (s0 + s1) * 0.5, y0 + (y1 - y0) * 0.62));
    if (lamp) {
      const lr = Math.max(0.8, (0.085 * cam.focal) / lamp.depth);
      ctx.fillStyle = "rgba(255,246,214,0.82)";
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, lr, 0, Math.PI * 2);
      ctx.fill();
    }
    const sill = projectPolygon(cam, quadOnFace(face, s0 - 0.06 / face.width, s1 + 0.06 / face.width, y0 - 0.06, y0 + 0.01));
    fillPolygon(ctx, sill, "rgba(122,74,36,0.3)");
  } else {
    const glassBase = mixRgb(b.palette.glassA, b.palette.glassB, 0.18 + r2 * 0.64 + clamp((floor / Math.max(1, b.floors)) * 0.16, 0, 0.16));
    const reflected = sunlitColor(glassBase, face.normal, haze, 0.16 + ndl * 0.08);
    fillPolygon(ctx, projGlass, css(reflected));
    const sW = s1 - s0;
    const hg = projectPolygon(cam, [
      pointOnFace(face, s0 + sW * 0.1, y1),
      pointOnFace(face, s0 + sW * 0.32, y1),
      pointOnFace(face, s0 + sW * 0.58, y0),
      pointOnFace(face, s0 + sW * 0.36, y0),
    ]);
    fillPolygon(ctx, hg, `rgba(255,240,216,${(0.06 + 0.12 * ndl).toFixed(3)})`);
    const hg2 = projectPolygon(cam, [
      pointOnFace(face, s0 + sW * 0.62, y1),
      pointOnFace(face, s0 + sW * 0.74, y1),
      pointOnFace(face, s0 + sW * 0.96, y0),
      pointOnFace(face, s0 + sW * 0.84, y0),
    ]);
    fillPolygon(ctx, hg2, `rgba(255,232,196,${(0.035 + 0.05 * ndl).toFixed(3)})`);
  }
  if (!glassStyle) {
    const mm = css(hazed(sunlitColor(frame, face.normal, haze, 0.05), haze), 0.9);
    mullion(ctx, cam, face, (s0 + s1) * 0.5, y0, y1, mm, 0.045);
    const midY = y0 + (y1 - y0) * 0.56;
    const p0 = projectPoint(cam, pointOnFace(face, s0, midY));
    const p1 = projectPoint(cam, pointOnFace(face, s1, midY));
    if (p0 && p1) {
      ctx.save();
      ctx.strokeStyle = mm;
      ctx.lineWidth = Math.max(0.8, (0.045 * cam.focal) / ((p0.depth + p1.depth) * 0.5));
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
      ctx.restore();
    }
  }
  const sillPts = projectPolygon(cam, quadOnFace(face, s0 - 0.075 / face.width, s1 + 0.075 / face.width, y0 - 0.14, y0 - 0.065));
  fillPolygon(ctx, sillPts, css(hazed(sunlitColor(b.palette.trim, face.normal, haze, 0.08), haze)));
}

export function drawBalcony(ctx: Ctx, cam: CameraState, b: Building, face: Face, s0: number, s1: number, y: number, haze: number): void {
  const out = 0.62;
  const n = face.normal;
  const p = (s: number, yy: number, depth: number): Vec3 => {
    const base = pointOnFace(face, s, yy);
    return [base[0] + n[0] * depth, yy, base[2] + n[2] * depth];
  };
  const topPts = [p(s0, y, 0), p(s1, y, 0), p(s1, y, out), p(s0, y, out)];
  fillPolygon(ctx, projectPolygon(cam, topPts), css(hazed(sunlitColor(b.palette.trim, [0, 1, 0], haze, 0.08), haze)));
  const frontPts = [p(s0, y - 0.16, out), p(s1, y - 0.16, out), p(s1, y, out), p(s0, y, out)];
  fillPolygon(ctx, projectPolygon(cam, frontPts), css(hazed(sunlitColor(scaleRgb(b.palette.trim, 0.82), n, haze, 0), haze)));
  const sideL = [p(s0, y - 0.16, 0), p(s0, y - 0.16, out), p(s0, y, out), p(s0, y, 0)];
  fillPolygon(ctx, projectPolygon(cam, sideL), css(hazed(sunlitColor(scaleRgb(b.palette.trim, 0.72), [-n[2], 0, n[0]], haze, 0), haze)));
  const rail = [p(s0, y, out), p(s1, y, out), p(s1, y + 0.56, out), p(s0, y + 0.56, out)];
  const rp = projectPolygon(cam, rail);
  fillPolygon(ctx, rp, `rgba(196,220,232,${(0.32 - haze * 0.12).toFixed(3)})`);
  ctx.save();
  ctx.strokeStyle = css(hazed(sunlitColor(b.palette.frame, n, haze, 0.1), haze), 0.85);
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  rp.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

export function drawShopfront(ctx: Ctx, cam: CameraState, b: Building, face: Face, haze: number): void {
  const shop = b.shop;
  if (!shop) return;
  const width = face.width;
  const margin = 0.6;
  const sL = margin / width;
  const sR = 1 - margin / width;
  const sW = sR - sL;
  const frameCol = css(hazed(sunlitColor(b.palette.frame, face.normal, haze, -0.02), haze));
  fillPolygon(ctx, projectPolygon(cam, quadOnFace(face, sL - 0.035 / width, sR + 0.035 / width, 0.22, 3.04)), frameCol);
  const panes = Math.max(3, Math.round(((sR - sL) * width) / 2.15));
  const gap = 0.05 / width;
  const paneW = (sW - gap * (panes + 1)) / panes;
  const doorPane = panes - 2;
  for (let i = 0; i < panes; i += 1) {
    const a = sL + gap + i * (paneW + gap);
    const c = a + paneW;
    const isDoor = i === doorPane;
    const y0 = isDoor ? 0.28 : 0.46;
    const y1 = 2.86;
    const top = mixRgb(shop.interior, [255, 244, 218], 0.3);
    const mid = shop.interior;
    const bot = mixRgb(shop.interior, shop.interiorAccent, 0.42);
    const pts = quadOnFace(face, a, c, y0, y1);
    const proj = projectPolygon(cam, pts);
    if (proj.length < 3) continue;
    const topP = projectPoint(cam, pointOnFace(face, (a + c) * 0.5, y1));
    const botP = projectPoint(cam, pointOnFace(face, (a + c) * 0.5, y0));
    if (topP && botP) {
      const g = ctx.createLinearGradient(topP.x, topP.y, botP.x, botP.y);
      g.addColorStop(0, css(hazed(scaleRgb(top, 0.88), haze * 0.7)));
      g.addColorStop(0.45, css(hazed(mid, haze * 0.7)));
      g.addColorStop(1, css(hazed(scaleRgb(bot, 0.82), haze * 0.72)));
      fillPolygon(ctx, proj, g);
    } else {
      fillPolygon(ctx, proj, css(hazed(mid, haze * 0.7)));
    }
    const wallBand = projectPolygon(cam, quadOnFace(face, a, c, 1.72, 1.82));
    fillPolygon(ctx, wallBand, `rgba(86,54,34,${(0.32 - haze * 0.15).toFixed(3)})`);
    const counter = projectPolygon(cam, quadOnFace(face, a, c, y0, 1.08));
    fillPolygon(ctx, counter, `rgba(70,44,28,${(0.46 - haze * 0.2).toFixed(3)})`);
    for (let k = 0; k < 2; k += 1) {
      const lamp = projectPoint(cam, pointOnFace(face, a + paneW * (0.34 + k * 0.34), 2.58));
      if (!lamp) continue;
      const lr = Math.max(1, (0.075 * cam.focal) / lamp.depth);
      const glow = ctx.createRadialGradient(lamp.x, lamp.y, 0, lamp.x, lamp.y, lr * 4.2);
      glow.addColorStop(0, "rgba(255,244,208,0.95)");
      glow.addColorStop(0.35, "rgba(255,206,124,0.45)");
      glow.addColorStop(1, "rgba(255,196,110,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, lr * 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,250,228,0.96)";
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, lr, 0, Math.PI * 2);
      ctx.fill();
    }
    const shelfX = a + paneW * 0.24;
    const items = 3 + Math.floor(hash(b.seed + i * 2.9) * 2);
    for (let k = 0; k < items; k += 1) {
      const ss = shelfX + (k / items) * paneW * 0.52;
      const hVar = 0.12 + hash(b.seed + i * 5.3 + k * 1.9) * 0.2;
      const it = projectPolygon(cam, quadOnFace(face, ss, ss + paneW * 0.08, 1.82, 1.82 + hVar));
      fillPolygon(ctx, it, `rgba(102,62,40,${(0.5 - haze * 0.25).toFixed(3)})`);
    }
    const refl = projectPolygon(cam, [
      pointOnFace(face, a + paneW * 0.12, y1),
      pointOnFace(face, a + paneW * 0.32, y1),
      pointOnFace(face, a + paneW * 0.62, y0),
      pointOnFace(face, a + paneW * 0.42, y0),
    ]);
    fillPolygon(ctx, refl, "rgba(255,244,220,0.09)");
    if (isDoor) {
      const dp = projectPoint(cam, pointOnFace(face, c - paneW * 0.16, 1.25));
      if (dp) {
        const dr = Math.max(1, (0.035 * cam.focal) / dp.depth);
        ctx.fillStyle = "rgba(240,222,186,0.92)";
        ctx.fillRect(dp.x - dr * 0.5, dp.y - dr * 3.2, dr, dr * 6.4);
      }
    }
  }
  const signY0 = 3.1;
  const signY1 = 3.86;
  const signBg = sunlitColor(shop.signBg, face.normal, haze, 0.02);
  const signPts = projectPolygon(cam, quadOnFace(face, sL, sR, signY0, signY1));
  fillPolygon(ctx, signPts, css(signBg));
  ctx.save();
  ctx.strokeStyle = css(hazed(mixRgb(shop.signFg, shop.signBg, 0.35), haze), 0.85);
  ctx.lineWidth = 2;
  ctx.beginPath();
  signPts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
  const tl = projectPoint(cam, pointOnFace(face, sL, signY1));
  const tr = projectPoint(cam, pointOnFace(face, sR, signY1));
  const bl = projectPoint(cam, pointOnFace(face, sL, signY0));
  if (tl && tr && bl) {
    drawAffineText(ctx, tl, tr, bl, (sR - sL) * width, signY1 - signY0, shop.name, 0.5, css(hazed(shop.signFg, haze * 0.6)), 0.5, 0.56, 700);
  }
  if (b.awning) {
    const awnL = sL + 0.01;
    const awnR = sR - 0.01;
    const slices = 9;
    const out = 1.02;
    const n = face.normal;
    const yyBack = 3.02;
    const yyFront = 2.6;
    const valance = 0.16;
    for (let k = 0; k < slices; k += 1) {
      const a = awnL + ((awnR - awnL) * k) / slices;
      const c = awnL + ((awnR - awnL) * (k + 1)) / slices;
      const backA = pointOnFace(face, a, yyBack);
      const backC = pointOnFace(face, c, yyBack);
      const frontA: Vec3 = [pointOnFace(face, a, yyFront)[0] + n[0] * out, yyFront, pointOnFace(face, a, yyFront)[2] + n[2] * out];
      const frontC: Vec3 = [pointOnFace(face, c, yyFront)[0] + n[0] * out, yyFront, pointOnFace(face, c, yyFront)[2] + n[2] * out];
      const base = k % 2 === 0 ? shop.awningA : shop.awningB;
      const col = sunlitColor(base, [n[0] * 0.3, 0.86, n[2] * 0.3], haze, 0.06);
      fillPolygon(ctx, projectPolygon(cam, [backA, backC, frontC, frontA]), css(col));
      const downA: Vec3 = [frontA[0], yyFront - valance, frontA[2]];
      const downC: Vec3 = [frontC[0], yyFront - valance, frontC[2]];
      fillPolygon(ctx, projectPolygon(cam, [downA, downC, frontC, frontA]), css(hazed(scaleRgb(base, 0.82), haze)));
    }
    const shadowY0 = 2.52;
    const shadowY1 = 2.98;
    fillPolygon(ctx, projectPolygon(cam, quadOnFace(face, awnL, awnR, shadowY0, shadowY1)), "rgba(32,26,24,0.16)");
  }
  return;
}

export function drawSideDetails(ctx: Ctx, cam: CameraState, b: Building, face: Face, haze: number): void {
  const width = face.width;
  const margin = 0.55;
  const bays = Math.max(2, Math.round(width / 2.2));
  const usable = width - margin * 2;
  const bayW = usable / bays;
  const winW = bayW * 0.56;
  for (let floor = 0; floor < b.floors; floor += 1) {
    for (let bay = 0; bay < bays; bay += 1) {
      const cx = margin + bayW * (bay + 0.5);
      const s0 = (cx - winW * 0.5) / width;
      const s1 = (cx + winW * 0.5) / width;
      const y0 = 1.2 + floor * b.floorH + b.floorH * 0.2;
      const y1 = y0 + b.floorH * 0.56;
      drawWindow(ctx, cam, b, face, s0, s1, y0, y1, floor + 2, bay + 3, haze, 0.2, false);
    }
  }
  const groundGlass = [pointOnFace(face, margin / width, 0.45), pointOnFace(face, 1 - margin / width, 0.45), pointOnFace(face, 1 - margin / width, 2.9), pointOnFace(face, margin / width, 2.9)];
  fillPolygon(ctx, projectPolygon(cam, groundGlass), css(hazed(mixRgb(b.palette.glassA, [54, 48, 44], 0.55), haze * 0.8), 0.82));
  const frame = css(hazed(sunlitColor(b.palette.frame, face.normal, haze, 0), haze), 0.9);
  mullion(ctx, cam, face, 0.5, 0.45, 2.9, frame, 0.08);
  const band = projectPolygon(cam, quadOnFace(face, 0, 1, 3.05, 3.24));
  fillPolygon(ctx, band, css(hazed(sunlitColor(b.palette.trim, face.normal, haze, 0.04), haze)));
  if (hash(b.seed + 4.2) > 0.58) {
    const sA = 0.24;
    const sB = 0.76;
    const yA = b.groundH + b.floorH * 0.9;
    const yB = yA + b.floorH * 1.7;
    const poster = projectPolygon(cam, quadOnFace(face, sA, sB, yA, yB));
    fillPolygon(ctx, poster, css(hazed(mixRgb(b.palette.accent, b.palette.trim, 0.25), haze * 0.9), 0.78));
    const stripe = projectPolygon(cam, quadOnFace(face, sA + 0.08, sB - 0.08, yA + 0.5, yA + 0.68));
    fillPolygon(ctx, stripe, css(hazed(b.palette.trim, haze), 0.55));
  }
  return;
}

export function facadeTextColor(shopFg: Rgb, haze: number): string {
  return css(hazed(shopFg, haze * 0.6));
}

export function warmGlow(color: Rgb, strength: number): Rgb {
  return mixRgb(color, SUN_COLOR, strength);
}

export function windowCountFor(b: Building): number {
  return b.floors * b.bays;
}
