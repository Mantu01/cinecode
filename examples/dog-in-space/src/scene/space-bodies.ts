import { type CanvasCtx, SPACE_COLORS, TAU } from "./math.ts";
import { drawFiveOrSixStar } from "./space-backdrop.ts";

export { drawDottedPath, drawFiveOrSixStar, drawSpaceBackdrop } from "./space-backdrop.ts";

export function drawMoonAndRover(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  radius: number,
  roverAngle: number,
  time: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TAU);
  ctx.fillStyle = SPACE_COLORS.moonBase;
  ctx.fill();

  ctx.save();
  ctx.clip();
  ctx.beginPath();
  ctx.arc(-radius * 0.22, -radius * 0.14, radius * 1.02, 0, TAU);
  ctx.arc(radius * 0.16, radius * 0.16, radius * 0.96, 0, TAU, true);
  ctx.fillStyle = SPACE_COLORS.moonShade;
  ctx.fill("evenodd");
  for (const [rx, ry, rr] of [[-0.44, -0.18, 0.15], [0.18, -0.36, 0.11], [-0.14, 0.36, 0.18], [0.44, 0.22, 0.13], [-0.42, 0.45, 0.09], [0.05, 0.02, 0.08]] as const) {
    ctx.beginPath();
    ctx.arc(rx * radius, ry * radius, rr * radius, 0, TAU);
    ctx.fillStyle = SPACE_COLORS.moonCrater;
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  ctx.rotate(roverAngle);
  ctx.translate(0, -radius - 2);
  ctx.fillStyle = SPACE_COLORS.roverBody;
  ctx.beginPath();
  ctx.roundRect(-34, -36, 68, 22, 6);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-4, -36, 22, Math.PI, 0);
  ctx.fillStyle = "#d9e2ec";
  ctx.fill();
  ctx.strokeStyle = "#bcc8d6";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(14, -38);
  ctx.lineTo(24, -64);
  ctx.lineTo(40, -68);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(44, -68, 7, Math.PI * 0.65, Math.PI * 1.85);
  ctx.fillStyle = "#5c7085";
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(-32, -16, 64, 14, 7);
  ctx.fillStyle = "#627385";
  ctx.fill();
  for (const wx of [-22, 0, 22]) {
    ctx.beginPath();
    ctx.arc(wx, -9, 9.5, 0, TAU);
    ctx.fillStyle = "#9fb0c2";
    ctx.fill();
    ctx.save();
    ctx.translate(wx, -9);
    ctx.rotate(time * 3.2);
    ctx.beginPath();
    ctx.arc(0, 0, 4.2, 0, TAU);
    ctx.fillStyle = "#485666";
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  ctx.restore();
}

export function drawSaturn(ctx: CanvasCtx, cx: number, cy: number, radius: number, tilt = -0.34): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tilt);
  ctx.lineCap = "round";

  ctx.beginPath();
  ctx.ellipse(0, 0, radius * 2.02, radius * 0.56, 0, Math.PI - 0.04, TAU + 0.04);
  ctx.lineWidth = radius * 0.34;
  ctx.strokeStyle = SPACE_COLORS.saturnRing;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 0, radius * 1.85, radius * 0.48, 0, Math.PI - 0.04, TAU + 0.04);
  ctx.lineWidth = radius * 0.08;
  ctx.strokeStyle = SPACE_COLORS.saturnRingLight;
  ctx.stroke();

  ctx.rotate(-tilt);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TAU);
  ctx.fillStyle = SPACE_COLORS.saturnSphere;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.rotate(tilt);
  ctx.fillStyle = SPACE_COLORS.saturnBand;
  ctx.fillRect(-radius * 1.3, -radius * 0.55, radius * 2.6, radius * 0.16);
  ctx.fillRect(-radius * 1.3, radius * 0.12, radius * 2.6, radius * 0.18);
  ctx.fillStyle = "rgba(255, 245, 200, 0.25)";
  ctx.fillRect(-radius * 1.3, -radius * 0.2, radius * 2.6, radius * 0.12);
  ctx.restore();

  ctx.rotate(tilt);
  ctx.beginPath();
  ctx.ellipse(0, 0, radius * 2.02, radius * 0.56, 0, -0.02, Math.PI + 0.02);
  ctx.lineWidth = radius * 0.34;
  ctx.strokeStyle = SPACE_COLORS.saturnRing;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 0, radius * 1.85, radius * 0.48, 0, -0.02, Math.PI + 0.02);
  ctx.lineWidth = radius * 0.08;
  ctx.strokeStyle = SPACE_COLORS.saturnRingLight;
  ctx.stroke();
  ctx.restore();
}

