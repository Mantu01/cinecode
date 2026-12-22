import type { CameraState, Ctx, Rgb, Vec3 } from "./math.ts";
import {
  cameraDepth,
  css,
  dot,
  fillPolygon,
  hazeForDistance,
  normalize,
  projectPolygon,
  projectSegment,
  sub,
  sunlitColor,
} from "./math.ts";

export interface BoxSpec {
  readonly center: Vec3;
  readonly size: Vec3;
  readonly yaw?: number;
  readonly color: Rgb;
  readonly topColor?: Rgb;
  readonly alpha?: number;
  readonly bias?: number;
}

interface Face3d {
  readonly normal: Vec3;
  readonly pts: Vec3[];
  readonly center: Vec3;
  readonly depth: number;
}

export function rotateY(p: Vec3, yaw: number): Vec3 {
  if (yaw === 0) return p;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
}

export function drawBox3d(ctx: Ctx, cam: CameraState, spec: BoxSpec): void {
  const [cx, cy, cz] = spec.center;
  const [sx, sy, sz] = spec.size;
  const yaw = spec.yaw ?? 0;
  const local: Vec3[] = [
    [-sx * 0.5, -sy * 0.5, -sz * 0.5],
    [sx * 0.5, -sy * 0.5, -sz * 0.5],
    [sx * 0.5, -sy * 0.5, sz * 0.5],
    [-sx * 0.5, -sy * 0.5, sz * 0.5],
    [-sx * 0.5, sy * 0.5, -sz * 0.5],
    [sx * 0.5, sy * 0.5, -sz * 0.5],
    [sx * 0.5, sy * 0.5, sz * 0.5],
    [-sx * 0.5, sy * 0.5, sz * 0.5],
  ];
  const pts = local.map((p): Vec3 => {
    const r = rotateY(p, yaw);
    return [cx + r[0], cy + r[1], cz + r[2]];
  });
  const defs: Array<{ n: Vec3; idx: [number, number, number, number] }> = [
    { n: [0, 0, 1], idx: [3, 2, 6, 7] },
    { n: [0, 0, -1], idx: [1, 0, 4, 5] },
    { n: [1, 0, 0], idx: [2, 1, 5, 6] },
    { n: [-1, 0, 0], idx: [0, 3, 7, 4] },
    { n: [0, 1, 0], idx: [4, 7, 6, 5] },
    { n: [0, -1, 0], idx: [3, 0, 1, 2] },
  ];
  const faces: Face3d[] = [];
  for (const def of defs) {
    const n = rotateY(def.n, yaw);
    const fp = def.idx.map((i) => pts[i]!);
    const center: Vec3 = [
      (fp[0]![0] + fp[1]![0] + fp[2]![0] + fp[3]![0]) * 0.25,
      (fp[0]![1] + fp[1]![1] + fp[2]![1] + fp[3]![1]) * 0.25,
      (fp[0]![2] + fp[1]![2] + fp[2]![2] + fp[3]![2]) * 0.25,
    ];
    if (dot(n, sub(center, cam.pos)) <= 0) continue;
    faces.push({ normal: n, pts: fp, center, depth: cameraDepth(cam, center) });
  }
  faces.sort((a, b) => b.depth - a.depth);
  for (const face of faces) {
    const projected = projectPolygon(cam, face.pts);
    if (projected.length < 3) continue;
    const dist = Math.hypot(face.center[0] - cam.pos[0], face.center[1] - cam.pos[1], face.center[2] - cam.pos[2]);
    const haze = hazeForDistance(dist);
    const base = face.normal[1] > 0.7 && spec.topColor ? spec.topColor : spec.color;
    const col = sunlitColor(base, face.normal, haze, spec.bias ?? 0);
    fillPolygon(ctx, projected, css(col, spec.alpha ?? 1));
  }
}

export function drawPoly3d(ctx: Ctx, cam: CameraState, pts: readonly Vec3[], color: string): void {
  fillPolygon(ctx, projectPolygon(cam, pts), color);
}

export function drawLine3d(ctx: Ctx, cam: CameraState, a: Vec3, b: Vec3, color: string, widthMeters: number): void {
  const seg = projectSegment(cam, a, b);
  if (!seg) return;
  const depth = (seg[0].depth + seg[1].depth) * 0.5;
  const w = Math.max(0.7, (widthMeters * cam.focal) / depth);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(seg[0].x, seg[0].y);
  ctx.lineTo(seg[1].x, seg[1].y);
  ctx.stroke();
  ctx.restore();
}

export function shade(base: Rgb, normal: Vec3, distance: number, bias = 0): Rgb {
  return sunlitColor(base, normalize(normal), hazeForDistance(distance), bias);
}
