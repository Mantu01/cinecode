import type { CameraState, Ctx, Rgb, Vec3 } from "../engine/math.ts";
import {
  TAU,
  cameraDepth,
  css,
  fillPolygon,
  hash,
  hazeForDistance,
  mixRgb,
  projectPoint,
  projectPolygon,
  sunlitColor,
} from "../engine/math.ts";
import { drawBox3d, drawLine3d } from "../engine/draw3d.ts";
import type { Renderable } from "../engine/renderable.ts";
import {
  BENCHES,
  BOLLARDS,
  BUS_SHELTER,
  CAFE_SETS,
  LAMPS,
  TRAFFIC_SIGNAL_FAR,
  TRAFFIC_SIGNAL_NEAR,
  type CafeSetSpec,
  type LampSpec,
} from "./furniture-layout.ts";
import { drawAffineText } from "./building-parts.ts";

const STEEL: Rgb = [52, 57, 66];

function drawLamp(ctx: Ctx, cam: CameraState, lamp: LampSpec, time: number): void {
  const dist = Math.hypot(lamp.x - cam.pos[0], 3.2 - cam.pos[1], lamp.z - cam.pos[2]);
  const haze = hazeForDistance(dist);
  const roadDir = -lamp.side;
  drawBox3d(ctx, cam, { center: [lamp.x, 0.22, lamp.z], size: [0.34, 0.44, 0.34], color: [74, 78, 84] });
  const steelCol = css(sunlitColor(STEEL, [0.4, 0.5, 0.7], haze, 0.05));
  drawLine3d(ctx, cam, [lamp.x, 0.4, lamp.z], [lamp.x, 3.0, lamp.z], steelCol, 0.17);
  drawLine3d(ctx, cam, [lamp.x, 3.0, lamp.z], [lamp.x, 6.32, lamp.z], steelCol, 0.115);
  drawLine3d(ctx, cam, [lamp.x - 0.045, 0.45, lamp.z + 0.03], [lamp.x - 0.03, 6.28, lamp.z + 0.04], "rgba(164,172,182,0.35)", 0.035);
  drawLine3d(ctx, cam, [lamp.x, 6.3, lamp.z], [lamp.x, 6.72, lamp.z + roadDir * 0.52], steelCol, 0.09);
  drawLine3d(ctx, cam, [lamp.x, 6.72, lamp.z + roadDir * 0.52], [lamp.x, 6.78, lamp.z + roadDir * 1.5], steelCol, 0.075);
  drawBox3d(ctx, cam, { center: [lamp.x, 6.76, lamp.z + roadDir * 1.58], size: [0.24, 0.09, 0.62], color: [46, 50, 58], yaw: 0 });
  const lampPos: Vec3 = [lamp.x, 6.69, lamp.z + roadDir * 1.6];
  const lp = projectPoint(cam, lampPos);
  if (lp) {
    const glowR = Math.max(10, (1.5 * cam.focal) / lp.depth);
    const glow = ctx.createRadialGradient(lp.x, lp.y, 1, lp.x, lp.y, glowR);
    glow.addColorStop(0, "rgba(255,248,220,0.98)");
    glow.addColorStop(0.14, "rgba(255,220,150,0.76)");
    glow.addColorStop(0.42, "rgba(255,196,112,0.25)");
    glow.addColorStop(1, "rgba(255,186,96,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(lp.x, lp.y, glowR, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(255,246,216,0.98)";
    ctx.beginPath();
    ctx.ellipse(lp.x, lp.y, Math.max(2, (0.16 * cam.focal) / lp.depth), Math.max(1, (0.055 * cam.focal) / lp.depth), 0, 0, TAU);
    ctx.fill();
  }
  if (lamp.banner) {
    const base = hash(lamp.seed * 1.3) > 0.5 ? ([38, 88, 82] as Rgb) : ([166, 82, 58] as Rgb);
    const zA = lamp.z + roadDir * 0.16;
    const zB = lamp.z + roadDir * 0.78;
    const x = lamp.x + 0.12;
    const quad: Vec3[] = [
      [x, 4.32, Math.min(zA, zB)],
      [x, 4.32, Math.max(zA, zB)],
      [x, 5.66, Math.max(zA, zB)],
      [x, 5.66, Math.min(zA, zB)],
    ];
    const col = sunlitColor(base, [0.7, 0.2, 0.3], haze, 0.04);
    fillPolygon(ctx, projectPolygon(cam, quad), css(col));
    const inner: Vec3[] = [
      [x + 0.005, 4.56, Math.min(zA, zB) + 0.08],
      [x + 0.005, 4.56, Math.max(zA, zB) - 0.08],
      [x + 0.005, 5.36, Math.max(zA, zB) - 0.08],
      [x + 0.005, 5.36, Math.min(zA, zB) + 0.08],
    ];
    fillPolygon(ctx, projectPolygon(cam, inner), "rgba(246,236,212,0.85)");
    const dot = projectPoint(cam, [x + 0.008, 5.0, (zA + zB) * 0.5]);
    if (dot) {
      ctx.fillStyle = css(base);
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, Math.max(1.2, (0.11 * cam.focal) / dot.depth), 0, TAU);
      ctx.fill();
    }
  }
  return;
}

