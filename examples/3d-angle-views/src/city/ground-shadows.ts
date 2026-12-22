import type { CameraState, Ctx, Vec3 } from "../engine/math.ts";
import {
  SUN_DIR,
  TAU,
  fillPolygon,
  hash,
  projectPolygon,
  projectSegment,
} from "../engine/math.ts";
import { boyXAt } from "../engine/motion.ts";
import { BENCHES, BUS_SHELTER, LAMPS, PLANTERS, TRAFFIC_SIGNAL_NEAR, TREES } from "./furniture-layout.ts";

function shadowOf(p: Vec3, y = 0.008): Vec3 {
  const t = p[1] / SUN_DIR[1];
  return [p[0] - SUN_DIR[0] * t, y, p[2] - SUN_DIR[2] * t];
}

function groundCircle(cx: number, cz: number, r: number, y = 0.008, n = 14): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * TAU;
    pts.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]);
  }
  return pts;
}

function clipGroundRegion(ctx: Ctx, cam: CameraState, boyX: number): void {
  ctx.beginPath();
  const xs = [boyX - 34, boyX - 26, boyX - 18, boyX - 10, boyX - 2, boyX + 6, boyX + 14, boyX + 22, boyX + 30, boyX + 38];
  const zs = [-7.45, 2.2, 12.1, 15.7];
  for (let zi = 0; zi < zs.length - 1; zi += 1) {
    for (let xi = 0; xi < xs.length - 1; xi += 1) {
      const quad: Vec3[] = [
        [xs[xi]!, 0.005, zs[zi]!],
        [xs[xi + 1]!, 0.005, zs[zi]!],
        [xs[xi + 1]!, 0.005, zs[zi + 1]!],
        [xs[xi]!, 0.005, zs[zi + 1]!],
      ];
      const pts = projectPolygon(cam, quad);
      if (pts.length < 3) continue;
      ctx.moveTo(pts[0]!.x, pts[0]!.y);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i]!.x, pts[i]!.y);
      ctx.closePath();
    }
  }
  ctx.clip();
}