export function drawEarthWithDish(ctx: CanvasCtx, cx: number, cy: number, radius: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.12, 0, TAU);
  ctx.fillStyle = "rgba(75, 183, 201, 0.14)";
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TAU);
  ctx.fillStyle = SPACE_COLORS.earthOcean;
  ctx.fill();

  ctx.save();
  ctx.clip();
  ctx.fillStyle = SPACE_COLORS.earthLandA;
  ctx.beginPath();
  ctx.moveTo(-radius * 0.85, -radius * 0.25);
  ctx.bezierCurveTo(-radius * 0.45, -radius * 0.72, -radius * 0.05, -radius * 0.58, -radius * 0.12, -radius * 0.18);
  ctx.bezierCurveTo(-radius * 0.18, radius * 0.12, -radius * 0.42, radius * 0.22, -radius * 0.36, radius * 0.58);
  ctx.bezierCurveTo(-radius * 0.58, radius * 0.72, -radius * 0.82, radius * 0.32, -radius * 0.85, -radius * 0.25);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = SPACE_COLORS.earthLandB;
  ctx.beginPath();
  ctx.moveTo(radius * 0.14, -radius * 0.52);
  ctx.bezierCurveTo(radius * 0.65, -radius * 0.62, radius * 0.92, -radius * 0.15, radius * 0.72, radius * 0.22);
  ctx.bezierCurveTo(radius * 0.52, radius * 0.54, radius * 0.24, radius * 0.36, radius * 0.18, radius * 0.06);
  ctx.bezierCurveTo(radius * 0.06, -radius * 0.2, radius * 0.05, -radius * 0.42, radius * 0.14, -radius * 0.52);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = SPACE_COLORS.earthLandA;
  ctx.beginPath();
  ctx.moveTo(radius * 0.35, radius * 0.35);
  ctx.bezierCurveTo(radius * 0.68, radius * 0.28, radius * 0.82, radius * 0.65, radius * 0.48, radius * 0.78);
  ctx.bezierCurveTo(radius * 0.22, radius * 0.76, radius * 0.18, radius * 0.48, radius * 0.35, radius * 0.35);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.rotate(-0.72);
  ctx.translate(0, -radius - 6);
  ctx.fillStyle = "#e6edf4";
  ctx.fillRect(-10, -8, 20, 14);
  ctx.beginPath();
  ctx.arc(0, -14, 18, Math.PI * 0.1, Math.PI * 0.9);
  ctx.closePath();
  ctx.fillStyle = "#f2f6fa";
  ctx.fill();
  ctx.strokeStyle = "#7a8c9e";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.lineTo(0, -28);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -29, 3, 0, TAU);
  ctx.fillStyle = "#526375";
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

