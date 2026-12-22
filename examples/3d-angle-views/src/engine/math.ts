import type { CanvasDrawContext } from "cinecode";

export type Ctx = CanvasDrawContext["ctx"];
export type Vec3 = readonly [number, number, number];
export type Vec2 = readonly [number, number];
export type Rgb = readonly [number, number, number];

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly u: number;
  readonly v: number;
}

export interface CameraState {
  readonly pos: Vec3;
  readonly target: Vec3;
  readonly forward: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  readonly focal: number;
  readonly near: number;
  readonly width: number;
  readonly height: number;
  readonly fov: number;
  readonly time: number;
  readonly progress: number;
}

export const WIDTH = 1080;
export const HEIGHT = 1920;
export const DURATION = 10;
export const TAU = Math.PI * 2;

export function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function mul(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function length(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function normalize(a: Vec3): Vec3 {
  const len = length(a) || 1;
  return [a[0] / len, a[1] / len, a[2] / len];
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

export function easeInOutSine(t: number): number {
  const c = clamp(t, 0, 1);
  return 0.5 - 0.5 * Math.cos(Math.PI * c);
}

export function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

export function hash2(a: number, b: number): number {
  return hash(a * 17.13 + b * 53.71 + 0.37);
}

export function parseHex(hex: string): Rgb {
  const clean = hex.replace("#", "");
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function scaleRgb(a: Rgb, k: number): Rgb {
  return [clamp(a[0] * k, 0, 255), clamp(a[1] * k, 0, 255), clamp(a[2] * k, 0, 255)];
}

export function css(c: Rgb, alpha = 1): string {
  const r = Math.round(clamp(c[0], 0, 255));
  const g = Math.round(clamp(c[1], 0, 255));
  const b = Math.round(clamp(c[2], 0, 255));
  return alpha >= 0.999 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
}

export const SUN_DIR: Vec3 = normalize([-0.70, 0.33, 0.63]);
export const SUN_COLOR: Rgb = [255, 226, 180];
export const SKY_SHADE: Rgb = [86, 108, 146];
export const HAZE_COLOR: Rgb = [245, 207, 168];
export const AMBIENT: Rgb = [118, 132, 156];

export function sunlitColor(base: Rgb, normal: Vec3, haze = 0, shadowBias = 0): Rgb {
  const ndl = clamp(dot(normalize(normal), SUN_DIR), 0, 1);
  const warm = 0.52 + 0.62 * ndl + shadowBias;
  const lit: Rgb = [
    base[0] * (0.56 + 0.62 * ndl) + SUN_COLOR[0] * 0.14 * ndl,
    base[1] * (0.56 + 0.62 * ndl) + SUN_COLOR[1] * 0.13 * ndl,
    base[2] * (0.56 + 0.62 * ndl) + SUN_COLOR[2] * 0.10 * ndl,
  ];
  const shade: Rgb = [
    base[0] * 0.42 + SKY_SHADE[0] * 0.28,
    base[1] * 0.44 + SKY_SHADE[1] * 0.28,
    base[2] * 0.50 + SKY_SHADE[2] * 0.30,
  ];
  const mix = clamp(0.22 + 0.9 * ndl + shadowBias, 0, 1);
  const shaded = mixRgb(shade, lit, mix);
  const tone = clamp(0.86 + warm * 0.12, 0.78, 1.08);
  return mixRgb(scaleRgb(shaded, tone), HAZE_COLOR, haze);
}

export function hazeForDistance(distance: number): number {
  return clamp((distance - 16) / 125, 0, 0.62);
}

export function makeCamera(
  pos: Vec3,
  target: Vec3,
  fovDeg: number,
  time: number,
  progress: number,
): CameraState {
  const forward = normalize(sub(target, pos));
  const right = normalize(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const focal = (HEIGHT * 0.5) / Math.tan((fovDeg * Math.PI) / 360);
  return { pos, target, forward, right, up, focal, near: 0.1, width: WIDTH, height: HEIGHT, fov: fovDeg, time, progress };
}

export function toCamera(cam: CameraState, p: Vec3): Vec3 {
  const dx = p[0] - cam.pos[0];
  const dy = p[1] - cam.pos[1];
  const dz = p[2] - cam.pos[2];
  return [
    dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2],
    dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2],
    dx * cam.forward[0] + dy * cam.forward[1] + dz * cam.forward[2],
  ];
}

export function projectCameraPoint(cam: CameraState, c: Vec3): ScreenPoint {
  const depth = Math.max(cam.near, c[2]);
  const u = c[0] / depth;
  const v = c[1] / depth;
  return {
    x: WIDTH * 0.5 + u * cam.focal,
    y: HEIGHT * 0.5 - v * cam.focal,
    depth,
    u,
    v,
  };
}

export function projectPoint(cam: CameraState, p: Vec3): ScreenPoint | null {
  const c = toCamera(cam, p);
  if (c[2] < cam.near) return null;
  return projectCameraPoint(cam, c);
}

export function cameraDepth(cam: CameraState, p: Vec3): number {
  return toCamera(cam, p)[2];
}

export function clipCameraPolygon(cam: CameraState, pts: readonly Vec3[]): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const aIn = a[2] >= cam.near;
    const bIn = b[2] >= cam.near;
    if (aIn) out.push(a);
    if (aIn !== bIn) {
      const t = (cam.near - a[2]) / (b[2] - a[2]);
      out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), cam.near]);
    }
  }
  return out;
}

