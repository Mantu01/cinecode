import type { CameraState, Ctx, Rgb, Vec3 } from "../engine/math.ts";
import {
  SUN_DIR,
  TAU,
  cameraDepth,
  clamp,
  css,
  fillPolygon,
  hash,
  hazeForDistance,
  mixRgb,
  projectPoint,
  projectPolygon,
  smoothstep,
  sunlitColor,
} from "../engine/math.ts";
import { drawBox3d, drawLine3d } from "../engine/draw3d.ts";
import type { Renderable } from "../engine/renderable.ts";
import { BOY_SPEED, BOY_START_X, boyXAt } from "../engine/motion.ts";
import { PIGEON_HOME, PLANTERS, TREES, type TreeSpec } from "./furniture-layout.ts";

const FOLIAGE_DARK: Rgb = [38, 72, 52];
const FOLIAGE_MID: Rgb = [78, 120, 66];
const FOLIAGE_LIGHT: Rgb = [142, 164, 88];
const FOLIAGE_GOLD: Rgb = [214, 186, 108];

function foliageColor(r: number, sunAlign: number, haze: number): Rgb {
  let base = r < 0.34 ? mixRgb(FOLIAGE_DARK, FOLIAGE_MID, r / 0.34) : mixRgb(FOLIAGE_MID, FOLIAGE_LIGHT, (r - 0.34) / 0.66);
  const warm = clamp(sunAlign, 0, 1) * 0.45;
  base = mixRgb(base, FOLIAGE_GOLD, warm + (r > 0.86 ? 0.22 : 0));
  return mixRgb(base, [244, 206, 164], haze);
}

interface Blob {
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly r: number;
  readonly rnd: number;
  readonly phase: number;
  readonly depth: number;
  readonly screen: { x: number; y: number; depth: number };
}

