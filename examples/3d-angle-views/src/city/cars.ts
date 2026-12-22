import type { CameraState, Ctx, Rgb, Vec3 } from "../engine/math.ts";
import {
  HAZE_COLOR,
  SUN_DIR,
  TAU,
  cameraDepth,
  clamp,
  css,
  dot,
  fillPolygon,
  hazeForDistance,
  mixRgb,
  projectPoint,
  projectPolygon,
  sub,
  sunlitColor,
} from "../engine/math.ts";
import { drawBox3d } from "../engine/draw3d.ts";
import type { Renderable } from "../engine/renderable.ts";
import { boyXAt } from "../engine/motion.ts";

export interface CarSpec {
  readonly id: string;
  readonly kind: "sedan" | "suv" | "taxi" | "hatch";
  readonly color: Rgb;
  readonly laneZ: number;
  readonly dir: number;
  readonly speed: number;
  readonly startX: number;
  readonly passTime: number;
}

function startFor(passTime: number, laneZ: number, dir: number, speed: number): number {
  return boyXAt(passTime) - dir * speed * passTime;
}

export const CARS: readonly CarSpec[] = [
  { id: "taxi", kind: "taxi", color: [236, 178, 46], laneZ: 8.0, dir: 1, speed: 7.2, startX: startFor(2.5, 8.0, 1, 7.2), passTime: 2.5 },
  { id: "suv", kind: "suv", color: [228, 226, 220], laneZ: 5.0, dir: -1, speed: 6.2, startX: startFor(4.5, 5.0, -1, 6.2), passTime: 4.5 },
  { id: "red", kind: "sedan", color: [188, 56, 50], laneZ: 10.7, dir: 1, speed: 8.3, startX: startFor(6.5, 10.7, 1, 8.3), passTime: 6.5 },
  { id: "teal", kind: "hatch", color: [46, 124, 132], laneZ: 8.0, dir: 1, speed: 8.9, startX: startFor(8.7, 8.0, 1, 8.9), passTime: 8.7 },
  { id: "silver", kind: "sedan", color: [158, 164, 170], laneZ: 10.7, dir: 1, speed: 7.6, startX: startFor(1.1, 10.7, 1, 7.6), passTime: 1.1 },
];

interface CarFace {
  readonly pts: Vec3[];
  readonly normal: Vec3;
  readonly color: Rgb;
  readonly alpha: number;
  readonly emissive: boolean;
  readonly depth: number;
  readonly bias: number;
}

const GLASS_A: Rgb = [52, 78, 104];
const GLASS_B: Rgb = [156, 192, 214];

function carXAt(car: CarSpec, time: number): number {
  return car.startX + car.dir * car.speed * time;
}

function addFace(cam: CameraState, faces: CarFace[], pts: Vec3[], normal: Vec3, color: Rgb, alpha = 1, emissive = false, bias = 0.04): void {
  const n = pts.length;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const p of pts) {
    cx += p[0] / n;
    cy += p[1] / n;
    cz += p[2] / n;
  }
  if (!emissive && dot(normal, sub(cam.pos, [cx, cy, cz])) <= 0) return;
  faces.push({ pts, normal, color, alpha, emissive, depth: cameraDepth(cam, [cx, cy, cz]), bias });
}