export function projectPolygon(cam: CameraState, worldPts: readonly Vec3[]): ScreenPoint[] {
  const camPts = worldPts.map((p) => toCamera(cam, p));
  const clipped = clipCameraPolygon(cam, camPts);
  return clipped.map((c) => projectCameraPoint(cam, c));
}

export function projectSegment(cam: CameraState, a: Vec3, b: Vec3): [ScreenPoint, ScreenPoint] | null {
  let ca = toCamera(cam, a);
  let cb = toCamera(cam, b);
  if (ca[2] < cam.near && cb[2] < cam.near) return null;
  if (ca[2] < cam.near) {
    const t = (cam.near - ca[2]) / (cb[2] - ca[2]);
    ca = [lerp(ca[0], cb[0], t), lerp(ca[1], cb[1], t), cam.near];
  } else if (cb[2] < cam.near) {
    const t = (cam.near - cb[2]) / (ca[2] - cb[2]);
    cb = [lerp(cb[0], ca[0], t), lerp(cb[1], ca[1], t), cam.near];
  }
  return [projectCameraPoint(cam, ca), projectCameraPoint(cam, cb)];
}

export function fillPolygon(ctx: Ctx, pts: readonly ScreenPoint[], fill: string | CanvasGradient): boolean {
  if (pts.length < 3) return false;
  ctx.beginPath();
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i]!.x, pts[i]!.y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  return true;
}

export function strokePolygon(ctx: Ctx, pts: readonly ScreenPoint[], stroke: string, width: number): boolean {
  if (pts.length < 2) return false;
  ctx.beginPath();
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i]!.x, pts[i]!.y);
  ctx.closePath();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
  return true;
}

export function pointInPolygon(x: number, y: number, pts: readonly ScreenPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const xi = pts[i]!.x, yi = pts[i]!.y;
    const xj = pts[j]!.x, yj = pts[j]!.y;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function convexHull(points: readonly ScreenPoint[]): ScreenPoint[] {
  if (points.length <= 2) return [...points];
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross2 = (o: ScreenPoint, a: ScreenPoint, b: ScreenPoint): number =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: ScreenPoint[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross2(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: ScreenPoint[] = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const p = sorted[i]!;
    while (upper.length >= 2 && cross2(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

export function roundedRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

export function circlePath(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.01, r), 0, TAU);
  ctx.closePath();
}

export function capsulePath(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, r1: number, r2: number): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 0.0001;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  ctx.beginPath();
  for (let i = 0; i <= 10; i += 1) {
    const phi = (i / 10) * Math.PI;
    const s = -r1 * Math.sin(phi);
    const w = r1 * Math.cos(phi);
    const px = x1 + ux * s + nx * w;
    const py = y1 + uy * s + ny * w;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  for (let i = 0; i <= 10; i += 1) {
    const phi = (i / 10) * Math.PI;
    const s = len + r2 * Math.sin(phi);
    const w = -r2 * Math.cos(phi);
    ctx.lineTo(x1 + ux * s + nx * w, y1 + uy * s + ny * w);
  }
  ctx.closePath();
}
