import type { CameraState, Ctx } from "./engine/math.ts";
import { HEIGHT, SUN_DIR, TAU, WIDTH, clamp, hash, projectPoint } from "./engine/math.ts";
import { cameraFade, sunScreenPosition } from "./engine/motion.ts";

function drawSunFlare(ctx: Ctx, cam: CameraState, time: number): void {
  const sun = sunScreenPosition(cam, SUN_DIR);
  if (!sun.visible) return;
  if (sun.x < -420 || sun.x > WIDTH + 420 || sun.y < -420 || sun.y > HEIGHT + 420) return;
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const pulse = 0.88 + 0.12 * Math.sin(time * 0.9);
  const rays = 9;
  for (let i = 0; i < rays; i += 1) {
    const ang = (i / rays) * TAU + 0.35 + Math.sin(time * 0.12 + i) * 0.04;
    const len = (520 + hash(i * 3.7 + 1.2) * 520) * pulse;
    const wid = 0.045 + hash(i * 5.1) * 0.05;
    const x1 = sun.x + Math.cos(ang - wid) * len;
    const y1 = sun.y + Math.sin(ang - wid) * len;
    const x2 = sun.x + Math.cos(ang + wid) * len;
    const y2 = sun.y + Math.sin(ang + wid) * len;
    const g = ctx.createLinearGradient(sun.x, sun.y, sun.x + Math.cos(ang) * len, sun.y + Math.sin(ang) * len);
    g.addColorStop(0, "rgba(255,226,170,0.2)");
    g.addColorStop(0.5, "rgba(255,204,138,0.075)");
    g.addColorStop(1, "rgba(255,190,120,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(sun.x, sun.y);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.closePath();
    ctx.fill();
  }
  const cx = WIDTH * 0.5;
  const cy = HEIGHT * 0.5;
  const dx = cx - sun.x;
  const dy = cy - sun.y;
  const ghosts: Array<[number, number, string]> = [
    [0.42, 34, "rgba(255,196,128,0.075)"],
    [0.68, 62, "rgba(255,170,110,0.05)"],
    [1.05, 24, "rgba(150,206,220,0.06)"],
    [1.32, 88, "rgba(255,188,120,0.035)"],
  ];
  for (const [frac, radius, color] of ghosts) {
    const gx = sun.x + dx * frac;
    const gy = sun.y + dy * frac;
    const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, radius);
    g.addColorStop(0, color);
    g.addColorStop(0.7, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(gx, gy, radius, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawLightShafts(ctx: Ctx, cam: CameraState, time: number): void {
  const sun = sunScreenPosition(cam, SUN_DIR);
  if (!sun.visible || sun.y > HEIGHT * 0.82) return;
  const facing = clamp(sun.depth * 1.4, 0, 1);
  if (facing < 0.1) return;
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (let i = 0; i < 4; i += 1) {
    const drift = Math.sin(time * 0.22 + i * 1.7) * 0.05;
    const spread = 0.16 + i * 0.12 + drift;
    const reach = HEIGHT * (0.85 + i * 0.12);
    const x1 = sun.x + Math.cos(Math.PI * 0.5 + spread) * reach;
    const y1 = sun.y + Math.sin(Math.PI * 0.5 + spread) * reach;
    const x2 = sun.x + Math.cos(Math.PI * 0.5 - spread * 0.55) * reach;
    const y2 = sun.y + Math.sin(Math.PI * 0.5 - spread * 0.55) * reach;
    const g = ctx.createLinearGradient(sun.x, sun.y, (x1 + x2) * 0.5, (y1 + y2) * 0.5);
    g.addColorStop(0, `rgba(255,214,152,${(0.11 * facing).toFixed(3)})`);
    g.addColorStop(0.55, `rgba(255,196,128,${(0.045 * facing).toFixed(3)})`);
    g.addColorStop(1, "rgba(255,180,110,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(sun.x, sun.y);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawDust(ctx: Ctx, cam: CameraState, time: number): void {
  const sun = sunScreenPosition(cam, SUN_DIR);
  const facing = sun.visible ? clamp(sun.depth, 0, 1) : 0.25;
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (let i = 0; i < 34; i += 1) {
    const seed = i * 7.31 + 2.7;
    const baseX = hash(seed) * WIDTH;
    const baseY = hash(seed + 3.1) * HEIGHT;
    const x = ((baseX + time * (8 + hash(seed + 1.3) * 16) + Math.sin(time * 0.7 + i) * 26) % (WIDTH + 80)) - 40;
    const y = ((baseY - time * (10 + hash(seed + 5.7) * 18) + Math.cos(time * 0.5 + i * 1.3) * 20 + HEIGHT + 80) % (HEIGHT + 80)) - 40;
    const r = 1.2 + hash(seed + 9.1) * 2.8;
    const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * (1.1 + hash(seed) * 1.7) + i * 2.1));
    const alpha = (0.14 + 0.3 * twinkle) * (0.55 + 0.45 * facing);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.4);
    g.addColorStop(0, `rgba(255,236,196,${alpha.toFixed(3)})`);
    g.addColorStop(0.4, `rgba(255,214,160,${(alpha * 0.45).toFixed(3)})`);
    g.addColorStop(1, "rgba(255,200,140,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 3.4, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawLeaf(ctx: Ctx, x: number, y: number, size: number, rot: number, color: string, alpha: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-size, 0);
  ctx.quadraticCurveTo(-size * 0.2, -size * 0.62, size, 0);
  ctx.quadraticCurveTo(-size * 0.2, size * 0.62, -size, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(80,52,28,0.45)";
  ctx.lineWidth = Math.max(1, size * 0.08);
  ctx.beginPath();
  ctx.moveTo(-size * 0.85, 0);
  ctx.lineTo(size * 0.85, 0);
  ctx.stroke();
  ctx.restore();
}

function drawLeaves(ctx: Ctx, time: number): void {
  const colors = ["#c98a3c", "#b56a34", "#d8b25a", "#8f9a4a", "#c47a3a"];
  for (let i = 0; i < 9; i += 1) {
    const seed = i * 11.7 + 4.3;
    const speed = 90 + hash(seed) * 70;
    const cycle = HEIGHT + 260;
    const y = ((hash(seed + 2.1) * cycle + time * speed) % cycle) - 130;
    const x = hash(seed + 5.3) * WIDTH + Math.sin(time * (0.8 + hash(seed) * 0.7) + i * 1.9) * 70 + time * (hash(seed + 7.7) - 0.5) * 30;
    const size = 9 + hash(seed + 9.9) * 13;
    const rot = time * (1.1 + hash(seed + 3.3) * 1.4) + i;
    const alpha = 0.72 + hash(seed + 1.1) * 0.22;
    drawLeaf(ctx, ((x % (WIDTH + 120)) + WIDTH + 120) % (WIDTH + 120) - 60, y, size, rot, colors[i % colors.length]!, alpha);
  }
}

function drawVignette(ctx: Ctx): void {
  const g = ctx.createRadialGradient(WIDTH * 0.5, HEIGHT * 0.47, HEIGHT * 0.22, WIDTH * 0.5, HEIGHT * 0.5, HEIGHT * 0.74);
  g.addColorStop(0, "rgba(8,12,24,0)");
  g.addColorStop(0.62, "rgba(8,12,24,0.12)");
  g.addColorStop(1, "rgba(6,10,20,0.46)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const top = ctx.createLinearGradient(0, 0, 0, 320);
  top.addColorStop(0, "rgba(12,24,52,0.26)");
  top.addColorStop(1, "rgba(12,24,52,0)");
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, WIDTH, 320);
  const bottom = ctx.createLinearGradient(0, HEIGHT - 420, 0, HEIGHT);
  bottom.addColorStop(0, "rgba(10,14,26,0)");
  bottom.addColorStop(1, "rgba(10,14,26,0.34)");
  ctx.fillStyle = bottom;
  ctx.fillRect(0, HEIGHT - 420, WIDTH, 420);
}

function drawGrain(ctx: Ctx, frame: number): void {
  ctx.save();
  for (let i = 0; i < 1100; i += 1) {
    const x = hash(frame * 0.731 + i * 1.37) * WIDTH;
    const y = hash(frame * 1.913 + i * 2.71 + 4.1) * HEIGHT;
    const a = 0.018 + hash(i * 3.3 + frame * 0.17) * 0.04;
    const light = i % 2 === 0;
    ctx.fillStyle = light ? `rgba(255,246,230,${a.toFixed(3)})` : `rgba(8,10,18,${(a * 1.25).toFixed(3)})`;
    const s = 1 + (i % 3 === 0 ? 1 : 0);
    ctx.fillRect(x, y, s, s);
  }
  ctx.restore();
}

export function drawPost(ctx: Ctx, cam: CameraState, time: number, frame: number): void {
  drawLightShafts(ctx, cam, time);
  drawSunFlare(ctx, cam, time);
  drawDust(ctx, cam, time);
  drawLeaves(ctx, time);
  drawVignette(ctx);
  drawGrain(ctx, frame);
  const fade = cameraFade(time);
  if (fade < 0.999) {
    ctx.save();
    ctx.fillStyle = `rgba(4,6,12,${(1 - fade).toFixed(3)})`;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.restore();
  }
  void projectPoint;
}
