import { type CanvasCtx, SPACE_COLORS, TAU } from "./math.ts";

export function drawRedRocket(
  ctx: CanvasCtx,
  x: number,
  y: number,
  angle: number,
  scale: number,
  time: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  const flicker = 1 + 0.18 * Math.sin(time * 28) + 0.08 * Math.cos(time * 43);
  ctx.beginPath();
  ctx.moveTo(-12, 42);
  ctx.bezierCurveTo(-18, 72 * flicker, -8, 102 * flicker, 0, 114 * flicker);
  ctx.bezierCurveTo(8, 102 * flicker, 18, 72 * flicker, 12, 42);
  ctx.closePath();
  ctx.fillStyle = SPACE_COLORS.flameOuter;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-7, 42);
  ctx.bezierCurveTo(-10, 62 * flicker, -4, 80 * flicker, 0, 90 * flicker);
  ctx.bezierCurveTo(4, 80 * flicker, 10, 62 * flicker, 7, 42);
  ctx.closePath();
  ctx.fillStyle = SPACE_COLORS.flameInner;
  ctx.fill();

  for (const side of [-1, 1] as const) {
    ctx.beginPath();
    ctx.moveTo(side * 16, 12);
    ctx.quadraticCurveTo(side * 36, 26, side * 32, 54);
    ctx.lineTo(side * 16, 40);
    ctx.closePath();
    ctx.fillStyle = SPACE_COLORS.rocketRed;
    ctx.fill();
  }

  ctx.beginPath();
  ctx.moveTo(0, -64);
  ctx.bezierCurveTo(22, -32, 24, 16, 16, 44);
  ctx.lineTo(-16, 44);
  ctx.bezierCurveTo(-24, 16, -22, -32, 0, -64);
  ctx.closePath();
  ctx.fillStyle = SPACE_COLORS.rocketWhite;
  ctx.fill();

  ctx.save();
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(0, -68);
  ctx.lineTo(30, -30);
  ctx.lineTo(-30, -30);
  ctx.closePath();
  ctx.fillStyle = SPACE_COLORS.rocketRed;
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(0, -8, 11, 0, TAU);
  ctx.fillStyle = "#5bc0d4";
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "#8a99ab";
  ctx.stroke();

  ctx.restore();
}

export function drawTealRocket(
  ctx: CanvasCtx,
  x: number,
  y: number,
  angle: number,
  scale: number,
  time: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  const f = 1 + 0.16 * Math.sin(time * 32);
  for (const fx of [-24, 0, 24]) {
    const fl = fx === 0 ? 1.15 : 0.78;
    ctx.beginPath();
    ctx.moveTo(fx - 7, 46);
    ctx.quadraticCurveTo(fx, 86 * f * fl, fx + 7, 46);
    ctx.closePath();
    ctx.fillStyle = SPACE_COLORS.flameOuter;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(fx - 4, 46);
    ctx.quadraticCurveTo(fx, 68 * f * fl, fx + 4, 46);
    ctx.closePath();
    ctx.fillStyle = SPACE_COLORS.flameInner;
    ctx.fill();
  }

  for (const side of [-1, 1] as const) {
    ctx.beginPath();
    ctx.roundRect(side * 20 - 8, 6, 16, 42, 8);
    ctx.fillStyle = SPACE_COLORS.rocketTeal;
    ctx.fill();
  }

  ctx.beginPath();
  ctx.moveTo(0, -68);
  ctx.bezierCurveTo(22, -34, 22, 16, 18, 48);
  ctx.lineTo(-18, 48);
  ctx.bezierCurveTo(-22, 16, -22, -34, 0, -68);
  ctx.closePath();
  ctx.fillStyle = SPACE_COLORS.rocketTeal;
  ctx.fill();

  ctx.save();
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(0, -70);
  ctx.lineTo(24, -30);
  ctx.lineTo(-24, -30);
  ctx.closePath();
  ctx.fillStyle = SPACE_COLORS.rocketWhite;
  ctx.fill();
  ctx.fillStyle = SPACE_COLORS.rocketTealDark;
  ctx.fillRect(2, -30, 24, 84);
  ctx.restore();

  ctx.beginPath();
  ctx.roundRect(-10, -24, 20, 24, 8);
  ctx.fillStyle = "#e6f4f8";
  ctx.fill();

  ctx.restore();
}

