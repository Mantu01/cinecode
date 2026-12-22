import type { CameraState, Ctx, Rgb } from "../engine/math.ts";
import { HEIGHT, SUN_DIR, TAU, WIDTH, clamp, css, hash, lerp, mixRgb, projectPoint } from "../engine/math.ts";
import { sunScreenPosition } from "../engine/motion.ts";

interface CloudSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly seed: number;
  readonly drift: number;
}

interface BirdSpec {
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly radius: number;
  readonly speed: number;
  readonly phase: number;
  readonly size: number;
}

const CLOUDS: readonly CloudSpec[] = Array.from({ length: 18 }, (_, i) => {
  const angle = (i / 18) * TAU + 0.35;
  const radius = 130 + hash(i * 7.1 + 1.2) * 170;
  return {
    x: 2 + Math.cos(angle) * radius + (hash(i * 3.3) - 0.5) * 90,
    y: 78 + hash(i * 5.7 + 2.4) * 110,
    z: Math.sin(angle) * radius,
    scale: 26 + hash(i * 11.3 + 0.4) * 34,
    seed: i * 19.3 + 4.7,
    drift: (hash(i * 2.9) - 0.5) * 0.05,
  };
});

const BIRDS: readonly BirdSpec[] = [
  { cx: 22, cy: 24, cz: 10, radius: 17, speed: 0.36, phase: 0.2, size: 0.55 },
  { cx: 26, cy: 28, cz: -8, radius: 21, speed: 0.29, phase: 2.1, size: 0.48 },
  { cx: -12, cy: 21, cz: 16, radius: 13, speed: 0.42, phase: 4.2, size: 0.42 },
];

const CLOUD_LIGHT: Rgb = [255, 232, 208];
const CLOUD_MID: Rgb = [232, 214, 208];
const CLOUD_SHADE: Rgb = [150, 168, 198];

function horizonYFor(cam: CameraState): number {
  const fh = Math.hypot(cam.forward[0], cam.forward[2]) || 1;
  const dirX = cam.forward[0] / fh;
  const dirZ = cam.forward[2] / fh;
  const p = projectPoint(cam, [cam.pos[0] + dirX * 100000, cam.pos[1], cam.pos[2] + dirZ * 100000]);
  return clamp(p ? p.y : HEIGHT * 0.52, 380, 1500);
}