function drawBench(ctx: Ctx, cam: CameraState, bench: { x: number; z: number; yaw: number; seed: number }): void {
  const facing = bench.yaw === 0 ? 1 : -1;
  const wood: Rgb = [154, 102, 62];
  for (const dz of [-0.19, 0, 0.19]) {
    drawBox3d(ctx, cam, { center: [bench.x, 0.47, bench.z + dz], size: [1.78, 0.07, 0.13], color: mixRgb(wood, [90, 58, 38], hash(bench.seed + dz) * 0.4) });
  }
  for (let k = 0; k < 3; k += 1) {
    drawBox3d(ctx, cam, {
      center: [bench.x, 0.7 + k * 0.15, bench.z - facing * 0.27],
      size: [1.78, 0.11, 0.055],
      color: mixRgb(wood, [94, 60, 38], 0.15 + k * 0.12),
    });
  }
  for (const sx of [-0.72, 0.72]) {
    drawBox3d(ctx, cam, { center: [bench.x + sx, 0.23, bench.z], size: [0.07, 0.46, 0.5], color: STEEL });
    drawBox3d(ctx, cam, { center: [bench.x + sx, 0.66, bench.z + 0.02], size: [0.075, 0.055, 0.62], color: STEEL });
    drawBox3d(ctx, cam, { center: [bench.x + sx, 0.72, bench.z - facing * 0.27], size: [0.065, 0.6, 0.065], color: STEEL });
  }
  return;
}

function drawCafeChair(ctx: Ctx, cam: CameraState, cx: number, cz: number, ux: number, uz: number, haze: number): void {
  const wood: Rgb = [118, 86, 62];
  drawBox3d(ctx, cam, { center: [cx, 0.45, cz], size: [0.42, 0.055, 0.42], color: wood, yaw: Math.atan2(ux, uz) });
  drawBox3d(ctx, cam, {
    center: [cx + ux * 0.21, 0.69, cz + uz * 0.21],
    size: [0.42, 0.44, 0.05],
    yaw: Math.atan2(ux, uz),
    color: mixRgb(wood, [74, 52, 38], 0.22),
  });
  const legCol = css(sunlitColor([46, 48, 54], [0.4, 0.6, 0.4], haze, 0.02));
  for (const ox of [-0.17, 0.17]) {
    for (const oz of [-0.17, 0.17]) {
      drawLine3d(ctx, cam, [cx + ox, 0.02, cz + oz], [cx + ox * 0.92, 0.44, cz + oz * 0.92], legCol, 0.032);
    }
  }
}