export function drawStaticGroundShadows(ctx: Ctx, cam: CameraState, time: number): void {
  const boyX = boyXAt(time);
  ctx.save();
  clipGroundRegion(ctx, cam, boyX);

  for (const tree of TREES) {
    const d = Math.hypot(tree.x - cam.pos[0], tree.z - cam.pos[2]);
    if (d > 44) continue;
    const scale = tree.scale;
    const baseTop: Vec3 = [tree.x, 3.1 * scale, tree.z];
    const seg = projectSegment(cam, [tree.x, 0.01, tree.z], shadowOf(baseTop));
    if (seg) {
      ctx.strokeStyle = "rgba(34,40,66,0.22)";
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(1.5, (0.22 * scale * cam.focal) / Math.max(1, seg[0].depth));
      ctx.beginPath();
      ctx.moveTo(seg[0].x, seg[0].y);
      ctx.lineTo(seg[1].x, seg[1].y);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(30,38,66,0.15)";
    for (let i = 0; i < 8; i += 1) {
      const ang = hash(tree.seed + i * 3.7) * TAU;
      const rad = 0.22 + hash(tree.seed + i * 5.2 + 1) * 1.05;
      const h = (2.6 + hash(tree.seed + i * 7.1) * 2.1) * scale;
      const world: Vec3 = [tree.x + Math.cos(ang) * rad * scale + Math.sin(time * 0.8 + i) * 0.08, h, tree.z + Math.sin(ang) * rad * scale * 0.8];
      const s = shadowOf(world);
      const r = (0.52 + hash(tree.seed + i * 9.9) * 0.52) * scale;
      fillPolygon(ctx, projectPolygon(cam, groundCircle(s[0], s[2], r, 0.009, 12)), "rgba(30,38,66,0.15)");
      fillPolygon(ctx, projectPolygon(cam, groundCircle(s[0] + 0.1, s[2] - 0.08, r * 0.68, 0.01, 10)), "rgba(26,34,62,0.12)");
    }
  }

  for (const lamp of LAMPS) {
    const d = Math.hypot(lamp.x - cam.pos[0], lamp.z - cam.pos[2]);
    if (d > 44) continue;
    const top: Vec3 = [lamp.x, 6.35, lamp.z];
    const seg = projectSegment(cam, [lamp.x, 0.02, lamp.z], shadowOf(top));
    if (seg) {
      ctx.strokeStyle = "rgba(28,34,58,0.26)";
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(1.4, (0.14 * cam.focal) / Math.max(1, seg[0].depth));
      ctx.beginPath();
      ctx.moveTo(seg[0].x, seg[0].y);
      ctx.lineTo(seg[1].x, seg[1].y);
      ctx.stroke();
    }
    const armTip: Vec3 = [lamp.x, 6.78, lamp.z + -lamp.side * 1.55];
    const armSeg = projectSegment(cam, shadowOf(top), shadowOf(armTip));
    if (armSeg) {
      ctx.strokeStyle = "rgba(28,34,58,0.2)";
      ctx.lineWidth = Math.max(1.2, (0.1 * cam.focal) / Math.max(1, armSeg[0].depth));
      ctx.beginPath();
      ctx.moveTo(armSeg[0].x, armSeg[0].y);
      ctx.lineTo(armSeg[1].x, armSeg[1].y);
      ctx.stroke();
    }
  }

  for (const bench of BENCHES) {
    const d = Math.hypot(bench.x - cam.pos[0], bench.z - cam.pos[2]);
    if (d > 38) continue;
    const s = shadowOf([bench.x + 0.2, 0.55, bench.z]);
    fillPolygon(ctx, projectPolygon(cam, groundCircle(s[0], s[2], 1.15, 0.009, 14)), "rgba(30,36,62,0.18)");
  }

  for (const planter of PLANTERS) {
    const d = Math.hypot(planter.x - cam.pos[0], planter.z - cam.pos[2]);
    if (d > 36) continue;
    const s = shadowOf([planter.x, 0.62, planter.z]);
    const pts = projectPolygon(cam, groundCircle(s[0], s[2], planter.w * 0.72, 0.009, 12));
    fillPolygon(ctx, pts, "rgba(30,36,62,0.17)");
  }

  const sigD = Math.hypot(TRAFFIC_SIGNAL_NEAR.x - cam.pos[0], TRAFFIC_SIGNAL_NEAR.z - cam.pos[2]);
  if (sigD < 34) {
    const seg = projectSegment(cam, [TRAFFIC_SIGNAL_NEAR.x, 0.02, TRAFFIC_SIGNAL_NEAR.z], shadowOf([TRAFFIC_SIGNAL_NEAR.x, 3.5, TRAFFIC_SIGNAL_NEAR.z]));
    if (seg) {
      ctx.strokeStyle = "rgba(28,34,58,0.24)";
      ctx.lineWidth = Math.max(1.4, (0.13 * cam.focal) / Math.max(1, seg[0].depth));
      ctx.beginPath();
      ctx.moveTo(seg[0].x, seg[0].y);
      ctx.lineTo(seg[1].x, seg[1].y);
      ctx.stroke();
    }
  }

  const busD = Math.hypot(BUS_SHELTER.x - cam.pos[0], BUS_SHELTER.z - cam.pos[2]);
  if (busD < 42) {
    const x0 = BUS_SHELTER.x - BUS_SHELTER.length * 0.5;
    const x1 = BUS_SHELTER.x + BUS_SHELTER.length * 0.5;
    const z0 = BUS_SHELTER.z - 0.9;
    const z1 = BUS_SHELTER.z + 0.8;
    const roof: Vec3[] = [
      shadowOf([x0, 2.7, z0]),
      shadowOf([x1, 2.7, z0]),
      shadowOf([x1, 2.7, z1]),
      shadowOf([x0, 2.7, z1]),
    ];
    fillPolygon(ctx, projectPolygon(cam, roof), "rgba(28,34,60,0.22)");
  }

  ctx.restore();
}
