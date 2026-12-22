import type { CameraState, Ctx, Rgb, ScreenPoint, Vec3 } from "../engine/math.ts";
import {
  HAZE_COLOR,
  TAU,
  add,
  capsulePath,
  clamp,
  convexHull,
  css,
  fillPolygon,
  hazeForDistance,
  lerp,
  mixRgb,
  mul,
  projectPoint,
  projectSegment,
} from "../engine/math.ts";

export interface Palette {
  readonly shade: Rgb;
  readonly base: Rgb;
  readonly light: Rgb;
  readonly hi: Rgb;
}

export const SKIN: Palette = { shade: [136, 90, 66], base: [198, 144, 108], light: [228, 180, 142], hi: [246, 210, 176] };
export const JACKET: Palette = { shade: [102, 58, 26], base: [178, 110, 42], light: [222, 154, 76], hi: [246, 192, 112] };
export const PANTS: Palette = { shade: [20, 26, 36], base: [40, 50, 66], light: [64, 78, 98], hi: [98, 114, 138] };
export const TEE_PAL: Palette = { shade: [158, 146, 128], base: [212, 202, 184], light: [230, 222, 208], hi: [244, 238, 226] };
export const SHOE_PAL: Palette = { shade: [166, 154, 138], base: [226, 218, 204], light: [242, 236, 226], hi: [252, 248, 240] };
export const SOLE_PAL: Palette = { shade: [190, 182, 168], base: [244, 238, 228], light: [252, 250, 244], hi: [255, 255, 252] };
export const PACK_PAL: Palette = { shade: [22, 48, 46], base: [44, 94, 86], light: [68, 126, 114], hi: [104, 158, 144] };
export const PACK_DARK: Rgb = [30, 62, 58];
export const LEATHER: Rgb = [172, 118, 68];
export const RIB_PAL: Palette = { shade: [70, 40, 20], base: [112, 68, 32], light: [146, 92, 46], hi: [178, 118, 62] };
export const SOCK_PAL: Palette = { shade: [146, 136, 122], base: [222, 214, 200], light: [240, 234, 222], hi: [252, 248, 240] };

export function depthHaze(depth: number): number {
  return hazeForDistance(depth) * 0.6;
}

export function drawCapsule3d(
  ctx: Ctx,
  cam: CameraState,
  a: Vec3,
  b: Vec3,
  rA: number,
  rB: number,
  pal: Palette,
  sun: readonly [number, number],
  alpha = 1,
): void {
  const pa = projectPoint(cam, a);
  const pb = projectPoint(cam, b);
  if (!pa || !pb) return;
  const ra = (rA * cam.focal) / pa.depth;
  const rb = (rB * cam.focal) / pb.depth;
  const dx = pb.x - pa.x;
  const dy = pb.y - pa.y;
  const len = Math.hypot(dx, dy) || 0.0001;
  let nx = -dy / len;
  let ny = dx / len;
  if (nx * sun[0] + ny * sun[1] < 0) {
    nx = -nx;
    ny = -ny;
  }
  const mx = (pa.x + pb.x) * 0.5;
  const my = (pa.y + pb.y) * 0.5;
  const hw = (ra + rb) * 0.5;
  const haze = depthHaze((pa.depth + pb.depth) * 0.5);
  const g = ctx.createLinearGradient(mx - nx * hw, my - ny * hw, mx + nx * hw, my + ny * hw);
  g.addColorStop(0, css(mixRgb(pal.shade, HAZE_COLOR, haze), alpha));
  g.addColorStop(0.38, css(mixRgb(pal.base, HAZE_COLOR, haze), alpha));
  g.addColorStop(0.76, css(mixRgb(pal.light, HAZE_COLOR, haze), alpha));
  g.addColorStop(1, css(mixRgb(pal.hi, HAZE_COLOR, haze), alpha));
  capsulePath(ctx, pa.x, pa.y, pb.x, pb.y, Math.max(0.6, ra), Math.max(0.5, rb));
  ctx.fillStyle = g;
  ctx.fill();
  if (hw > 5) {
    const rimStartX = pa.x + (pb.x - pa.x) * 0.25 + nx * ra * 0.55;
    const rimStartY = pa.y + (pb.y - pa.y) * 0.25 + ny * ra * 0.55;
    const rimEndX = pa.x + (pb.x - pa.x) * 0.8 + nx * rb * 0.55;
    const rimEndY = pa.y + (pb.y - pa.y) * 0.8 + ny * rb * 0.55;
    ctx.save();
    ctx.strokeStyle = css(mixRgb(pal.hi, [255, 246, 224], 0.35), 0.45 * alpha);
    ctx.lineWidth = Math.max(1, hw * 0.2);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(rimStartX, rimStartY);
    ctx.lineTo(rimEndX, rimEndY);
    ctx.stroke();
    ctx.restore();
  }
}

export function bodyFrontness(pose: { chest: Vec3; forwardAxis: Vec3 }, cam: CameraState): number {
  const dx = cam.pos[0] - pose.chest[0];
  const dz = cam.pos[2] - pose.chest[2];
  const len = Math.hypot(dx, dz) || 1;
  const fx = pose.forwardAxis[0];
  const fz = pose.forwardAxis[2];
  const fl = Math.hypot(fx, fz) || 1;
  return (dx / len) * (fx / fl) + (dz / len) * (fz / fl);
}

export interface TorsoPose {
  readonly pelvis: Vec3;
  readonly chest: Vec3;
  readonly rightAxis: Vec3;
  readonly forwardAxis: Vec3;
}