function drawCafeSet(ctx: Ctx, cam: CameraState, set: CafeSetSpec): void {
  const haze = hazeForDistance(Math.hypot(set.x - cam.pos[0], 1.2 - cam.pos[1], set.z - cam.pos[2]));
  const metal = css(sunlitColor([56, 58, 64], [0.5, 0.4, 0.5], haze, 0.04));
  drawLine3d(ctx, cam, [set.x, 0.04, set.z], [set.x, 0.74, set.z], metal, 0.075);
  const baseDisc: Vec3[] = [];
  const topDisc: Vec3[] = [];
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * TAU;
    baseDisc.push([set.x + Math.cos(a) * 0.3, 0.025, set.z + Math.sin(a) * 0.3]);
    topDisc.push([set.x + Math.cos(a) * 0.43, 0.76, set.z + Math.sin(a) * 0.43]);
  }
  fillPolygon(ctx, projectPolygon(cam, baseDisc), css(sunlitColor([64, 66, 70], [0, 1, 0], haze, 0)));
  fillPolygon(ctx, projectPolygon(cam, topDisc), css(sunlitColor([218, 202, 180], [0, 1, 0], haze, 0.07)));
  ctx.save();
  ctx.strokeStyle = "rgba(86,66,48,0.55)";
  ctx.lineWidth = 2;
  const tp = projectPolygon(cam, topDisc);
  if (tp.length >= 3) {
    ctx.beginPath();
    tp.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
  const chairs: Array<[number, number]> = [
    [0.76, 0.2],
    [-0.76, 0.24],
    [0.06, -0.78],
  ];
  for (const [ox, oz] of chairs) {
    const cx = set.x + ox;
    const cz = set.z + oz;
    const len = Math.hypot(ox, oz) || 1;
    drawCafeChair(ctx, cam, cx, cz, ox / len, oz / len, haze);
  }
  drawLine3d(ctx, cam, [set.x, 0.76, set.z], [set.x, 2.72, set.z], metal, 0.048);
  const apex: Vec3 = [set.x, 2.76, set.z];
  const ring: Vec3[] = [];
  const segs = 10;
  for (let i = 0; i < segs; i += 1) {
    const a = (i / segs) * TAU + 0.2;
    ring.push([set.x + Math.cos(a) * 1.32, 2.26, set.z + Math.sin(a) * 1.32]);
  }
  const tris: Array<{ depth: number; pts: Vec3[]; col: Rgb }> = [];
  for (let i = 0; i < segs; i += 1) {
    const a = ring[i]!;
    const b = ring[(i + 1) % segs]!;
    const cx = (a[0] + b[0] + apex[0]) / 3;
    const cz = (a[2] + b[2] + apex[2]) / 3;
    const depth = cameraDepth(cam, [cx, 2.4, cz]);
    const base = i % 2 === 0 ? hexColor(set.umbrellaA) : hexColor(set.umbrellaB);
    const col = sunlitColor(base, [-Math.cos(((i + 0.5) / segs) * TAU) * 0.5, 0.8, -Math.sin(((i + 0.5) / segs) * TAU) * 0.5], haze, 0.08);
    tris.push({ depth, pts: [apex, a, b], col });
  }
  tris.sort((a, b) => b.depth - a.depth);
  for (const tri of tris) fillPolygon(ctx, projectPolygon(cam, tri.pts), css(tri.col));
  const finial = projectPoint(cam, [set.x, 2.82, set.z]);
  if (finial) {
    ctx.fillStyle = metal;
    ctx.beginPath();
    ctx.arc(finial.x, finial.y, Math.max(1.5, (0.055 * cam.focal) / finial.depth), 0, TAU);
    ctx.fill();
  }
}

function hexColor(hex: string): Rgb {
  const s = hex.replace("#", "");
  return [Number.parseInt(s.slice(0, 2), 16), Number.parseInt(s.slice(2, 4), 16), Number.parseInt(s.slice(4, 6), 16)];
}

