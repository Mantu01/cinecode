import { random } from "cinecode/random";
import { type CanvasCtx, SPACE_COLORS, TAU, clamp } from "./math.ts";

interface StarItem {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly phase: number;
  readonly depth: number;
  readonly gold: boolean;
  readonly points: 5 | 6;
}

const STAR_ITEMS: readonly StarItem[] = (() => {
  const rng = random(202655);
  const items: StarItem[] = [];
  for (let i = 0; i < 150; i += 1) {
    const gold = i < 34;
    items.push({
      x: rng.range(-120, 2650),
      y: rng.range(-120, 1720),
      size: gold ? rng.range(10, 21) : rng.range(1.6, 3.8),
      phase: rng.range(0, TAU),
      depth: rng.range(0.28, 0.88),
      gold,
      points: i % 3 === 0 ? 6 : 5,
    });
  }
  return items;
})();

export function drawFiveOrSixStar(
  ctx: CanvasCtx,
  x: number,
  y: number,
  outerR: number,
  innerR: number,
  points: 5 | 6,
  rot: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i / (points * 2)) * TAU - Math.PI / 2;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

export function drawSpaceBackdrop(
  ctx: CanvasCtx,
  width: number,
  height: number,
  camX: number,
  camY: number,
  time: number,
  sparkleBoost: number,
): void {
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, SPACE_COLORS.bgTop);
  bg.addColorStop(0.55, SPACE_COLORS.bgMid);
  bg.addColorStop(1, SPACE_COLORS.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const nebula1 = ctx.createRadialGradient(width * 0.28, height * 0.35, 20, width * 0.28, height * 0.35, 680);
  nebula1.addColorStop(0, "rgba(75, 183, 201, 0.08)");
  nebula1.addColorStop(1, "rgba(19, 28, 54, 0)");
  ctx.fillStyle = nebula1;
  ctx.fillRect(0, 0, width, height);

  const nebula2 = ctx.createRadialGradient(width * 0.74, height * 0.62, 20, width * 0.74, height * 0.62, 620);
  nebula2.addColorStop(0, "rgba(248, 198, 68, 0.06)");
  nebula2.addColorStop(1, "rgba(19, 28, 54, 0)");
  ctx.fillStyle = nebula2;
  ctx.fillRect(0, 0, width, height);

  for (const s of STAR_ITEMS) {
    const sx = ((s.x - camX * s.depth + 3000) % 2600) - 240;
    const sy = ((s.y - camY * s.depth + 2000) % 1680) - 180;
    const tw = 0.65 + 0.35 * Math.sin(time * 2.6 + s.phase);
    if (s.gold) {
      const pulse = 1 + 0.14 * Math.sin(time * 3.1 + s.phase) + sparkleBoost * 0.15;
      ctx.save();
      ctx.globalAlpha = clamp(tw + 0.15, 0.45, 1);
      ctx.shadowColor = SPACE_COLORS.starGoldGlow;
      ctx.shadowBlur = 14;
      drawFiveOrSixStar(ctx, sx, sy, s.size * pulse, s.size * 0.44 * pulse, s.points, Math.sin(time * 0.4 + s.phase) * 0.16, SPACE_COLORS.starGold);
      ctx.restore();
    } else {
      ctx.save();
      ctx.globalAlpha = 0.28 + 0.52 * tw;
      ctx.fillStyle = SPACE_COLORS.starWhite;
      ctx.beginPath();
      ctx.arc(sx, sy, s.size, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }
}

export function drawDottedPath(
  ctx: CanvasCtx,
  points: readonly (readonly [number, number])[],
  time: number,
  spacing = 18,
  dotR = 2.6,
): void {
  if (points.length < 2) return;
  ctx.save();
  ctx.strokeStyle = SPACE_COLORS.orbitDot;
  ctx.lineWidth = dotR * 2;
  ctx.lineCap = "round";
  ctx.setLineDash([0.1, spacing]);
  ctx.lineDashOffset = -time * 22;
  ctx.beginPath();
  ctx.moveTo(points[0]![0], points[0]![1]);
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    ctx.quadraticCurveTo(prev[0], prev[1], (prev[0] + curr[0]) * 0.5, (prev[1] + curr[1]) * 0.5);
  }
  const last = points[points.length - 1]!;
  ctx.lineTo(last[0], last[1]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}
