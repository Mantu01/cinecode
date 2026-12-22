import type { CameraState, Ctx, Rgb, ScreenPoint, Vec3 } from "../engine/math.ts";
import {
  HEIGHT,
  HAZE_COLOR,
  SUN_COLOR,
  TAU,
  WIDTH,
  cameraDepth,
  css,
  fillPolygon,
  hash,
  hash2,
  hazeForDistance,
  mixRgb,
  projectPoint,
  projectPolygon,
  sunlitColor,
} from "../engine/math.ts";
import { BOY_Z, boyXAt } from "../engine/motion.ts";
import { CURB_COLOR, PAVING_COLOR, ROAD_COLOR, TACTILE_COLOR } from "./layout.ts";

const X_MIN = -96;
const X_MAX = 118;
const CHUNK = 8;
const UP: Vec3 = [0, 1, 0];

interface GroundChunk {
  readonly pts: readonly Vec3[];
  readonly color: Rgb;
  readonly depth: number;
}

function groundColor(base: Rgb, distance: number, bias = 0): Rgb {
  return sunlitColor(base, UP, hazeForDistance(distance), bias);
}

function addStripChunks(out: GroundChunk[], cam: CameraState, zMin: number, zMax: number, y: number, base: Rgb, bias: number): void {
  for (let x = X_MIN; x < X_MAX; x += CHUNK) {
    const cx = x + CHUNK * 0.5;
    const cz = (zMin + zMax) * 0.5;
    const center: Vec3 = [cx, y, cz];
    const depth = cameraDepth(cam, center);
    if (depth < -12) continue;
    const dist = Math.hypot(center[0] - cam.pos[0], center[1] - cam.pos[1], center[2] - cam.pos[2]);
    const pts: Vec3[] = [
      [x - 0.03, y, zMin],
      [x + CHUNK + 0.03, y, zMin],
      [x + CHUNK + 0.03, y, zMax],
      [x - 0.03, y, zMax],
    ];
    out.push({ pts, color: groundColor(base, dist, bias), depth });
  }
}

export function drawGround(ctx: Ctx, cam: CameraState, time: number): void {
  const boyX = boyXAt(time);
  const chunks: GroundChunk[] = [];
  addStripChunks(chunks, cam, -7.62, 2.2, 0, PAVING_COLOR, 0.04);
  addStripChunks(chunks, cam, 2.44, 12.1, -0.02, ROAD_COLOR, -0.02);
  addStripChunks(chunks, cam, 12.34, 15.9, 0, [160, 150, 140], 0.02);
  chunks.sort((a, b) => b.depth - a.depth);
  for (const chunk of chunks) fillPolygon(ctx, projectPolygon(cam, chunk.pts), css(chunk.color));

  drawSidewalkTiles(ctx, cam, boyX);
  drawCurb(ctx, cam, boyX);
  drawRoadDetails(ctx, cam, boyX);
  drawTactileStrip(ctx, cam, boyX);
  drawPlanterPaving(ctx, cam, boyX);
}