function drawCar(ctx: Ctx, cam: CameraState, car: CarSpec, time: number): void {
  const x = carXAt(car, time);
  const dir = car.dir;
  const zc = car.laneZ;
  const dist = Math.hypot(x - cam.pos[0], cam.pos[2] - zc);
  if (dist > 95) return;
  const haze = hazeForDistance(Math.max(8, dist));
  const isSuv = car.kind === "suv";
  const isHatch = car.kind === "hatch";
  const length = isSuv ? 4.5 : isHatch ? 3.85 : 4.35;
  const halfL = length * 0.5;
  const bodyTop = isSuv ? 1.02 : 0.95;
  const roofY = isSuv ? 1.62 : 1.44;
  const wheelR = isSuv ? 0.4 : 0.34;
  const bottom = 0.29;
  const cabinRear = isHatch ? -halfL + 0.26 : -halfL + 0.66;
  const cabinFront = isSuv ? 0.82 : 0.58;
  const roofRear = isHatch ? -halfL + 0.48 : -halfL + 0.94;
  const roofFront = isSuv ? 0.32 : 0.16;
  const W = (lx: number, ly: number, lz: number): Vec3 => [x + dir * lx, ly, zc + lz];
  const N = (nx: number, ny: number, nz: number): Vec3 => [dir * nx, ny, nz];

  const shadowPts: Vec3[] = [];
  const sh = (p: Vec3): Vec3 => {
    const t = p[1] / SUN_DIR[1];
    return [p[0] - SUN_DIR[0] * t, 0.014, p[2] - SUN_DIR[2] * t];
  };
  for (const corner of [W(-halfL, 0.05, -0.95), W(halfL, 0.05, -0.95), W(halfL, 0.05, 0.95), W(-halfL, 0.05, 0.95)]) {
    shadowPts.push(sh(corner));
  }
  fillPolygon(ctx, projectPolygon(cam, shadowPts), "rgba(24,28,48,0.36)");
  const spread: Vec3[] = shadowPts.map((p) => [p[0] + dir * 0.18, 0.013, p[2] - 0.16]);
  fillPolygon(ctx, projectPolygon(cam, spread), "rgba(24,28,48,0.18)");

  const faces: CarFace[] = [];
  const body = car.color;
  const hw = 0.9;
  const rearW = 0.82;
  const frontW = 0.84;

  addFace(cam, faces, [W(-halfL, bottom, hw), W(halfL, bottom, hw), W(halfL, bodyTop, hw * 0.96), W(-halfL, bodyTop, hw * 0.96)], N(0, 0, 1), body, 1, false, 0.06);
  addFace(cam, faces, [W(halfL, bottom, -hw), W(-halfL, bottom, -hw), W(-halfL, bodyTop, -hw * 0.96), W(halfL, bodyTop, -hw * 0.96)], N(0, 0, -1), body, 1, false, 0.02);
  addFace(cam, faces, [W(-halfL, bodyTop, hw * 0.95), W(halfL, bodyTop, hw * 0.95), W(halfL, bodyTop, -hw * 0.95), W(-halfL, bodyTop, -hw * 0.95)], N(0, 1, 0), body, 1, false, 0.08);
  addFace(cam, faces, [W(-halfL, bottom, -frontW), W(-halfL, bottom, frontW), W(-halfL, bodyTop, frontW), W(-halfL, bodyTop, -frontW)], N(-1, 0, 0), body, 1, false, 0.02);
  addFace(cam, faces, [W(halfL, bottom, frontW), W(halfL, bottom, -frontW), W(halfL, bodyTop, -frontW), W(halfL, bodyTop, frontW)], N(1, 0, 0), body, 1, false, 0.04);
  addFace(cam, faces, [W(-halfL, bottom, -rearW), W(halfL, bottom, -frontW), W(halfL, bottom, frontW), W(-halfL, bottom, rearW)], N(0, -1, 0), mixRgb(body, [20, 20, 24], 0.7), 1, false, -0.1);

  addFace(cam, faces, [W(-halfL + 0.02, bottom + 0.04, hw + 0.012), W(halfL - 0.02, bottom + 0.04, hw + 0.012), W(halfL - 0.02, bottom + 0.19, hw + 0.012), W(-halfL + 0.02, bottom + 0.19, hw + 0.012)], N(0, 0.1, 1), mixRgb(body, [24, 24, 28], 0.72), 1, false, 0);
  addFace(cam, faces, [W(halfL - 0.02, bottom + 0.04, -hw - 0.012), W(-halfL + 0.02, bottom + 0.04, -hw - 0.012), W(-halfL + 0.02, bottom + 0.19, -hw - 0.012), W(halfL - 0.02, bottom + 0.19, -hw - 0.012)], N(0, 0.1, -1), mixRgb(body, [24, 24, 28], 0.72), 1, false, 0);

  const cabBottomL: Vec3[] = [W(cabinRear, bodyTop, hw * 0.9), W(cabinFront, bodyTop, hw * 0.9), W(roofFront, roofY, 0.69), W(roofRear, roofY, 0.69)];
  const cabBottomR: Vec3[] = [W(cabinFront, bodyTop, -hw * 0.9), W(cabinRear, bodyTop, -hw * 0.9), W(roofRear, roofY, -0.69), W(roofFront, roofY, -0.69)];
  addFace(cam, faces, cabBottomL, N(0.1, 0.2, 1), body, 1, false, 0.05);
  addFace(cam, faces, cabBottomR, N(0.1, 0.2, -1), body, 1, false, 0.02);

  const sideWinL: Vec3[] = [W(cabinRear + 0.08, bodyTop + 0.06, hw * 0.9 + 0.015), W(cabinFront - 0.07, bodyTop + 0.06, hw * 0.9 + 0.015), W(roofFront - 0.05, roofY - 0.08, 0.7 + 0.015), W(roofRear + 0.06, roofY - 0.08, 0.7 + 0.015)];
  const sideWinR: Vec3[] = [W(cabinFront - 0.07, bodyTop + 0.06, -hw * 0.9 - 0.015), W(cabinRear + 0.08, bodyTop + 0.06, -hw * 0.9 - 0.015), W(roofRear + 0.06, roofY - 0.08, -0.7 - 0.015), W(roofFront - 0.05, roofY - 0.08, -0.7 - 0.015)];
  const glassCol = mixRgb(GLASS_A, GLASS_B, 0.35);
  addFace(cam, faces, sideWinL, N(0, 0.25, 1), glassCol, 0.96, false, 0.14);
  addFace(cam, faces, sideWinR, N(0, 0.25, -1), glassCol, 0.96, false, 0.12);

  const windshield: Vec3[] = [W(cabinFront, bodyTop + 0.02, 0.78), W(cabinFront, bodyTop + 0.02, -0.78), W(roofFront, roofY - 0.06, -0.66), W(roofFront, roofY - 0.06, 0.66)];
  addFace(cam, faces, windshield, N(0.82, 0.57, 0), mixRgb(GLASS_A, GLASS_B, 0.58), 0.97, false, 0.18);
  const rearWin: Vec3[] = [W(cabinRear, bodyTop + 0.02, -0.78), W(cabinRear, bodyTop + 0.02, 0.78), W(roofRear, roofY - 0.06, 0.66), W(roofRear, roofY - 0.06, -0.66)];
  addFace(cam, faces, rearWin, N(-0.8, 0.6, 0), mixRgb(GLASS_A, [34, 46, 66], 0.4), 0.96, false, 0.1);
  addFace(cam, faces, [W(roofRear, roofY, 0.7), W(roofFront, roofY, 0.7), W(roofFront, roofY, -0.7), W(roofRear, roofY, -0.7)], N(0, 1, 0), mixRgb(body, [255, 255, 255], 0.05), 1, false, 0.1);

  const sideStripe = car.kind === "taxi";
  if (sideStripe) {
    addFace(cam, faces, [W(-halfL + 0.08, 0.55, hw + 0.016), W(halfL - 0.08, 0.55, hw + 0.016), W(halfL - 0.08, 0.68, hw + 0.016), W(-halfL + 0.08, 0.68, hw + 0.016)], N(0, 0, 1), [30, 30, 34], 0.94, false, 0.05);
    addFace(cam, faces, [W(halfL - 0.08, 0.55, -hw - 0.016), W(-halfL + 0.08, 0.55, -hw - 0.016), W(-halfL + 0.08, 0.68, -hw - 0.016), W(halfL - 0.08, 0.68, -hw - 0.016)], N(0, 0, -1), [30, 30, 34], 0.94, false, 0.05);
  }

  const lightColor: Rgb = [255, 240, 204];
  for (const s of [-1, 1]) {
    addFace(cam, faces, [W(halfL + 0.02, 0.62, s * 0.32), W(halfL + 0.02, 0.62, s * 0.7), W(halfL + 0.02, 0.78, s * 0.68), W(halfL + 0.02, 0.78, s * 0.32)], N(1, 0, 0), lightColor, 1, true, 0.35);
    addFace(cam, faces, [W(-halfL - 0.02, 0.64, s * 0.34), W(-halfL - 0.02, 0.64, s * 0.72), W(-halfL - 0.02, 0.8, s * 0.7), W(-halfL - 0.02, 0.8, s * 0.34)], N(-1, 0, 0), [224, 54, 44], 1, true, 0.18);
  }
  addFace(cam, faces, [W(halfL + 0.024, 0.42, -0.2), W(halfL + 0.024, 0.42, 0.2), W(halfL + 0.024, 0.53, 0.2), W(halfL + 0.024, 0.53, -0.2)], N(1, 0, 0), [224, 214, 190], 1, false, 0.2);
  addFace(cam, faces, [W(-halfL - 0.024, 0.42, -0.2), W(-halfL - 0.024, 0.42, 0.2), W(-halfL - 0.024, 0.53, 0.2), W(-halfL - 0.024, 0.53, -0.2)], N(-1, 0, 0), [224, 214, 190], 1, false, 0.2);

  const wheelOffset = isSuv ? 1.42 : 1.34;
  for (const wx of [-wheelOffset, wheelOffset]) {
    for (const wz of [-0.82, 0.82]) {
      const outer: Vec3 = W(wx, wheelR, wz + Math.sign(wz) * 0.07);
      const tirePts: Vec3[] = [];
      const hubPts: Vec3[] = [];
      const n = 14;
      for (let i = 0; i < n; i += 1) {
        const a = (i / n) * TAU;
        tirePts.push([outer[0] + Math.cos(a) * wheelR, wheelR + Math.sin(a) * wheelR, outer[2]]);
        hubPts.push([outer[0] + Math.cos(a) * wheelR * 0.55, wheelR + Math.sin(a) * wheelR * 0.55, outer[2]]);
      }
      const wheelNormal: Vec3 = Math.sign(wz) > 0 ? N(0, 0, 1) : N(0, 0, -1);
      addFace(cam, faces, tirePts, wheelNormal, [26, 27, 31], 1, false, 0);
      addFace(cam, faces, hubPts, wheelNormal, [156, 160, 166], 1, false, 0.1);
    }
  }

  faces.sort((a, b) => b.depth - a.depth);
  for (const face of faces) {
    const proj = projectPolygon(cam, face.pts);
    if (proj.length < 3) continue;
    const col = face.emissive
      ? mixRgb(face.color, HAZE_COLOR, haze * 0.35)
      : sunlitColor(face.color, face.normal, haze, face.bias);
    fillPolygon(ctx, proj, css(col, face.alpha * (1 - haze * 0.22)));
  }

  if (car.kind === "taxi") {
    drawBox3d(ctx, cam, { center: W(-0.34, roofY + 0.15, 0), size: [0.48, 0.2, 0.3], yaw: dir > 0 ? 0 : Math.PI, color: [244, 224, 146], topColor: [255, 240, 178], bias: 0.2 });
    const sign = projectPoint(cam, W(-0.34, roofY + 0.16, 0));
    if (sign) {
      const r = Math.max(1.4, (0.28 * cam.focal) / sign.depth);
      const glow = ctx.createRadialGradient(sign.x, sign.y, 0, sign.x, sign.y, r * 2.2);
      glow.addColorStop(0, "rgba(255,232,150,0.55)");
      glow.addColorStop(1, "rgba(255,232,150,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sign.x, sign.y, r * 2.2, 0, TAU);
      ctx.fill();
    }
  }
  const frontWorld = W(halfL + 0.1, 0.7, 0.52);
  const front = projectPoint(cam, frontWorld);
  if (front && dot(N(1, 0, 0), sub(cam.pos, frontWorld)) > 0) {
    const r = Math.max(1.2, (0.36 * cam.focal) / front.depth);
    const glow = ctx.createRadialGradient(front.x, front.y, 0, front.x, front.y, r * 2.4);
    glow.addColorStop(0, "rgba(255,242,198,0.42)");
    glow.addColorStop(1, "rgba(255,242,198,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(front.x, front.y, r * 2.4, 0, TAU);
    ctx.fill();
  }
  return;
}

export function getCarRenderables(ctx: Ctx, cam: CameraState, time: number): Renderable[] {
  const out: Renderable[] = [];
  for (const car of CARS) {
    const x = carXAt(car, time);
    const dist = Math.hypot(x - cam.pos[0], cam.pos[2] - car.laneZ);
    if (dist > 100) continue;
    const depth = cameraDepth(cam, [x, 0.8, car.laneZ]);
    if (depth < 0.5) continue;
    out.push({ depth, kind: "car", draw: () => drawCar(ctx, cam, car, time) });
  }
  return out;
}

export function carCount(): number {
  return clamp(CARS.length, 0, 99);
}