function drawBusShelter(ctx: Ctx, cam: CameraState): void {
  const s = BUS_SHELTER;
  const x0 = s.x - s.length * 0.5;
  const x1 = s.x + s.length * 0.5;
  const zw = s.z;
  const haze = hazeForDistance(Math.hypot(s.x - cam.pos[0], 1.5 - cam.pos[1], s.z - cam.pos[2]));
  const steel = css(sunlitColor([48, 54, 62], [0.4, 0.5, 0.6], haze, 0.03));
  for (const px of [x0 + 0.12, x1 - 0.12]) {
    for (const pz of [zw - 0.78, zw + 0.78]) {
      drawLine3d(ctx, cam, [px, 0.02, pz], [px, 2.68, pz], steel, 0.085);
    }
  }
  drawBox3d(ctx, cam, { center: [s.x, 2.72, zw], size: [s.length + 0.28, 0.11, 1.86], color: [58, 64, 74], topColor: [88, 96, 108] });
  const backGlass: Vec3[] = [
    [x0 + 0.15, 0.32, zw + 0.8],
    [x1 - 0.15, 0.32, zw + 0.8],
    [x1 - 0.15, 2.6, zw + 0.8],
    [x0 + 0.15, 2.6, zw + 0.8],
  ];
  fillPolygon(ctx, projectPolygon(cam, backGlass), "rgba(168,202,216,0.28)");
  for (let k = 0; k <= 4; k += 1) {
    const px = x0 + 0.15 + ((x1 - x0 - 0.3) * k) / 4;
    drawLine3d(ctx, cam, [px, 0.32, zw + 0.8], [px, 2.6, zw + 0.8], "rgba(40,46,54,0.85)", 0.055);
  }
  const sideGlass: Vec3[] = [
    [x0 + 0.1, 0.32, zw - 0.74],
    [x0 + 0.1, 0.32, zw + 0.78],
    [x0 + 0.1, 2.6, zw + 0.78],
    [x0 + 0.1, 2.6, zw - 0.74],
  ];
  fillPolygon(ctx, projectPolygon(cam, sideGlass), "rgba(176,208,220,0.24)");
  const adX0 = x1 - 1.42;
  const adX1 = x1 - 0.18;
  const adZ = zw - 0.72;
  const adY0 = 0.62;
  const adY1 = 2.42;
  const fr: Vec3[] = [
    [adX0 - 0.07, adY0 - 0.07, adZ],
    [adX1 + 0.07, adY0 - 0.07, adZ],
    [adX1 + 0.07, adY1 + 0.07, adZ],
    [adX0 - 0.07, adY1 + 0.07, adZ],
  ];
  fillPolygon(ctx, projectPolygon(cam, fr), css(sunlitColor([44, 46, 52], [0, 0, -1], haze, 0)));
  const tl = projectPoint(cam, [adX1, adY1, adZ]);
  const tr = projectPoint(cam, [adX0, adY1, adZ]);
  const bl = projectPoint(cam, [adX1, adY0, adZ]);
  const br = projectPoint(cam, [adX0, adY0, adZ]);
  if (tl && tr && bl && br) {
    const g = ctx.createLinearGradient(tl.x, tl.y, br.x, br.y);
    g.addColorStop(0, "#1c3a58");
    g.addColorStop(0.55, "#c66e54");
    g.addColorStop(1, "#f0b66e");
    fillPolygon(ctx, [tl, tr, br, bl], g);
    drawAffineText(ctx, tl, tr, bl, adX1 - adX0, adY1 - adY0, "CITY LIGHTS", 0.15, "#f8edd6", 0.5, 0.34, 800);
    drawAffineText(ctx, tl, tr, bl, adX1 - adX0, adY1 - adY0, "NIGHT MARKET", 0.07, "rgba(248,237,214,0.9)", 0.5, 0.48, 600);
    const disc = projectPoint(cam, [(adX0 + adX1) * 0.5, adY0 + (adY1 - adY0) * 0.72, adZ]);
    if (disc) {
      ctx.fillStyle = "rgba(255,236,190,0.85)";
      ctx.beginPath();
      ctx.arc(disc.x, disc.y, (0.26 * cam.focal) / disc.depth, 0, TAU);
      ctx.fill();
    }
  }
  drawBox3d(ctx, cam, { center: [s.x - 0.55, 0.5, zw + 0.42], size: [2.1, 0.08, 0.42], color: [122, 86, 58] });
  for (const px of [s.x - 1.4, s.x + 0.3]) {
    drawLine3d(ctx, cam, [px, 0.02, zw + 0.42], [px, 0.48, zw + 0.42], steel, 0.055);
  }
  drawLine3d(ctx, cam, [x0 + 0.1, 2.42, zw - 0.74], [x0 + 0.1, 2.42, zw + 0.78], steel, 0.055);
  return;
}