function drawSidewalkTiles(ctx: Ctx, cam: CameraState, boyX: number): void {
  const rowH = (2.2 + 7.48) / 9;
  const tileW = 1.42;
  const startCol = Math.floor((boyX - 24) / tileW);
  const endCol = Math.ceil((boyX + 27) / tileW);
  for (let row = 0; row < 9; row += 1) {
    const z0 = -7.48 + row * rowH;
    const z1 = z0 + rowH;
    for (let col = startCol; col <= endCol; col += 1) {
      const xBase = col * tileW + (row % 2 === 0 ? 0 : tileW * 0.5);
      const cx = xBase + tileW * 0.5;
      const cz = (z0 + z1) * 0.5;
      const depth = cameraDepth(cam, [cx, 0, cz]);
      if (depth < 0.35) continue;
      const dist = Math.hypot(cx - cam.pos[0], 0 - cam.pos[1], cz - cam.pos[2]);
      if (dist > 36) continue;
      const h = hash2(col * 1.31 + row * 3.71, row * 2.37 + col * 0.77);
      const tone = 0.93 + h * 0.12;
      const warmShift = (hash2(col * 0.71, row * 9.3) - 0.5) * 10;
      const base: Rgb = [
        PAVING_COLOR[0] * tone + warmShift,
        PAVING_COLOR[1] * tone + warmShift * 0.45,
        PAVING_COLOR[2] * tone - warmShift * 0.2,
      ];
      const fill = sunlitColor(base, UP, hazeForDistance(dist), 0.04);
      const inset = 0.048;
      const pts: Vec3[] = [
        [xBase + inset, 0.002, z0 + inset],
        [xBase + tileW - inset, 0.002, z0 + inset],
        [xBase + tileW - inset, 0.002, z1 - inset],
        [xBase + inset, 0.002, z1 - inset],
      ];
      const projected = projectPolygon(cam, pts);
      fillPolygon(ctx, projected, css(fill));
      if (dist < 16 && projected.length >= 4) {
        ctx.save();
        ctx.strokeStyle = `rgba(255,236,208,${(0.055 + h * 0.05).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(projected[0]!.x, projected[0]!.y);
        ctx.lineTo(projected[1]!.x, projected[1]!.y);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
  const aoPts: Vec3[] = [
    [boyX - 24, 0.004, -7.5],
    [boyX + 27, 0.004, -7.5],
    [boyX + 27, 0.004, -6.15],
    [boyX - 24, 0.004, -6.15],
  ];
  ctx.save();
  fillPolygon(ctx, projectPolygon(cam, aoPts), "rgba(34,42,68,0.16)");
  ctx.restore();
}

function drawCurb(ctx: Ctx, cam: CameraState, boyX: number): void {
  const from = Math.floor((boyX - 34) / 4) * 4;
  for (let x = from; x < boyX + 42; x += 4) {
    const dist = Math.hypot(x + 2 - cam.pos[0], -cam.pos[1], 2.3 - cam.pos[2]);
    if (dist > 46) continue;
    const haze = hazeForDistance(dist);
    const top: Vec3[] = [
      [x, 0.14, 2.2],
      [x + 4, 0.14, 2.2],
      [x + 4, 0.14, 2.44],
      [x, 0.14, 2.44],
    ];
    const topColor = sunlitColor(CURB_COLOR, [0.9, 0.45, -0.1], haze, 0.04);
    fillPolygon(ctx, projectPolygon(cam, top), css(topColor));
    const face: Vec3[] = [
      [x, -0.02, 2.44],
      [x + 4, -0.02, 2.44],
      [x + 4, 0.14, 2.44],
      [x, 0.14, 2.44],
    ];
    const faceColor = sunlitColor([128, 122, 114], [0, 0, 1], haze, 0);
    fillPolygon(ctx, projectPolygon(cam, face), css(faceColor));
  }
  if (boyX > -30 && boyX < 48) {
    const jointPts: ScreenPoint[][] = [];
    for (let x = Math.floor((boyX - 20) / 1.9) * 1.9; x < boyX + 24; x += 1.9) {
      const a = projectPoint(cam, [x, 0.145, 2.21]);
      const b = projectPoint(cam, [x, 0.145, 2.43]);
      if (a && b) jointPts.push([a, b]);
    }
    ctx.save();
    ctx.strokeStyle = "rgba(62,58,54,0.34)";
    ctx.lineWidth = 1.3;
    for (const seg of jointPts) {
      ctx.beginPath();
      ctx.moveTo(seg[0]!.x, seg[0]!.y);
      ctx.lineTo(seg[1]!.x, seg[1]!.y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function quadX(x: number, z: number, len: number, wid: number, y = -0.012): Vec3[] {
  return [
    [x, y, z - wid * 0.5],
    [x + len, y, z - wid * 0.5],
    [x + len, y, z + wid * 0.5],
    [x, y, z + wid * 0.5],
  ];
}

function drawRoadDetails(ctx: Ctx, cam: CameraState, boyX: number): void {
  const dashes: Array<{ pts: Vec3[]; depth: number; color: string }> = [];
  for (const z of [6.5, 9.5]) {
    const start = Math.floor((boyX - 44) / 8) * 8;
    for (let x = start; x < boyX + 54; x += 8) {
      const depth = cameraDepth(cam, [x + 1.6, -0.01, z]);
      if (depth < -4) continue;
      const dist = Math.hypot(x + 1.6 - cam.pos[0], -cam.pos[2] + z);
      const col = mixRgb([236, 226, 208], HAZE_COLOR, hazeForDistance(dist));
      dashes.push({ pts: quadX(x, z, 3.2, 0.14), depth, color: css(col, 0.9) });
    }
  }
  for (const z of [2.95, 11.72]) {
    const start = Math.floor((boyX - 44) / 4) * 4;
    for (let x = start; x < boyX + 54; x += 4) {
      const dist = Math.hypot(x + 2 - cam.pos[0], -cam.pos[2] + z);
      const depth = cameraDepth(cam, [x + 2, -0.01, z]);
      if (depth < -4) continue;
      const col = mixRgb([224, 214, 196], HAZE_COLOR, hazeForDistance(dist));
      dashes.push({ pts: quadX(x, z, 3.98, 0.12), depth, color: css(col, 0.82) });
    }
  }
  dashes.sort((a, b) => b.depth - a.depth);
  for (const d of dashes) fillPolygon(ctx, projectPolygon(cam, d.pts), d.color);

  for (let i = 0; i < 16; i += 1) {
    const px = -38 + hash(i * 5.3 + 1.1) * 78;
    const pz = 3.2 + hash(i * 7.1 + 2.2) * 8.3;
    const plen = 2.2 + hash(i * 3.7) * 5;
    const pw = 0.35 + hash(i * 9.1) * 0.8;
    const depth = cameraDepth(cam, [px, -0.01, pz]);
    if (depth < 0.5) continue;
    const col = i % 2 === 0 ? "rgba(26,28,34,0.20)" : "rgba(108,110,116,0.13)";
    fillPolygon(ctx, projectPolygon(cam, quadX(px, pz, plen, pw, -0.011)), col);
  }

  drawCrosswalk(ctx, cam);
  drawManholes(ctx, cam, boyX);

  for (const gx of [0.8, 10.4, 18.8, 28.2]) {
    const dist = Math.hypot(gx - cam.pos[0], cam.pos[2] - 2.75);
    if (dist > 36) continue;
    const haze = hazeForDistance(dist);
    const p = projectPolygon(cam, [
      [gx, -0.005, 2.52],
      [gx + 0.78, -0.005, 2.52],
      [gx + 0.78, -0.005, 2.86],
      [gx, -0.005, 2.86],
    ]);
    fillPolygon(ctx, p, css(mixRgb([42, 44, 48], HAZE_COLOR, haze)));
    for (let k = 0; k < 5; k += 1) {
      const lx = gx + 0.1 + k * 0.14;
      fillPolygon(ctx, projectPolygon(cam, quadX(lx, 2.69, 0.05, 0.24, -0.004)), css(mixRgb([20, 22, 26], HAZE_COLOR, haze), 0.8));
    }
  }
}

function drawCrosswalk(ctx: Ctx, cam: CameraState): void {
  const x0 = 1.55;
  const x1 = 4.75;
  const stripes: Array<{ pts: Vec3[]; depth: number }> = [];
  for (let z = 3.05; z < 11.85; z += 0.9) {
    stripes.push({
      pts: [
        [x0, -0.009, z],
        [x1, -0.009, z],
        [x1, -0.009, z + 0.5],
        [x0, -0.009, z + 0.5],
      ],
      depth: cameraDepth(cam, [(x0 + x1) * 0.5, -0.009, z + 0.25]),
    });
  }
  stripes.sort((a, b) => b.depth - a.depth);
  for (const s of stripes) {
    const dist = Math.hypot((x0 + x1) * 0.5 - cam.pos[0], -cam.pos[2] + 7.2);
    fillPolygon(ctx, projectPolygon(cam, s.pts), css(mixRgb([240, 232, 216], HAZE_COLOR, hazeForDistance(dist)), 0.86));
  }
  const wear = cameraDepth(cam, [3.15, -0.008, 7.2]);
  if (wear > 0.5) {
    fillPolygon(ctx, projectPolygon(cam, quadX(x0, 4.55, x1 - x0, 0.7, -0.008)), "rgba(58,61,68,0.32)");
    fillPolygon(ctx, projectPolygon(cam, quadX(x0, 8.25, x1 - x0, 0.85, -0.008)), "rgba(58,61,68,0.32)");
  }
  fillPolygon(ctx, projectPolygon(cam, quadX(5.25, 5.0, 0.34, 3.0, -0.009)), "rgba(236,228,212,0.82)");
  fillPolygon(ctx, projectPolygon(cam, quadX(0.94, 9.2, 0.34, 5.1, -0.009)), "rgba(236,228,212,0.82)");
}

function circleOnGround(cx: number, y: number, cz: number, r: number, n: number): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * TAU;
    pts.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]);
  }
  return pts;
}

function drawManholes(ctx: Ctx, cam: CameraState, boyX: number): void {
  for (const m of [
    { x: 6.4, z: 7.7, r: 0.44, y: -0.006, col: [52, 54, 58] as Rgb },
    { x: -10.5, z: 8.2, r: 0.44, y: -0.006, col: [52, 54, 58] as Rgb },
  ]) {
    const dist = Math.hypot(m.x - cam.pos[0], cam.pos[2] - m.z);
    if (dist > 38) continue;
    const haze = hazeForDistance(dist);
    const pts = projectPolygon(cam, circleOnGround(m.x, m.y, m.z, m.r, 18));
    fillPolygon(ctx, pts, css(mixRgb(m.col, HAZE_COLOR, haze)));
    ctx.save();
    ctx.strokeStyle = css(mixRgb([104, 102, 96], HAZE_COLOR, haze), 0.7);
    ctx.lineWidth = Math.max(1, 5 / Math.max(1, cameraDepth(cam, [m.x, 0, m.z])));
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
    const inner = projectPolygon(cam, circleOnGround(m.x, m.y, m.z, m.r * 0.62, 14));
    ctx.save();
    ctx.strokeStyle = css(mixRgb([92, 90, 86], HAZE_COLOR, haze), 0.6);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    inner.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
  const sx = 3.9;
  const sz = -1.35;
  const dist = Math.hypot(sx - cam.pos[0], sz - cam.pos[2]);
  if (dist < 28) {
    const haze = hazeForDistance(dist);
    const depth = Math.max(0.6, cameraDepth(cam, [sx, 0, sz]));
    const rimPts = projectPolygon(cam, circleOnGround(sx, 0.003, sz, 0.33, 24));
    const plate = projectPolygon(cam, circleOnGround(sx, 0.0035, sz, 0.3, 24));
    const inner = projectPolygon(cam, circleOnGround(sx, 0.004, sz, 0.2, 20));
    fillPolygon(ctx, rimPts, css(sunlitColor([120, 113, 103], UP, haze, 0)));
    fillPolygon(ctx, plate, css(sunlitColor([128, 121, 110], UP, haze, 0)));
    ctx.save();
    ctx.lineJoin = "round";
    ctx.strokeStyle = css(sunlitColor([88, 82, 74], UP, haze, 0), 0.5);
    ctx.lineWidth = Math.max(1, (0.0035 * cam.focal) / depth);
    ctx.beginPath();
    rimPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = css(sunlitColor([94, 88, 80], UP, haze, 0), 0.35);
    ctx.lineWidth = Math.max(0.8, (0.0022 * cam.focal) / depth);
    for (const pts of [plate, inner]) {
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawTactileStrip(ctx: Ctx, cam: CameraState, boyX: number): void {
  const tileW = 0.64;
  const start = Math.floor((boyX - 25) / tileW) * tileW;
  for (let x = start; x < boyX + 29; x += tileW) {
    const depth = cameraDepth(cam, [x + tileW * 0.5, 0, 1.42]);
    if (depth < 0.3) continue;
    const dist = Math.hypot(x + tileW * 0.5 - cam.pos[0], cam.pos[1], 1.42 - cam.pos[2]);
    if (dist > 29) continue;
    const inset = 0.028;
    const pts: Vec3[] = [
      [x + inset, 0.006, 1.2],
      [x + tileW - inset, 0.006, 1.2],
      [x + tileW - inset, 0.006, 1.64],
      [x + inset, 0.006, 1.64],
    ];
    const tone = 0.92 + hash2(x * 2.1, 4.7) * 0.12;
    const base: Rgb = [TACTILE_COLOR[0] * tone, TACTILE_COLOR[1] * tone, TACTILE_COLOR[2] * tone];
    fillPolygon(ctx, projectPolygon(cam, pts), css(sunlitColor(base, UP, hazeForDistance(dist), 0.06)));
    if (dist < 15) {
      for (let r = 0; r < 4; r += 1) {
        for (let c = 0; c < 3; c += 1) {
          const px = x + 0.12 + c * 0.2;
          const pz = 1.28 + r * 0.095;
          const p = projectPoint(cam, [px, 0.008, pz]);
          if (!p) continue;
          const rad = Math.max(0.6, (0.022 * cam.focal) / p.depth);
          ctx.fillStyle = "rgba(120,84,24,0.32)";
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad, 0, TAU);
          ctx.fill();
        }
      }
    }
  }
}

function drawPlanterPaving(ctx: Ctx, cam: CameraState, boyX: number): void {
  const pts: Vec3[] = [
    [boyX - 24, 0.003, 1.68],
    [boyX + 28, 0.003, 1.68],
    [boyX + 28, 0.003, 2.18],
    [boyX - 24, 0.003, 2.18],
  ];
  fillPolygon(ctx, projectPolygon(cam, pts), "rgba(92,84,74,0.25)");
  const strip: Vec3[] = [
    [boyX - 24, 0.004, 1.7],
    [boyX + 28, 0.004, 1.7],
    [boyX + 28, 0.004, 1.82],
    [boyX - 24, 0.004, 1.82],
  ];
  fillPolygon(ctx, projectPolygon(cam, strip), "rgba(250,236,210,0.12)");
  const topGlow = ctx.createLinearGradient(0, HEIGHT * 0.36, 0, HEIGHT * 0.64);
  topGlow.addColorStop(0, "rgba(255,214,150,0)");
  topGlow.addColorStop(0.5, "rgba(255,214,150,0.05)");
  topGlow.addColorStop(1, "rgba(255,214,150,0)");
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, HEIGHT * 0.36, WIDTH, HEIGHT * 0.28);
}

export function drawFarGroundHaze(ctx: Ctx, horizonY: number): void {
  const g = ctx.createLinearGradient(0, horizonY - 70, 0, horizonY + 180);
  g.addColorStop(0, "rgba(255,216,172,0)");
  g.addColorStop(0.35, "rgba(255,210,164,0.42)");
  g.addColorStop(1, "rgba(255,204,156,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, horizonY - 70, WIDTH, 250);
  return;
}

export function groundSunGlow(ctx: Ctx, cam: CameraState): void {
  const glow = ctx.createRadialGradient(WIDTH * 0.5, HEIGHT * 0.58, 40, WIDTH * 0.5, HEIGHT * 0.58, 720);
  glow.addColorStop(0, "rgba(255,206,140,0.10)");
  glow.addColorStop(1, "rgba(255,206,140,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, HEIGHT * 0.34, WIDTH, HEIGHT * 0.6);
  return;
}

export function sampleSunColor(): Rgb {
  return mixRgb(SUN_COLOR, HAZE_COLOR, 0.25);
}

export { BOY_Z };
