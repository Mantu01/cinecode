import type { CameraState, Ctx, Vec3 } from "../engine/math.ts";
import { SUN_DIR, TAU, add, cameraDepth, fillPolygon, lerp3, projectPoint, projectPolygon, projectSegment, sub } from "../engine/math.ts";
import type { Renderable } from "../engine/renderable.ts";
import { computeBoyPose, type BoyPose } from "./rig.ts";
import {
  JACKET,
  PANTS,
  RIB_PAL,
  SKIN,
  SOCK_PAL,
  drawCapsule3d,
  drawShoe,
  torsoCenter,
} from "./boy-parts.ts";
import { drawBackpack, drawHood, drawTorso } from "./boy-torso.ts";
import { drawHead } from "./boy-head.ts";

interface Part {
  readonly depth: number;
  readonly draw: () => void;
}

function sunScreenVector(cam: CameraState, center: Vec3): [number, number] {
  const a = projectPoint(cam, center);
  const b = projectPoint(cam, [center[0] + SUN_DIR[0] * 0.6, center[1] + SUN_DIR[1] * 0.6, center[2] + SUN_DIR[2] * 0.6]);
  if (!a || !b) return [-0.7, -0.7];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return [dx / len, dy / len];
}

function shadowOf(p: Vec3): Vec3 {
  const t = p[1] / SUN_DIR[1];
  return [p[0] - SUN_DIR[0] * t, 0.013, p[2] - SUN_DIR[2] * t];
}

function shadowCapsule(ctx: Ctx, cam: CameraState, a: Vec3, b: Vec3, rA: number, rB: number, alpha: number): void {
  const seg = projectSegment(cam, shadowOf(a), shadowOf(b));
  if (!seg) return;
  const depth = (seg[0].depth + seg[1].depth) * 0.5;
  const w = ((rA + rB) * cam.focal) / Math.max(0.5, depth);
  ctx.save();
  ctx.strokeStyle = `rgba(28,34,62,${alpha})`;
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1.5, w);
  ctx.beginPath();
  ctx.moveTo(seg[0].x, seg[0].y);
  ctx.lineTo(seg[1].x, seg[1].y);
  ctx.stroke();
  ctx.restore();
}

function drawContactShadow(ctx: Ctx, cam: CameraState, pose: BoyPose): void {
  const c = projectPoint(cam, [pose.x, 0.01, pose.z]);
  const px = projectPoint(cam, [pose.x + 0.56, 0.01, pose.z]);
  const pz = projectPoint(cam, [pose.x, 0.01, pose.z + 0.36]);
  if (!c || !px || !pz) return;
  const ux = px.x - c.x;
  const uy = px.y - c.y;
  const vx = pz.x - c.x;
  const vy = pz.y - c.y;
  const rx = Math.hypot(ux, uy) || 1;
  const ry = Math.abs(ux * vy - uy * vx) / rx || rx;
  const rot = Math.atan2(uy, ux);
  ctx.beginPath();
  ctx.ellipse(c.x, c.y, rx, ry, rot, 0, TAU);
  const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, rx);
  g.addColorStop(0, "rgba(22,28,52,0.42)");
  g.addColorStop(0.5, "rgba(22,28,52,0.27)");
  g.addColorStop(0.8, "rgba(22,28,52,0.1)");
  g.addColorStop(1, "rgba(22,28,52,0)");
  ctx.fillStyle = g;
  ctx.fill();
}