function drawSignalHead(ctx: Ctx, cam: CameraState, head: Vec3, lit: "red" | "amber" | "green", haze: number): void {
  drawBox3d(ctx, cam, { center: head, size: [0.34, 1.02, 0.36], color: [30, 32, 36] });
  for (const side of [-1, 1]) {
    const facePos: Vec3 = [head[0] + side * 0.185, head[1], head[2]];
    const toCam: Vec3 = [cam.pos[0] - facePos[0], cam.pos[1] - facePos[1], cam.pos[2] - facePos[2]];
    if (toCam[0] * side <= 0) continue;
    const p = projectPoint(cam, facePos);
    if (!p) continue;
    const colors: Array<["red" | "amber" | "green", number, string, string]> = [
      ["red", 0.31, "rgba(255,86,66,0.98)", "rgba(84,26,24,0.9)"],
      ["amber", 0, "rgba(255,196,86,0.98)", "rgba(86,66,26,0.9)"],
      ["green", -0.31, "rgba(108,238,150,0.98)", "rgba(24,78,48,0.9)"],
    ];
    for (const [name, dy, on, off] of colors) {
      const lp = projectPoint(cam, [facePos[0], head[1] + dy, facePos[2]]);
      if (!lp) continue;
      const rad = Math.max(1.5, (0.105 * cam.focal) / lp.depth);
      if (lit === name) {
        const glow = ctx.createRadialGradient(lp.x, lp.y, 0, lp.x, lp.y, rad * 4.2);
        glow.addColorStop(0, name === "green" ? "rgba(140,255,180,0.75)" : name === "red" ? "rgba(255,110,86,0.75)" : "rgba(255,206,110,0.75)");
        glow.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(lp.x, lp.y, rad * 4.2, 0, TAU);
        ctx.fill();
        ctx.fillStyle = on;
      } else {
        ctx.fillStyle = off;
      }
      ctx.beginPath();
      ctx.arc(lp.x, lp.y, rad, 0, TAU);
      ctx.fill();
    }
  }
  void haze;
}

