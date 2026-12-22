import type { CameraState, Ctx, ScreenPoint, Vec3 } from "../engine/math.ts";
import {
  HAZE_COLOR,
  TAU,
  clamp,
  convexHull,
  css,
  fillPolygon,
  lerp,
  mixRgb,
  projectPoint,
} from "../engine/math.ts";
import {
  JACKET,
  LEATHER,
  PACK_DARK,
  PACK_PAL,
  TEE_PAL,
  bodyFrontness,
  depthHaze,
  fillHullGradient,
  ringPoint,
  strokeWorldPath,
  torsoHull,
  type TorsoPose,
} from "./boy-parts.ts";

function clipHull(ctx: Ctx, hull: readonly ScreenPoint[]): void {
  ctx.beginPath();
  hull.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.clip();
}

export function drawTorso(ctx: Ctx, cam: CameraState, pose: TorsoPose, sun: readonly [number, number]): void {
  const hull = torsoHull(cam, pose);
  if (hull.length < 3) return;
  const mid: Vec3 = [(pose.pelvis[0] + pose.chest[0]) * 0.5, (pose.pelvis[1] + pose.chest[1]) * 0.5, (pose.pelvis[2] + pose.chest[2]) * 0.5];
  const depth = projectPoint(cam, mid)?.depth ?? 5;
  const haze = depthHaze(depth);
  const ppm = cam.focal / Math.max(0.5, depth);
  fillHullGradient(ctx, hull, JACKET, sun, depth, cam);
  const frontness = bodyFrontness(pose, cam);
  ctx.save();
  clipHull(ctx, hull);

  const hemPts: ScreenPoint[] = [];
  for (const yOff of [-0.045, 0.03]) {
    for (let i = 0; i < 12; i += 1) {
      const p = projectPoint(cam, ringPoint(pose, yOff, yOff < 0 ? 0.159 : 0.164, 0.108, (i / 12) * TAU));
      if (p) hemPts.push(p);
    }
  }
  fillPolygon(ctx, convexHull(hemPts), css(mixRgb([96, 56, 28], HAZE_COLOR, haze), 0.95));

  if (frontness > 0.2) {
    const ys = [0.015, 0.14, 0.27, 0.38, 0.46];
    const ws = [0.04, 0.046, 0.052, 0.054, 0.036];
    const ds = [0.108, 0.112, 0.12, 0.126, 0.106];
    const left: ScreenPoint[] = [];
    const right: ScreenPoint[] = [];
    const center: ScreenPoint[] = [];
    for (let i = 0; i < ys.length; i += 1) {
      const y = ys[i]!;
      const w = ws[i]!;
      const d = ds[i]!;
      const t = clamp(y / 0.455, 0, 1);
      const cx = lerp(pose.pelvis[0], pose.chest[0], t);
      const cy = pose.pelvis[1] + y;
      const cz = lerp(pose.pelvis[2], pose.chest[2], t);
      const cc: Vec3 = [cx + pose.forwardAxis[0] * d, cy, cz + pose.forwardAxis[2] * d];
      const l = projectPoint(cam, [cc[0] - pose.rightAxis[0] * w, cy, cc[2] - pose.rightAxis[2] * w]);
      const c = projectPoint(cam, cc);
      const r = projectPoint(cam, [cc[0] + pose.rightAxis[0] * w, cy, cc[2] + pose.rightAxis[2] * w]);
      if (l) left.push(l);
      if (c) center.push(c);
      if (r) right.push(r);
    }
    if (left.length >= 3 && right.length >= 3) {
      const strip = [...left, ...[...right].reverse()];
      const g = ctx.createLinearGradient(strip[0]!.x, strip[0]!.y, strip[strip.length - 1]!.x, strip[strip.length - 1]!.y);
      g.addColorStop(0, css(mixRgb(TEE_PAL.shade, HAZE_COLOR, haze)));
      g.addColorStop(0.5, css(mixRgb(TEE_PAL.base, HAZE_COLOR, haze)));
      g.addColorStop(1, css(mixRgb(TEE_PAL.light, HAZE_COLOR, haze)));
      fillPolygon(ctx, strip, g);
      ctx.save();
      ctx.strokeStyle = "rgba(74, 42, 22, 0.7)";
      ctx.lineWidth = Math.max(1.1, 0.014 * ppm);
      ctx.lineCap = "round";
      ctx.beginPath();
      left.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.beginPath();
      right.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.restore();
      if (center.length >= 2 && frontness > 0.55) {
        ctx.save();
        ctx.strokeStyle = "rgba(164, 152, 132, 0.55)";
        ctx.lineWidth = Math.max(1, 0.009 * ppm);
        ctx.beginPath();
        center.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  if (frontness > 0.04) {
    for (const side of [-1, 1]) {
      const pts: Vec3[] = [];
      const ys = [0.478, 0.4, 0.3, 0.18, 0.06];
      const cs = [0.108, 0.125, 0.135, 0.142, 0.14];
      for (let i = 0; i < ys.length; i += 1) {
        const t = clamp(ys[i]! / 0.455, 0, 1);
        const cx = lerp(pose.pelvis[0], pose.chest[0], t);
        const cy = pose.pelvis[1] + ys[i]!;
        const cz = lerp(pose.pelvis[2], pose.chest[2], t);
        const depthOff = 0.105 + 0.014 * Math.sin(t * Math.PI);
        pts.push([
          cx + pose.rightAxis[0] * cs[i]! * side + pose.forwardAxis[0] * depthOff,
          cy,
          cz + pose.rightAxis[2] * cs[i]! * side + pose.forwardAxis[2] * depthOff,
        ]);
      }
      strokeWorldPath(ctx, cam, pts, css(mixRgb(PACK_DARK, JACKET.shade, 0.35), 0.88), 0.032);
      const buckle = projectPoint(cam, pts[2]!);
      if (buckle) {
        const bw = Math.max(2, 0.03 * ppm);
        const bh = Math.max(2, 0.022 * ppm);
        ctx.fillStyle = css(mixRgb(LEATHER, HAZE_COLOR, haze));
        ctx.fillRect(buckle.x - bw * 0.5, buckle.y - bh * 0.5, bw, bh);
      }
    }
  }

  if (frontness > 0.16) {
    for (const side of [-1, 1]) {
      const a = ringPoint(pose, 0.125, 0.163, 0.116, side * 0.92);
      const b = ringPoint(pose, 0.125, 0.182, 0.114, side * 0.36);
      strokeWorldPath(ctx, cam, [a, b], "rgba(74, 42, 20, 0.42)", 0.013);
    }
  }

  const topPts: ScreenPoint[] = [];
  for (let i = 0; i < 10; i += 1) {
    const p = projectPoint(cam, ringPoint(pose, 0.47, 0.15, 0.1, (i / 10) * TAU));
    if (p) topPts.push(p);
  }
  if (topPts.length >= 3) {
    ctx.save();
    ctx.globalAlpha = 0.22;
    fillPolygon(ctx, convexHull(topPts), css(mixRgb(JACKET.hi, HAZE_COLOR, haze)));
    ctx.restore();
  }
  ctx.restore();
}

export function drawHood(ctx: Ctx, cam: CameraState, pose: TorsoPose, sun: readonly [number, number]): void {
  const center: Vec3 = [
    pose.chest[0] - pose.forwardAxis[0] * 0.1,
    pose.chest[1] - 0.02,
    pose.chest[2] - pose.forwardAxis[2] * 0.1,
  ];
  const pts: ScreenPoint[] = [];
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * TAU;
    const lat = Math.cos(a) * 0.135;
    const up = Math.sin(a) * 0.085 + 0.035;
    const fwd = -Math.abs(Math.sin(a)) * 0.018 + 0.015;
    const p = projectPoint(cam, [
      center[0] + pose.rightAxis[0] * lat + pose.forwardAxis[0] * fwd,
      center[1] + up,
      center[2] + pose.rightAxis[2] * lat + pose.forwardAxis[2] * fwd,
    ]);
    if (p) pts.push(p);
  }
  const hull = convexHull(pts);
  if (hull.length < 3) return;
  const depth = projectPoint(cam, center)?.depth ?? 5;
  fillHullGradient(ctx, hull, { shade: JACKET.shade, base: JACKET.base, light: JACKET.light, hi: JACKET.hi }, sun, depth, cam);
  ctx.save();
  clipHull(ctx, hull);
  const inner = ringPoint(pose, 0.44, 0.055, 0.095, 0);
  strokeWorldPath(ctx, cam, [inner, center], "rgba(82,46,22,0.45)", 0.02);
  ctx.restore();
}

export function drawBackpack(ctx: Ctx, cam: CameraState, pose: TorsoPose, sun: readonly [number, number]): void {
  const cx: Vec3 = [
    pose.chest[0] - pose.forwardAxis[0] * 0.168,
    pose.chest[1] - 0.1,
    pose.chest[2] - pose.forwardAxis[2] * 0.168,
  ];
  const halfLat = 0.136;
  const halfVert = 0.19;
  const halfDepth = 0.088;
  const pts: ScreenPoint[] = [];
  const levels = [-1, -0.55, 0, 0.55, 1];
  for (const ly of levels) {
    const wf = ly === 0 ? 1 : ly === -1 || ly === 1 ? 0.74 : 0.94;
    const df = ly === 0 ? 1 : 0.88;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const p = projectPoint(cam, [
          cx[0] + pose.rightAxis[0] * sx * halfLat * wf + pose.forwardAxis[0] * sz * halfDepth * df,
          cx[1] + ly * halfVert,
          cx[2] + pose.rightAxis[2] * sx * halfLat * wf + pose.forwardAxis[2] * sz * halfDepth * df,
        ]);
        if (p) pts.push(p);
      }
    }
  }
  const hull = convexHull(pts);
  if (hull.length < 3) return;
  const depth = projectPoint(cam, cx)?.depth ?? 5;
  const haze = depthHaze(depth);
  fillHullGradient(ctx, hull, PACK_PAL, sun, depth, cam);
  ctx.save();
  clipHull(ctx, hull);
  const outer = (lx: number, ly: number, extra = 0): Vec3 => [
    cx[0] + pose.rightAxis[0] * lx - pose.forwardAxis[0] * (halfDepth + 0.006 + extra),
    cx[1] + ly,
    cx[2] + pose.rightAxis[2] * lx - pose.forwardAxis[2] * (halfDepth + 0.006 + extra),
  ];
  const pocket = [outer(-0.088, -0.105), outer(0.088, -0.105), outer(0.088, 0.022), outer(-0.088, 0.022)].map((w) => projectPoint(cam, w));
  if (pocket.every((p): p is ScreenPoint => p !== null)) {
    const g = ctx.createLinearGradient(pocket[0]!.x, pocket[0]!.y, pocket[2]!.x, pocket[2]!.y);
    g.addColorStop(0, css(mixRgb(PACK_DARK, HAZE_COLOR, haze)));
    g.addColorStop(1, css(mixRgb([56, 110, 100], HAZE_COLOR, haze)));
    fillPolygon(ctx, pocket, g);
    strokeWorldPath(ctx, cam, [outer(-0.088, 0.022), outer(0.088, 0.022)], css(mixRgb(LEATHER, HAZE_COLOR, haze), 0.95), 0.014);
    const pull = projectPoint(cam, outer(0.055, 0.028));
    if (pull) {
      ctx.fillStyle = css(mixRgb(LEATHER, HAZE_COLOR, haze));
      ctx.beginPath();
      ctx.arc(pull.x, pull.y, Math.max(1.2, (0.014 * cam.focal) / pull.depth), 0, TAU);
      ctx.fill();
    }
  }
  const patch = [outer(-0.03, -0.082), outer(0.03, -0.082), outer(0.03, -0.046), outer(-0.03, -0.046)].map((w) => projectPoint(cam, w));
  if (patch.every((p): p is ScreenPoint => p !== null)) {
    fillPolygon(ctx, patch, css(mixRgb(LEATHER, HAZE_COLOR, haze), 0.9));
  }
  ctx.restore();
  for (const side of [-0.05, 0.05]) {
    strokeWorldPath(ctx, cam, [outer(side, halfVert - 0.012), outer(side, halfVert + 0.065)], css(mixRgb(PACK_DARK, HAZE_COLOR, haze), 0.95), 0.022);
  }
  strokeWorldPath(ctx, cam, [outer(-0.052, halfVert + 0.062), outer(0.052, halfVert + 0.062)], css(mixRgb(PACK_DARK, HAZE_COLOR, haze), 0.95), 0.02);
}