function drawBoyShadow(ctx: Ctx, cam: CameraState, pose: BoyPose): void {
  const soft = 0.1;
  const core = 0.2;
  drawContactShadow(ctx, cam, pose);
  for (const [a, b, ra, rb] of [
    [pose.pelvis, pose.chest, 0.2, 0.22],
    [pose.hipL, pose.kneeL, 0.09, 0.07],
    [pose.kneeL, pose.ankleL, 0.07, 0.055],
    [pose.hipR, pose.kneeR, 0.09, 0.07],
    [pose.kneeR, pose.ankleR, 0.07, 0.055],
    [pose.ankleL, pose.toeL, 0.055, 0.05],
    [pose.ankleR, pose.toeR, 0.055, 0.05],
    [pose.shoulderL, pose.elbowL, 0.07, 0.06],
    [pose.elbowL, pose.wristL, 0.06, 0.05],
    [pose.shoulderR, pose.elbowR, 0.07, 0.06],
    [pose.elbowR, pose.wristR, 0.06, 0.05],
    [pose.neck, pose.head, 0.11, 0.12],
  ] as const) {
    shadowCapsule(ctx, cam, a, b, ra * 1.55, rb * 1.55, soft);
    shadowCapsule(ctx, cam, a, b, ra, rb, core);
  }
  const headShadow = projectPoint(cam, shadowOf(pose.head));
  if (headShadow) {
    const r = (0.135 * cam.focal) / headShadow.depth;
    ctx.fillStyle = "rgba(28,34,62,0.22)";
    ctx.beginPath();
    ctx.ellipse(headShadow.x, headShadow.y, r * 1.25, r * 0.8, 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  const packCenter: Vec3 = [
    pose.chest[0] - pose.forwardAxis[0] * 0.175,
    pose.chest[1] - 0.085,
    pose.chest[2] - pose.forwardAxis[2] * 0.175,
  ];
  shadowCapsule(ctx, cam, packCenter, add(packCenter, [0, 0.2, 0]), 0.15, 0.15, core * 0.8);
}

function drawBoy(ctx: Ctx, cam: CameraState, pose: BoyPose): void {
  const center = torsoCenter(pose);
  const sun = sunScreenVector(cam, center);
  drawBoyShadow(ctx, cam, pose);
  const parts: Part[] = [];
  const addPart = (depth: number, draw: () => void): void => {
    parts.push({ depth, draw });
  };

  addPart(cameraDepth(cam, center), () => drawTorso(ctx, cam, pose, sun));
  const hoodCenter: Vec3 = [
    pose.chest[0] - pose.forwardAxis[0] * 0.105,
    pose.chest[1] - 0.005,
    pose.chest[2] - pose.forwardAxis[2] * 0.105,
  ];
  addPart(cameraDepth(cam, hoodCenter), () => drawHood(ctx, cam, pose, sun));
  const packCenter: Vec3 = [
    pose.chest[0] - pose.forwardAxis[0] * 0.175,
    pose.chest[1] - 0.085,
    pose.chest[2] - pose.forwardAxis[2] * 0.175,
  ];
  addPart(cameraDepth(cam, packCenter), () => drawBackpack(ctx, cam, pose, sun));
  addPart(cameraDepth(cam, pose.head), () => drawHead(ctx, cam, pose, sun));

  const leg = (hip: Vec3, knee: Vec3, ankle: Vec3, heel: Vec3, toe: Vec3): void => {
    addPart(cameraDepth(cam, lerp3(hip, knee, 0.5)), () => drawCapsule3d(ctx, cam, hip, knee, 0.084, 0.064, PANTS, sun));
    const cuff = lerp3(knee, ankle, 0.9);
    addPart(cameraDepth(cam, lerp3(knee, ankle, 0.45)), () => drawCapsule3d(ctx, cam, knee, cuff, 0.062, 0.048, PANTS, sun));
    addPart(cameraDepth(cam, lerp3(cuff, ankle, 0.5)), () => drawCapsule3d(ctx, cam, cuff, ankle, 0.039, 0.036, SOCK_PAL, sun));
    addPart(cameraDepth(cam, lerp3(heel, toe, 0.5)), () => drawShoe(ctx, cam, heel, toe, sun));
  };
  leg(pose.hipL, pose.kneeL, pose.ankleL, pose.heelL, pose.toeL);
  leg(pose.hipR, pose.kneeR, pose.ankleR, pose.heelR, pose.toeR);

  const arm = (shoulder: Vec3, elbow: Vec3, wrist: Vec3, hand: Vec3, side: number): void => {
    addPart(cameraDepth(cam, lerp3(shoulder, elbow, 0.5)), () => drawCapsule3d(ctx, cam, shoulder, elbow, 0.06, 0.051, JACKET, sun));
    addPart(cameraDepth(cam, lerp3(elbow, wrist, 0.5)), () => drawCapsule3d(ctx, cam, elbow, wrist, 0.05, 0.041, JACKET, sun));
    const cuffA = lerp3(elbow, wrist, 0.84);
    addPart(cameraDepth(cam, lerp3(cuffA, wrist, 0.5)), () => drawCapsule3d(ctx, cam, cuffA, wrist, 0.044, 0.04, RIB_PAL, sun));
    addPart(cameraDepth(cam, hand), () => {
      drawCapsule3d(ctx, cam, wrist, hand, 0.036, 0.031, SKIN, sun);
      const dir = sub(hand, wrist);
      const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      const thumbBase: Vec3 = [wrist[0] + (dir[0] / len) * 0.027, wrist[1] + (dir[1] / len) * 0.027 - 0.005, wrist[2] + (dir[2] / len) * 0.027 + side * 0.022];
      const thumbTip: Vec3 = [thumbBase[0] + 0.018, thumbBase[1] - 0.032, thumbBase[2] + side * 0.018];
      drawCapsule3d(ctx, cam, thumbBase, thumbTip, 0.018, 0.014, SKIN, sun);
    });
  };
  arm(pose.shoulderL, pose.elbowL, pose.wristL, pose.handL, -1);
  arm(pose.shoulderR, pose.elbowR, pose.wristR, pose.handR, 1);

  parts.sort((a, b) => b.depth - a.depth);
  for (const part of parts) part.draw();
}

export function getBoyRenderable(ctx: Ctx, cam: CameraState, time: number): Renderable {
  const pose = computeBoyPose(time);
  const center = torsoCenter(pose);
  return {
    depth: cameraDepth(cam, center),
    kind: "boy",
    draw: () => drawBoy(ctx, cam, pose),
  };
}