function drawTree(ctx: Ctx, cam: CameraState, tree: TreeSpec, time: number): void {
  const scale = tree.scale;
  const pit: Vec3[] = [
    [tree.x - 0.62, 0.012, tree.z - 0.62],
    [tree.x + 0.62, 0.012, tree.z - 0.62],
    [tree.x + 0.62, 0.012, tree.z + 0.62],
    [tree.x - 0.62, 0.012, tree.z + 0.62],
  ];
  fillPolygon(ctx, projectPolygon(cam, pit), "rgba(64,52,42,0.96)");
  const grate: Vec3[] = [
    [tree.x - 0.5, 0.014, tree.z - 0.5],
    [tree.x + 0.5, 0.014, tree.z - 0.5],
    [tree.x + 0.5, 0.014, tree.z + 0.5],
    [tree.x - 0.5, 0.014, tree.z + 0.5],
  ];
  ctx.save();
  fillPolygon(ctx, projectPolygon(cam, grate), "rgba(50,44,40,0.88)");
  ctx.strokeStyle = "rgba(136,124,108,0.5)";
  ctx.lineWidth = 1.5;
  for (let k = -2; k <= 2; k += 1) {
    const off = k * 0.19;
    const a = projectPoint(cam, [tree.x + off, 0.015, tree.z - 0.48]);
    const b = projectPoint(cam, [tree.x + off, 0.015, tree.z + 0.48]);
    if (!a || !b) continue;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();

  const trunkTop: Vec3 = [tree.x - 0.06 * scale, 3.15 * scale, tree.z + 0.03 * scale];
  drawLine3d(ctx, cam, [tree.x, 0.02, tree.z], [tree.x + 0.04 * scale, 1.6 * scale, tree.z], "rgba(54,38,28,0.98)", 0.34 * scale);
  drawLine3d(ctx, cam, [tree.x + 0.04 * scale, 1.6 * scale, tree.z], trunkTop, "rgba(58,42,30,0.98)", 0.25 * scale);
  drawLine3d(ctx, cam, [tree.x - 0.03, 1.58 * scale, tree.z + 0.03], [trunkTop[0] - 0.05, trunkTop[1] - 0.04, trunkTop[2] + 0.02], "rgba(146,106,72,0.8)", 0.07 * scale);

  const canopy: Vec3 = [tree.x, 5.05 * scale, tree.z];
  const branchTargets: Vec3[] = [
    [tree.x + 1.05 * scale, 5.35 * scale, tree.z + 0.55 * scale],
    [tree.x - 1.0 * scale, 5.2 * scale, tree.z - 0.45 * scale],
    [tree.x + 0.25 * scale, 5.8 * scale, tree.z - 0.85 * scale],
    [tree.x - 0.35 * scale, 5.0 * scale, tree.z + 0.95 * scale],
  ];
  branchTargets.forEach((t, i) => {
    const sway = 0.05 * Math.sin(time * 1.2 + tree.seed + i);
    drawLine3d(ctx, cam, trunkTop, [t[0] + sway, t[1], t[2] + sway * 0.6], "rgba(62,44,32,0.95)", 0.12 * scale);
  });

  const blobs: Blob[] = [];
  const count = 26;
  for (let i = 0; i < count; i += 1) {
    const phase = tree.seed * 0.13 + i * 0.71;
    const u = hash(tree.seed + i * 3.17) * 2 - 1;
    const th = i * 2.39996 + tree.seed * 0.7;
    const ring = Math.sqrt(Math.max(0, 1 - u * u));
    const dx = Math.cos(th) * ring * 1.78 * scale + (hash(tree.seed + i * 5.1) - 0.5) * 0.4;
    const dz = Math.sin(th) * ring * 1.52 * scale + (hash(tree.seed + i * 6.3) - 0.5) * 0.35;
    const dy = u * 1.08 * scale + (hash(tree.seed + i * 8.7) - 0.5) * 0.3;
    const r = (0.56 + hash(tree.seed + i * 7.73 + 1.4) * 0.52) * scale;
    const swayX = Math.sin(time * 1.08 + phase) * 0.075 + Math.sin(time * 0.6 + phase * 0.5) * 0.035;
    const swayZ = Math.cos(time * 0.94 + phase) * 0.055;
    const swayY = Math.sin(time * 1.4 + phase) * 0.03;
    const world: Vec3 = [canopy[0] + dx + swayX, canopy[1] + dy + swayY, canopy[2] + dz + swayZ];
    const sp = projectPoint(cam, world);
    if (!sp || sp.depth < 0.35) continue;
    blobs.push({ dx, dy, dz, r, rnd: hash(tree.seed + i * 11.9), phase, depth: sp.depth, screen: { x: sp.x, y: sp.y, depth: sp.depth } });
  }
  blobs.sort((a, b) => b.depth - a.depth);
  const cCenter = projectPoint(cam, canopy);
  const cSun = projectPoint(cam, [canopy[0] + SUN_DIR[0] * 3, canopy[1] + SUN_DIR[1] * 3, canopy[2] + SUN_DIR[2] * 3]);
  let sx = -0.72;
  let sy = -0.69;
  if (cCenter && cSun) {
    const lx = cSun.x - cCenter.x;
    const ly = cSun.y - cCenter.y;
    const len = Math.hypot(lx, ly) || 1;
    sx = lx / len;
    sy = ly / len;
  }
  for (const blob of blobs) {
    const p = blob.screen;
    const rad = (blob.r * cam.focal) / p.depth;
    if (rad < 0.5) continue;
    if (p.x < -rad * 1.5 || p.x > cam.width + rad * 1.5 || p.y < -rad * 1.5 || p.y > cam.height + rad * 1.5) continue;
    const dist = p.depth;
    const haze = hazeForDistance(dist);
    const sunAlign = clamp((blob.dx * SUN_DIR[0] + blob.dy * SUN_DIR[1] + blob.dz * SUN_DIR[2]) / (2.2 * scale) + 0.35, 0, 1);
    const col = foliageColor(blob.rnd, sunAlign, haze);
    ctx.fillStyle = css(col, 0.98);
    ctx.beginPath();
    ctx.arc(p.x, p.y, rad, 0, TAU);
    ctx.fill();
    const shadeCol = foliageColor(Math.max(0, blob.rnd - 0.35), 0, haze);
    ctx.fillStyle = css(shadeCol, 0.55);
    ctx.beginPath();
    ctx.arc(p.x - sx * rad * 0.32, p.y - sy * rad * 0.32, rad * 0.72, 0, TAU);
    ctx.fill();
    const hiCol = foliageColor(Math.min(0.92, blob.rnd + 0.25), Math.min(1, sunAlign + 0.35), haze);
    ctx.fillStyle = css(hiCol, 0.78);
    ctx.beginPath();
    ctx.arc(p.x + sx * rad * 0.3, p.y + sy * rad * 0.3, rad * 0.52, 0, TAU);
    ctx.fill();
    for (let k = 0; k < 3; k += 1) {
      const a = hash(blob.rnd * 7.1 + k * 2.3) * TAU;
      const rr = rad * (0.15 + hash(blob.rnd * 3.7 + k) * 0.42);
      const lx = p.x + Math.cos(a) * rr;
      const ly = p.y + Math.sin(a) * rr;
      ctx.fillStyle = css(foliageColor(Math.min(0.96, blob.rnd + 0.32 + k * 0.06), sunAlign + 0.2, haze), 0.6);
      ctx.beginPath();
      ctx.ellipse(lx, ly, rad * 0.2, rad * 0.095, a + 0.7, 0, TAU);
      ctx.fill();
    }
  }
  return;
}

interface PigeonDraw {
  readonly x: number;
  readonly z: number;
  readonly seed: number;
  readonly startleTime: number;
}

const PIGEON_FLIGHT = 1.7;

function pigeonState(pg: PigeonDraw, time: number): { x: number; y: number; z: number; flying: boolean; ft: number } {
  const ftRaw = (time - pg.startleTime) / PIGEON_FLIGHT;
  const flying = ftRaw > 0;
  const ft = clamp(ftRaw, 0, 1);
  if (!flying) {
    return { x: pg.x, y: 0.085 + Math.sin(time * 4.5 + pg.seed) * 0.012, z: pg.z, flying, ft };
  }
  const climb = smoothstep(clamp(ft * 1.9, 0, 1));
  return {
    x: pg.x + (ft * 3.6 + Math.sin(ft * 5 + pg.seed) * 0.12) * (pg.seed > 0.5 ? 1 : 0.75),
    y: 0.08 + climb * (2.1 + pg.seed * 0.7) + Math.sin(ft * Math.PI * 2) * 0.18,
    z: pg.z - ft * (1.1 + pg.seed * 0.8),
    flying,
    ft,
  };
}

function drawPigeon(ctx: Ctx, cam: CameraState, pg: PigeonDraw, time: number): void {
  const state = pigeonState(pg, time);
  const flying = state.flying;
  const peck = Math.max(0, Math.sin(time * 5.8 + pg.seed * 2.1)) ** 3;
  const p = projectPoint(cam, [state.x, state.y, state.z]);
  if (!p) return;
  const ppm = cam.focal / p.depth;
  const bodyR = 0.085 * ppm;
  if (bodyR < 1) return;
  const dir = flying ? 0.62 : 0;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(dir);
  const bodyGrad = ctx.createLinearGradient(0, -bodyR, 0, bodyR);
  bodyGrad.addColorStop(0, "#8f98a8");
  bodyGrad.addColorStop(0.55, "#647088");
  bodyGrad.addColorStop(1, "#3f475c");
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(0, 0, bodyR * 1.34, bodyR * 0.86, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#4c586e";
  ctx.beginPath();
  ctx.moveTo(-bodyR * 1.05, -bodyR * 0.18);
  ctx.lineTo(-bodyR * 1.85, -bodyR * 0.02);
  ctx.lineTo(-bodyR * 1.1, bodyR * 0.3);
  ctx.closePath();
  ctx.fill();
  if (flying) {
    const flap = Math.sin(time * 17 + pg.seed * 6) * 0.85;
    for (const sgn of [-1, 1]) {
      ctx.fillStyle = sgn < 0 ? "rgba(128,138,158,0.96)" : "rgba(168,176,190,0.96)";
      ctx.beginPath();
      ctx.moveTo(-bodyR * 0.25, -bodyR * 0.25);
      ctx.quadraticCurveTo(-bodyR * 0.3 + sgn * bodyR * 1.3, -bodyR * (1.0 + flap * 1.2), sgn * bodyR * 0.9, -bodyR * 0.15);
      ctx.quadraticCurveTo(sgn * bodyR * 0.35, -bodyR * 0.05, -bodyR * 0.05, bodyR * 0.12);
      ctx.closePath();
      ctx.fill();
    }
  }
  const neck = peck * 0.22;
  const hx = bodyR * 0.98 + peck * bodyR * 0.24;
  const hy = -bodyR * 0.66 + neck * bodyR * 1.5;
  ctx.fillStyle = "#4f7d70";
  ctx.beginPath();
  ctx.ellipse(bodyR * 0.62, -bodyR * 0.5, bodyR * 0.38, bodyR * 0.46, 0.3, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#7b879c";
  ctx.beginPath();
  ctx.arc(hx, hy, bodyR * 0.41, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#d9a066";
  ctx.beginPath();
  ctx.moveTo(hx + bodyR * 0.32, hy + bodyR * 0.02);
  ctx.lineTo(hx + bodyR * 0.7, hy + bodyR * 0.17);
  ctx.lineTo(hx + bodyR * 0.3, hy + bodyR * 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#1c1c22";
  ctx.beginPath();
  ctx.arc(hx + bodyR * 0.13, hy - bodyR * 0.07, Math.max(0.6, bodyR * 0.055), 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "#b0564a";
  ctx.lineWidth = Math.max(0.8, bodyR * 0.11);
  ctx.lineCap = "round";
  if (!flying) {
    ctx.beginPath();
    ctx.moveTo(-bodyR * 0.15, bodyR * 0.72);
    ctx.lineTo(-bodyR * 0.2, bodyR * 1.45);
    ctx.moveTo(bodyR * 0.22, bodyR * 0.7);
    ctx.lineTo(bodyR * 0.2, bodyR * 1.42);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPlanter(ctx: Ctx, cam: CameraState, planter: { x: number; z: number; w: number; seed: number }, time: number): void {
  const dist = Math.hypot(planter.x - cam.pos[0], 1 - cam.pos[1], planter.z - cam.pos[2]);
  const haze = hazeForDistance(dist);
  drawBox3d(ctx, cam, { center: [planter.x, 0.31, planter.z], size: [planter.w, 0.62, 0.72], color: [142, 134, 124], topColor: [86, 66, 48], bias: 0.02 });
  const rimCol = css(mixRgb(sunlitColor([176, 166, 152], [0, 1, 0], haze, 0.08), [244, 206, 164], haze * 0.3));
  drawLine3d(ctx, cam, [planter.x - planter.w * 0.5, 0.63, planter.z + 0.36], [planter.x + planter.w * 0.5, 0.63, planter.z + 0.36], rimCol, 0.06);
  const n = 8;
  for (let i = 0; i < n; i += 1) {
    const rx = (hash(planter.seed + i * 4.3) - 0.5) * planter.w * 0.8;
    const rz = (hash(planter.seed + i * 6.1 + 1.2) - 0.5) * 0.36;
    const h = 0.35 + hash(planter.seed + i * 8.7) * 0.42;
    const world: Vec3 = [planter.x + rx + Math.sin(time * 1.1 + i + planter.seed) * 0.035, 0.66 + h, planter.z + rz];
    const p = projectPoint(cam, world);
    if (!p) continue;
    const rad = ((0.26 + hash(planter.seed + i * 2.9) * 0.2) * cam.focal) / p.depth;
    const r = hash(planter.seed + i * 5.7);
    ctx.fillStyle = css(foliageColor(0.3 + r * 0.6, 0.45, haze), 0.97);
    ctx.beginPath();
    ctx.arc(p.x, p.y, rad, 0, TAU);
    ctx.fill();
    ctx.fillStyle = css(foliageColor(0.75 + r * 0.2, 0.8, haze), 0.65);
    ctx.beginPath();
    ctx.arc(p.x - rad * 0.22, p.y - rad * 0.28, rad * 0.5, 0, TAU);
    ctx.fill();
    const flowerRoll = hash(planter.seed + i * 13.1 + 3.3);
    if (flowerRoll > 0.36) {
      const fcol = flowerRoll > 0.78 ? "#f2d38a" : flowerRoll > 0.58 ? "#e8a08c" : "#f4eee0";
      for (let k = 0; k < 3; k += 1) {
        const fx = p.x + (hash(i * 3.1 + k * 5.7 + planter.seed) - 0.5) * rad * 1.4;
        const fy = p.y + (hash(i * 7.3 + k * 2.1 + planter.seed) - 0.5) * rad * 1.1;
        ctx.fillStyle = fcol;
        ctx.beginPath();
        ctx.arc(fx, fy, Math.max(0.8, rad * 0.115), 0, TAU);
        ctx.fill();
      }
    }
  }
}

export function getNatureRenderables(ctx: Ctx, cam: CameraState, time: number): Renderable[] {
  const out: Renderable[] = [];
  for (const tree of TREES) {
    const d = Math.hypot(tree.x - cam.pos[0], tree.z - cam.pos[2]);
    if (d > 56) continue;
    const depth = cameraDepth(cam, [tree.x, 3.8 * tree.scale, tree.z]);
    if (depth < 0.5) continue;
    out.push({ depth, kind: "tree", draw: () => drawTree(ctx, cam, tree, time) });
  }
  for (const planter of PLANTERS) {
    const d = Math.hypot(planter.x - cam.pos[0], planter.z - cam.pos[2]);
    if (d > 46) continue;
    const depth = cameraDepth(cam, [planter.x, 0.7, planter.z]);
    if (depth < 0.4) continue;
    out.push({ depth, kind: "planter", draw: () => drawPlanter(ctx, cam, planter, time) });
  }
  const boyX = boyXAt(time);
  PIGEON_HOME.forEach((home, i) => {
    const x = home[0] + (hash(i * 5.1 + 1.3) - 0.5) * 0.25;
    const z = home[2] + (hash(i * 7.3 + 2.1) - 0.5) * 0.25;
    const startleTime = (x - 3.1 - BOY_START_X) / BOY_SPEED + i * 0.045;
    const pg: PigeonDraw = { x, z, seed: 0.25 + i * 0.19, startleTime };
    const state = pigeonState(pg, time);
    if (state.ft >= 1) return;
    const depth = cameraDepth(cam, [state.x, state.y, state.z]);
    if (depth < 0.3) return;
    if (Math.abs(state.x - boyX) > 30) return;
    out.push({
      depth,
      kind: "pigeon",
      draw: () => drawPigeon(ctx, cam, pg, time),
    });
  });
  return out;
}