export function drawSpaceShuttle(
  ctx: CanvasCtx,
  x: number,
  y: number,
  angle: number,
  scale: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  ctx.beginPath();
  ctx.moveTo(-48, 8);
  ctx.lineTo(14, -38);
  ctx.lineTo(26, -38);
  ctx.lineTo(26, 38);
  ctx.lineTo(14, 38);
  ctx.closePath();
  ctx.fillStyle = "#e7ecf2";
  ctx.fill();

  ctx.fillStyle = "#df5539";
  ctx.beginPath();
  ctx.moveTo(-12, -16);
  ctx.lineTo(14, -34);
  ctx.lineTo(22, -34);
  ctx.lineTo(22, -16);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-12, 16);
  ctx.lineTo(14, 34);
  ctx.lineTo(22, 34);
  ctx.lineTo(22, 16);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(-6, 0, 44, 14, 0, 0, TAU);
  ctx.fillStyle = "#f4f7fb";
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(-34, -2, 8, 5, 0, 0, TAU);
  ctx.fillStyle = "#2b374d";
  ctx.fill();

  ctx.fillStyle = "#7c8ea1";
  ctx.fillRect(36, -10, 10, 20);

  ctx.restore();
}

export function drawSolarSatellite(
  ctx: CanvasCtx,
  x: number,
  y: number,
  angle: number,
  scale: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  for (const side of [-1, 1] as const) {
    ctx.fillStyle = "#3699a5";
    ctx.fillRect(-16, side * 18 - (side === -1 ? 46 : 0), 32, 46);
    ctx.strokeStyle = "#85dbe6";
    ctx.lineWidth = 1.5;
    for (let gy = 0; gy < 4; gy += 1) {
      const yy = side * 18 + (side === -1 ? -46 : 0) + gy * 11.5;
      ctx.strokeRect(-16, yy, 32, 11.5);
    }
    ctx.beginPath();
    ctx.moveTo(0, side * 18);
    ctx.lineTo(0, side * 10);
    ctx.strokeStyle = "#cfd8e3";
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.roundRect(-20, -13, 40, 26, 6);
  ctx.fillStyle = "#cfd8e3";
  ctx.fill();
  ctx.fillStyle = "#8d9cad";
  ctx.fillRect(-6, -13, 12, 26);

  ctx.beginPath();
  ctx.arc(-26, 0, 16, Math.PI * 0.65, Math.PI * 1.35);
  ctx.fillStyle = "#e8eef5";
  ctx.fill();

  ctx.restore();
}

export function drawSputnik(
  ctx: CanvasCtx,
  x: number,
  y: number,
  angle: number,
  scale: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  ctx.strokeStyle = "#bcc8d6";
  ctx.lineWidth = 2.6;
  ctx.lineCap = "round";
  for (const ang of [-0.48, -0.16, 0.16, 0.48]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-Math.cos(ang) * 76, Math.sin(ang) * 76);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, TAU);
  ctx.fillStyle = "#ece3ca";
  ctx.fill();
  ctx.strokeStyle = "#cfc3a2";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-4, -17);
  ctx.lineTo(-4, 17);
  ctx.stroke();

  ctx.restore();
}

export function drawUfoWithBeam(
  ctx: CanvasCtx,
  x: number,
  y: number,
  scale: number,
  time: number,
  beamStrength: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  if (beamStrength > 0.01) {
    ctx.save();
    const pulse = 0.85 + 0.15 * Math.sin(time * 5.2);
    const beamH = 310 * beamStrength;
    const g = ctx.createLinearGradient(0, 14, 0, beamH);
    g.addColorStop(0, `rgba(170, 232, 255, ${0.46 * beamStrength * pulse})`);
    g.addColorStop(0.55, `rgba(115, 200, 240, ${0.22 * beamStrength * pulse})`);
    g.addColorStop(1, "rgba(115, 200, 240, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-34, 12);
    ctx.lineTo(34, 12);
    ctx.lineTo(132 * beamStrength, beamH);
    ctx.lineTo(-132 * beamStrength, beamH);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(0, -10, 26, Math.PI, 0);
  ctx.fillStyle = SPACE_COLORS.ufoDome;
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(0, 2, 68, 17, 0, 0, TAU);
  ctx.fillStyle = SPACE_COLORS.ufoBody;
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(0, 7, 46, 8, 0, 0, TAU);
  ctx.fillStyle = SPACE_COLORS.ufoDark;
  ctx.fill();

  for (const lx of [-34, -12, 12, 34]) {
    ctx.beginPath();
    ctx.arc(lx, 1, 4, 0, TAU);
    ctx.fillStyle = "#fff1a8";
    ctx.fill();
  }

  ctx.restore();
}

export function drawPawSparkle(
  ctx: CanvasCtx,
  x: number,
  y: number,
  size: number,
  alpha: number,
  rot: number,
): void {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = "#ffe28a";

  ctx.beginPath();
  ctx.ellipse(0, size * 0.25, size * 0.44, size * 0.36, 0, 0, TAU);
  ctx.fill();

  for (const [tx, ty] of [[-0.45, -0.25], [0, -0.45], [0.45, -0.25]] as const) {
    ctx.beginPath();
    ctx.arc(tx * size, ty * size, size * 0.18, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}