export function drawMarsWithProbe(ctx: CanvasCtx, cx: number, cy: number, radius: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TAU);
  ctx.fillStyle = SPACE_COLORS.marsBase;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = SPACE_COLORS.marsShade;
  ctx.beginPath();
  ctx.ellipse(-radius * 0.35, -radius * 0.2, radius * 0.38, radius * 0.16, 0.2, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(radius * 0.28, radius * 0.26, radius * 0.18, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-radius * 0.18, radius * 0.42, radius * 0.12, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(4, -radius - 2);
  ctx.beginPath();
  ctx.roundRect(-24, -18, 48, 22, 6);
  ctx.fillStyle = "#e6dcc6";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -18, 20, Math.PI, 0);
  ctx.fillStyle = "#efe7d4";
  ctx.fill();
  ctx.fillStyle = "#2b374d";
  ctx.fillRect(-16, -24, 32, 9);
  ctx.restore();
  ctx.restore();
}

export function drawSolarOrbitSystem(ctx: CanvasCtx, cx: number, cy: number, scale: number, time: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  for (const r of [62, 102, 146]) {
    ctx.beginPath();
    ctx.setLineDash([2, 10]);
    ctx.arc(0, 0, r, 0, TAU);
    ctx.strokeStyle = "rgba(175, 202, 240, 0.42)";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.stroke();
  }
  ctx.setLineDash([]);
  drawFiveOrSixStar(ctx, 0, 0, 38, 24, 6, time * 0.3, SPACE_COLORS.sunCore);
  drawFiveOrSixStar(ctx, 0, 0, 34, 21, 6, time * 0.3 + Math.PI / 6, SPACE_COLORS.sunBright);
  for (const p of [
    { r: 62, speed: 0.72, size: 10, color: "#eb9f3b", offset: 1.9 },
    { r: 102, speed: -0.45, size: 13, color: "#d95b4e", offset: 4.1 },
    { r: 146, speed: 0.32, size: 16, color: "#3b9ca8", offset: 0.2 },
  ] as const) {
    const a = time * p.speed + p.offset;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * p.r, Math.sin(a) * p.r, p.size, 0, TAU);
    ctx.fillStyle = p.color;
    ctx.fill();
  }
  ctx.restore();
}

export function drawAsteroid(ctx: CanvasCtx, cx: number, cy: number, size: number, rot: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.beginPath();
  ctx.moveTo(-size * 0.9, -size * 0.2);
  ctx.bezierCurveTo(-size * 0.95, -size * 0.75, -size * 0.2, -size * 0.9, size * 0.35, -size * 0.72);
  ctx.bezierCurveTo(size * 0.95, -size * 0.5, size * 0.95, size * 0.4, size * 0.35, size * 0.78);
  ctx.bezierCurveTo(-size * 0.25, size * 0.95, -size * 0.85, size * 0.55, -size * 0.9, -size * 0.2);
  ctx.closePath();
  ctx.fillStyle = SPACE_COLORS.asteroidBase;
  ctx.fill();
  ctx.fillStyle = SPACE_COLORS.asteroidShade;
  ctx.beginPath();
  ctx.arc(-size * 0.24, -size * 0.16, size * 0.22, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(size * 0.32, size * 0.18, size * 0.16, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(size * 0.08, -size * 0.35, size * 0.1, 0, TAU);
  ctx.fill();
  ctx.restore();
}

export function drawComet(ctx: CanvasCtx, x: number, y: number, angle: number, length: number, alpha: number): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(angle);
  const tail = ctx.createLinearGradient(0, 0, -length, 0);
  tail.addColorStop(0, "rgba(218, 240, 255, 0.78)");
  tail.addColorStop(0.45, "rgba(130, 195, 240, 0.32)");
  tail.addColorStop(1, "rgba(100, 170, 230, 0)");
  ctx.fillStyle = tail;
  ctx.beginPath();
  ctx.moveTo(0, -16);
  ctx.lineTo(-length, -36);
  ctx.lineTo(-length, 36);
  ctx.lineTo(0, 16);
  ctx.closePath();
  ctx.fill();
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
  glow.addColorStop(0, "#ffffff");
  glow.addColorStop(0.45, "rgba(165, 225, 255, 0.85)");
  glow.addColorStop(1, "rgba(100, 180, 240, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, TAU);
  ctx.fill();
  ctx.restore();
}