function drawTrafficSignal(ctx: Ctx, cam: CameraState, sig: { x: number; z: number }, armDir: number, lit: "red" | "amber" | "green"): void {
  const dist = Math.hypot(sig.x - cam.pos[0], 2 - cam.pos[1], sig.z - cam.pos[2]);
  if (dist > 44) return;
  const haze = hazeForDistance(dist);
  const steel = css(sunlitColor([46, 51, 60], [0.4, 0.5, 0.6], haze, 0.02));
  drawBox3d(ctx, cam, { center: [sig.x, 0.25, sig.z], size: [0.32, 0.5, 0.32], color: [66, 70, 78] });
  drawLine3d(ctx, cam, [sig.x, 0.3, sig.z], [sig.x, 3.72, sig.z], steel, 0.14);
  drawLine3d(ctx, cam, [sig.x, 3.56, sig.z], [sig.x, 3.56, sig.z + armDir * 2.3], steel, 0.085);
  drawLine3d(ctx, cam, [sig.x, 3.2, sig.z], [sig.x + 0.02, 3.56, sig.z + armDir * 0.7], steel, 0.05);
  drawSignalHead(ctx, cam, [sig.x, 3.02, sig.z + armDir * 2.16], lit, haze);
  drawBox3d(ctx, cam, { center: [sig.x + 0.02, 2.32, sig.z + armDir * 0.24], size: [0.3, 0.4, 0.26], color: [34, 36, 40] });
  const ped = projectPoint(cam, [sig.x + 0.17, 2.32, sig.z + armDir * 0.24]);
  if (ped) {
    const r = Math.max(1.5, (0.06 * cam.focal) / ped.depth);
    const glow = ctx.createRadialGradient(ped.x, ped.y, 0, ped.x, ped.y, r * 3.4);
    glow.addColorStop(0, "rgba(255,150,84,0.65)");
    glow.addColorStop(1, "rgba(255,150,84,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(ped.x, ped.y, r * 3.4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(255,176,96,0.96)";
    ctx.beginPath();
    ctx.arc(ped.x, ped.y - r * 1.2, r * 0.8, 0, TAU);
    ctx.fill();
    ctx.fillRect(ped.x - r * 0.55, ped.y - r * 0.3, r * 1.1, r * 1.8);
  }
  return;
}

function drawBollard(ctx: Ctx, cam: CameraState, p: Vec3, haze: number): void {
  const base: Vec3 = [p[0], 0, p[2]];
  drawLine3d(ctx, cam, base, [p[0], 0.96, p[2]], css(sunlitColor([62, 68, 78], [0.4, 0.5, 0.6], haze, 0.04)), 0.14);
  drawLine3d(ctx, cam, [p[0], 0.76, p[2]], [p[0], 0.88, p[2]], "rgba(244,226,168,0.92)", 0.16);
  const cap = projectPoint(cam, [p[0], 0.98, p[2]]);
  if (cap) {
    ctx.fillStyle = css(sunlitColor([164, 170, 178], [0, 1, 0], haze, 0.05));
    ctx.beginPath();
    ctx.arc(cap.x, cap.y, Math.max(1, (0.075 * cam.focal) / cap.depth), 0, TAU);
    ctx.fill();
  }
}

export function getStreetRenderables(ctx: Ctx, cam: CameraState, time: number): Renderable[] {
  void time;
  const out: Renderable[] = [];
  for (const lamp of LAMPS) {
    const d = Math.hypot(lamp.x - cam.pos[0], lamp.z - cam.pos[2]);
    if (d > 58) continue;
    const depth = cameraDepth(cam, [lamp.x, 3.4, lamp.z]);
    if (depth < 0.5) continue;
    out.push({ depth, kind: "lamp", draw: () => drawLamp(ctx, cam, lamp, time) });
  }
  for (const bench of BENCHES) {
    const d = Math.hypot(bench.x - cam.pos[0], bench.z - cam.pos[2]);
    if (d > 46) continue;
    const depth = cameraDepth(cam, [bench.x, 0.6, bench.z]);
    if (depth < 0.4) continue;
    out.push({ depth, kind: "bench", draw: () => drawBench(ctx, cam, bench) });
  }
  for (const set of CAFE_SETS) {
    const d = Math.hypot(set.x - cam.pos[0], set.z - cam.pos[2]);
    if (d > 44) continue;
    const depth = cameraDepth(cam, [set.x, 1.4, set.z]);
    if (depth < 0.4) continue;
    out.push({ depth, kind: "cafe", draw: () => drawCafeSet(ctx, cam, set) });
  }
  const busD = Math.hypot(BUS_SHELTER.x - cam.pos[0], BUS_SHELTER.z - cam.pos[2]);
  if (busD < 54) {
    out.push({ depth: cameraDepth(cam, [BUS_SHELTER.x, 1.5, BUS_SHELTER.z]), kind: "bus", draw: () => drawBusShelter(ctx, cam) });
  }
  const sigNearD = Math.hypot(TRAFFIC_SIGNAL_NEAR.x - cam.pos[0], TRAFFIC_SIGNAL_NEAR.z - cam.pos[2]);
  if (sigNearD < 46) {
    const depth = cameraDepth(cam, [TRAFFIC_SIGNAL_NEAR.x, 2.2, TRAFFIC_SIGNAL_NEAR.z]);
    if (depth > 0.4) out.push({ depth, kind: "signal", draw: () => drawTrafficSignal(ctx, cam, TRAFFIC_SIGNAL_NEAR, 1, "green") });
  }
  const sigFarD = Math.hypot(TRAFFIC_SIGNAL_FAR.x - cam.pos[0], TRAFFIC_SIGNAL_FAR.z - cam.pos[2]);
  if (sigFarD < 48) {
    const depth = cameraDepth(cam, [TRAFFIC_SIGNAL_FAR.x, 2.2, TRAFFIC_SIGNAL_FAR.z]);
    if (depth > 0.4) out.push({ depth, kind: "signal", draw: () => drawTrafficSignal(ctx, cam, TRAFFIC_SIGNAL_FAR, -1, "green") });
  }
  for (const b of BOLLARDS) {
    const d = Math.hypot(b[0] - cam.pos[0], b[2] - cam.pos[2]);
    if (d > 30) continue;
    const depth = cameraDepth(cam, [b[0], 0.5, b[2]]);
    if (depth < 0.4) continue;
    const haze = hazeForDistance(d);
    out.push({ depth, kind: "bollard", draw: () => drawBollard(ctx, cam, b, haze) });
  }
  return out;
}