export function drawSky(ctx: Ctx, cam: CameraState, time: number): number {
  const horizonY = horizonYFor(cam);
  const hy = horizonY / HEIGHT;
  const grad = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  grad.addColorStop(0, "#103063");
  grad.addColorStop(clamp(hy - 0.46, 0.04, 0.3), "#245696");
  grad.addColorStop(clamp(hy - 0.28, 0.2, 0.5), "#4f88c2");
  grad.addColorStop(clamp(hy - 0.13, 0.35, 0.64), "#9fc0dd");
  grad.addColorStop(clamp(hy - 0.035, 0.45, 0.72), "#f4cda4");
  grad.addColorStop(clamp(hy + 0.02, 0.5, 0.78), "#ffd7a4");
  grad.addColorStop(1, "#f8c795");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const camYawX = cam.forward[0];
  const camYawZ = cam.forward[2];
  const fh = Math.hypot(camYawX, camYawZ) || 1;
  const sunHoriz = Math.hypot(SUN_DIR[0], SUN_DIR[2]) || 1;
  const facing = clamp((camYawX * SUN_DIR[0] + camYawZ * SUN_DIR[2]) / (fh * sunHoriz), -1, 1);
  const warmSide = ctx.createLinearGradient(WIDTH * (0.5 - 0.62 * facing), 0, WIDTH * (0.5 + 0.62 * facing), 0);
  warmSide.addColorStop(0, "rgba(255,214,160,0)");
  warmSide.addColorStop(1, `rgba(255,206,146,${(0.12 + 0.1 * Math.max(0, facing)).toFixed(3)})`);
  ctx.fillStyle = warmSide;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const sun = sunScreenPosition(cam, SUN_DIR);
  if (sun.visible) {
    const glowR = 760;
    const glow = ctx.createRadialGradient(sun.x, sun.y, 12, sun.x, sun.y, glowR);
    glow.addColorStop(0, "rgba(255,244,214,0.96)");
    glow.addColorStop(0.06, "rgba(255,226,164,0.88)");
    glow.addColorStop(0.2, "rgba(255,190,112,0.38)");
    glow.addColorStop(0.52, "rgba(255,168,96,0.12)");
    glow.addColorStop(1, "rgba(255,160,90,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    const disc = ctx.createRadialGradient(sun.x, sun.y, 2, sun.x, sun.y, 58);
    disc.addColorStop(0, "rgba(255,252,240,1)");
    disc.addColorStop(0.5, "rgba(255,238,196,0.96)");
    disc.addColorStop(1, "rgba(255,216,150,0)");
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(sun.x, sun.y, 58, 0, TAU);
    ctx.fill();
  }

  drawClouds(ctx, cam, time, facing);
  drawBirds(ctx, cam, time);

  const haze = ctx.createLinearGradient(0, horizonY - 240, 0, horizonY + 150);
  haze.addColorStop(0, "rgba(255,216,170,0)");
  haze.addColorStop(0.55, "rgba(255,212,164,0.36)");
  haze.addColorStop(0.8, "rgba(250,200,152,0.26)");
  haze.addColorStop(1, "rgba(250,200,152,0)");
  ctx.fillStyle = haze;
  ctx.fillRect(0, horizonY - 240, WIDTH, 400);

  return horizonY;
}

function drawClouds(ctx: Ctx, cam: CameraState, time: number, facing: number): void {
  const items: Array<{ p: { x: number; y: number; depth: number }; spec: CloudSpec; drift: number }> = [];
  for (const c of CLOUDS) {
    const dx = c.x + c.drift * time * 12;
    const world: readonly [number, number, number] = [dx, c.y, c.z];
    const p = projectPoint(cam, world);
    if (!p || p.depth < 8) continue;
    items.push({ p, spec: c, drift: c.drift });
  }
  items.sort((a, b) => b.p.depth - a.p.depth);
  for (const item of items) {
    const { p, spec } = item;
    const ppm = cam.focal / p.depth;
    const baseR = spec.scale * ppm;
    if (p.x < -baseR * 2.4 || p.x > WIDTH + baseR * 2.4 || p.y < -baseR || p.y > HEIGHT + baseR) continue;
    const warm = 0.45 + 0.35 * Math.max(0, facing);
    const puffs = 7;
    for (let k = 0; k < puffs; k += 1) {
      const rx = (hash(spec.seed + k * 3.1) - 0.5) * baseR * 2.3;
      const ry = (hash(spec.seed + k * 7.7 + 1.3) - 0.5) * baseR * 0.45;
      const rr = baseR * (0.42 + hash(spec.seed + k * 5.3 + 2.2) * 0.5);
      const cx = p.x + rx;
      const cy = p.y + ry;
      const topColor = mixRgb(CLOUD_SHADE, CLOUD_MID, 0.55);
      const litColor = mixRgb(CLOUD_MID, CLOUD_LIGHT, warm);
      const g = ctx.createRadialGradient(cx + rr * 0.25, cy - rr * 0.38, rr * 0.08, cx, cy, rr * 1.08);
      g.addColorStop(0, css(litColor, 0.72));
      g.addColorStop(0.45, css(litColor, 0.46));
      g.addColorStop(0.75, css(mixRgb(litColor, topColor, 0.65), 0.2));
      g.addColorStop(1, css(topColor, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rr * 1.35, rr * 0.68, 0, 0, TAU);
      ctx.fill();
    }
  }
}

function drawBirds(ctx: Ctx, cam: CameraState, time: number): void {
  for (const flock of BIRDS) {
    for (let i = 0; i < 4; i += 1) {
      const ang = flock.phase + time * flock.speed + i * 0.16;
      const x = flock.cx + Math.cos(ang) * flock.radius + i * 2.1;
      const z = flock.cz + Math.sin(ang) * flock.radius * 0.8 + i * 0.7;
      const y = flock.cy + Math.sin(ang * 2 + i) * 1.5 + i * 0.6;
      const p = projectPoint(cam, [x, y, z]);
      if (!p || p.depth < 4) continue;
      const size = (flock.size * 0.55 * cam.focal) / p.depth;
      if (size < 1.2) continue;
      const flap = Math.sin(time * 7.5 + i * 1.4 + flock.phase * 3) * 0.55;
      ctx.save();
      ctx.strokeStyle = "rgba(28,36,54,0.78)";
      ctx.lineWidth = Math.max(1.4, size * 0.17);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(p.x - size, p.y - size * (0.28 + flap * 0.45));
      ctx.quadraticCurveTo(p.x - size * 0.35, p.y - size * 0.05, p.x, p.y + size * 0.12);
      ctx.quadraticCurveTo(p.x + size * 0.35, p.y - size * 0.05, p.x + size, p.y - size * (0.28 + flap * 0.45));
      ctx.stroke();
      ctx.restore();
    }
  }
}

export function drawHorizonMist(ctx: Ctx, horizonY: number, cam: CameraState): void {
  const fade = clamp(1 - Math.abs(cam.forward[1]) * 1.8, 0.3, 1);
  const g = ctx.createLinearGradient(0, horizonY - 130, 0, horizonY + 90);
  g.addColorStop(0, "rgba(255,218,176,0)");
  g.addColorStop(0.55, `rgba(255,216,174,${(0.24 * fade).toFixed(3)})`);
  g.addColorStop(1, "rgba(255,210,168,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, horizonY - 130, WIDTH, 220);
}

export function cloudShadowTint(time: number): number {
  return lerp(0.9, 1.1, 0.5 + 0.5 * Math.sin(time * 0.35 + TAU * 0.1));
}