export function ringPoint(pose: TorsoPose, yOff: number, rLat: number, rDepth: number, angle: number): Vec3 {
  const t = clamp(yOff / 0.455, 0, 1);
  const cx = lerp(pose.pelvis[0], pose.chest[0], t);
  const cy = pose.pelvis[1] + yOff;
  const cz = lerp(pose.pelvis[2], pose.chest[2], t);
  const c = Math.cos(angle) * rLat;
  const s = Math.sin(angle) * rDepth;
  return [cx + pose.rightAxis[0] * c + pose.forwardAxis[0] * s, cy, cz + pose.rightAxis[2] * c + pose.forwardAxis[2] * s];
}

export const TORSO_RINGS: readonly (readonly [number, number, number])[] = [
  [-0.025, 0.16, 0.108],
  [0.1, 0.164, 0.11],
  [0.24, 0.18, 0.118],
  [0.35, 0.2, 0.124],
  [0.425, 0.198, 0.116],
  [0.478, 0.152, 0.1],
];

export function torsoHull(cam: CameraState, pose: TorsoPose): ScreenPoint[] {
  const pts: ScreenPoint[] = [];
  for (const [yOff, rLat, rDepth] of TORSO_RINGS) {
    for (let i = 0; i < 10; i += 1) {
      const p = projectPoint(cam, ringPoint(pose, yOff, rLat, rDepth, (i / 10) * TAU));
      if (p) pts.push(p);
    }
  }
  return convexHull(pts);
}

export function fillHullGradient(ctx: Ctx, hull: ScreenPoint[], pal: Palette, sun: readonly [number, number], depth: number, cam: CameraState): void {
  const ppm = cam.focal / Math.max(0.5, depth);
  let nx = -sun[1];
  let ny = sun[0];
  if (nx * sun[0] + ny * sun[1] < 0) {
    nx = -nx;
    ny = -ny;
  }
  let cx = 0;
  let cy = 0;
  for (const p of hull) {
    cx += p.x / hull.length;
    cy += p.y / hull.length;
  }
  const haze = depthHaze(depth);
  const g = ctx.createLinearGradient(cx - nx * 0.24 * ppm, cy - ny * 0.24 * ppm, cx + nx * 0.24 * ppm, cy + ny * 0.24 * ppm);
  g.addColorStop(0, css(mixRgb(pal.shade, HAZE_COLOR, haze)));
  g.addColorStop(0.38, css(mixRgb(pal.base, HAZE_COLOR, haze)));
  g.addColorStop(0.78, css(mixRgb(pal.light, HAZE_COLOR, haze)));
  g.addColorStop(1, css(mixRgb(pal.hi, HAZE_COLOR, haze)));
  fillPolygon(ctx, hull, g);
}

export function strokeWorldPath(ctx: Ctx, cam: CameraState, pts: readonly Vec3[], color: string, widthMeters: number): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 0; i < pts.length - 1; i += 1) {
    const seg = projectSegment(cam, pts[i]!, pts[i + 1]!);
    if (!seg) continue;
    ctx.lineWidth = Math.max(1, (widthMeters * cam.focal) / ((seg[0].depth + seg[1].depth) * 0.5));
    ctx.beginPath();
    ctx.moveTo(seg[0].x, seg[0].y);
    ctx.lineTo(seg[1].x, seg[1].y);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawShoe(ctx: Ctx, cam: CameraState, heel: Vec3, toe: Vec3, sun: readonly [number, number]): void {
  const down: Vec3 = [0, -0.03, 0];
  drawCapsule3d(ctx, cam, add(heel, down), add(toe, down), 0.047, 0.041, SOLE_PAL, sun);
  const up: Vec3 = [0, 0.01, 0];
  drawCapsule3d(ctx, cam, add(heel, up), add(toe, up), 0.044, 0.039, SHOE_PAL, sun);
  const len = Math.hypot(toe[0] - heel[0], toe[1] - heel[1], toe[2] - heel[2]) || 1;
  const dir: Vec3 = [(toe[0] - heel[0]) / len, (toe[1] - heel[1]) / len, (toe[2] - heel[2]) / len];
  const accentA = add(heel, mul(dir, 0.04));
  const accentB = add(heel, mul(dir, 0.085));
  const pa = projectPoint(cam, accentA);
  const pb = projectPoint(cam, accentB);
  if (pa && pb) {
    ctx.save();
    ctx.strokeStyle = "rgba(172,80,54,0.9)";
    ctx.lineWidth = Math.max(1.2, (0.026 * cam.focal) / ((pa.depth + pb.depth) * 0.5));
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
    ctx.restore();
  }
  for (let i = 0; i < 2; i += 1) {
    const c = add(heel, mul(dir, 0.11 + i * 0.03));
    const p = projectPoint(cam, [c[0], c[1] + 0.03, c[2]]);
    if (!p) continue;
    ctx.fillStyle = "rgba(146,136,124,0.45)";
    ctx.fillRect(p.x - (0.02 * cam.focal) / p.depth, p.y, (0.04 * cam.focal) / p.depth, Math.max(1, (0.006 * cam.focal) / p.depth));
  }
}

export function torsoCenter(pose: TorsoPose): Vec3 {
  return [
    (pose.pelvis[0] + pose.chest[0]) * 0.5,
    (pose.pelvis[1] + pose.chest[1]) * 0.5,
    (pose.pelvis[2] + pose.chest[2]) * 0.5,
  ];
}
