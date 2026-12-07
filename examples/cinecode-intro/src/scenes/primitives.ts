import { AUDIO_RMS, AUDIO_SPECTRUM } from "../audio/spectrum-data.ts";
import {
  type CanvasCtx,
  ACTS,
  FONTS,
  PALETTE,
  TAU,
  clamp,
  clamp01,
  easeOutCubic,
  lerp,
  smoothstep,
  formatTimecode,
} from "./palette.ts";

export interface GlassCardOptions {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius?: number;
  readonly fill?: string;
  readonly borderAccent?: string;
  readonly glowColor?: string;
  readonly glowAlpha?: number;
}

export function roundedRectPath(
  ctx: CanvasCtx,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width * 0.5, height * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function drawGlassCard(ctx: CanvasCtx, opts: GlassCardOptions): void {
  const r = opts.radius ?? 20;
  ctx.save();

  if (opts.glowColor && (opts.glowAlpha ?? 0) > 0) {
    ctx.save();
    ctx.shadowColor = opts.glowColor;
    ctx.shadowBlur = 42;
    ctx.globalAlpha = opts.glowAlpha ?? 0.25;
    roundedRectPath(ctx, opts.x, opts.y, opts.width, opts.height, r);
    ctx.fillStyle = opts.glowColor;
    ctx.fill();
    ctx.restore();
  }

  roundedRectPath(ctx, opts.x, opts.y, opts.width, opts.height, r);
  const bgGrad = ctx.createLinearGradient(opts.x, opts.y, opts.x, opts.y + opts.height);
  bgGrad.addColorStop(0, opts.fill ?? "rgba(15, 23, 44, 0.84)");
  bgGrad.addColorStop(1, "rgba(6, 10, 22, 0.90)");
  ctx.fillStyle = bgGrad;
  ctx.fill();

  const innerSheen = ctx.createRadialGradient(
    opts.x + opts.width * 0.25,
    opts.y + opts.height * 0.12,
    10,
    opts.x + opts.width * 0.4,
    opts.y + opts.height * 0.4,
    Math.max(opts.width, opts.height) * 0.85,
  );
  innerSheen.addColorStop(0, "rgba(255, 255, 255, 0.06)");
  innerSheen.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = innerSheen;
  ctx.fill();

  const borderGrad = ctx.createLinearGradient(opts.x, opts.y, opts.x + opts.width, opts.y + opts.height);
  borderGrad.addColorStop(0, "rgba(255, 255, 255, 0.30)");
  borderGrad.addColorStop(0.5, opts.borderAccent ?? "rgba(99, 102, 241, 0.30)");
  borderGrad.addColorStop(1, "rgba(34, 211, 238, 0.28)");
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = borderGrad;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(opts.x + r, opts.y + 1);
  ctx.lineTo(opts.x + opts.width - r, opts.y + 1);
  const gleam = ctx.createLinearGradient(opts.x + r, opts.y, opts.x + opts.width - r, opts.y);
  gleam.addColorStop(0, "rgba(255,255,255,0)");
  gleam.addColorStop(0.5, "rgba(255,255,255,0.42)");
  gleam.addColorStop(1, "rgba(255,255,255,0)");
  ctx.strokeStyle = gleam;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();
}

export function measureSpacedTextWidth(
  ctx: CanvasCtx,
  text: string,
  letterSpacing: number,
): number {
  if (text.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < text.length; i += 1) {
    total += ctx.measureText(text[i]!).width;
    if (i < text.length - 1) total += letterSpacing;
  }
  return total;
}

export function drawSpacedText(
  ctx: CanvasCtx,
  text: string,
  x: number,
  y: number,
  letterSpacing = 0,
  align: "left" | "center" | "right" = "center",
): void {
  if (text.length === 0) return;
  if (Math.abs(letterSpacing) < 0.01) {
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
    return;
  }
  const totalWidth = measureSpacedTextWidth(ctx, text, letterSpacing);
  let cursor = align === "center" ? x - totalWidth * 0.5 : align === "right" ? x - totalWidth : x;
  ctx.textAlign = "left";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    ctx.fillText(ch, cursor, y);
    cursor += ctx.measureText(ch).width + letterSpacing;
  }
}

export function drawMetallicWordmark(
  ctx: CanvasCtx,
  text: string,
  cx: number,
  cy: number,
  fontSize: number,
  sweepProgress: number,
  opacity: number,
  letterSpacing: number,
): void {
  if (opacity <= 0.005) return;
  ctx.save();
  ctx.globalAlpha = clamp01(opacity);
  ctx.font = `800 ${fontSize}px ${FONTS.display}`;
  ctx.textBaseline = "middle";

  const width = measureSpacedTextWidth(ctx, text, letterSpacing);

  ctx.save();
  ctx.shadowColor = "rgba(34, 211, 238, 0.45)";
  ctx.shadowBlur = 44;
  ctx.fillStyle = "rgba(34, 211, 238, 0.25)";
  drawSpacedText(ctx, text, cx, cy, letterSpacing, "center");
  ctx.restore();

  ctx.save();
  const metal = ctx.createLinearGradient(cx, cy - fontSize * 0.55, cx, cy + fontSize * 0.55);
  metal.addColorStop(0, "#ffffff");
  metal.addColorStop(0.36, "#e2f1ff");
  metal.addColorStop(0.55, "#b7d5ff");
  metal.addColorStop(0.75, "#7dd3fc");
  metal.addColorStop(1, "#a78bfa");
  ctx.fillStyle = metal;
  ctx.shadowColor = "rgba(3, 6, 18, 0.85)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  drawSpacedText(ctx, text, cx, cy, letterSpacing, "center");
  ctx.restore();

  if (sweepProgress > -0.2 && sweepProgress < 1.3) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const sweepCenter = cx - width * 0.65 + sweepProgress * width * 1.3;
    const sweepBand = Math.max(90, width * 0.22);
    const sheen = ctx.createLinearGradient(
      sweepCenter - sweepBand,
      cy - fontSize * 0.4,
      sweepCenter + sweepBand,
      cy + fontSize * 0.4,
    );
    sheen.addColorStop(0, "rgba(255,255,255,0)");
    sheen.addColorStop(0.45, "rgba(255,255,255,0.22)");
    sheen.addColorStop(0.5, "rgba(255,255,255,0.85)");
    sheen.addColorStop(0.55, "rgba(34,211,238,0.28)");
    sheen.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sheen;
    drawSpacedText(ctx, text, cx, cy, letterSpacing, "center");
    ctx.restore();
  }

  ctx.restore();
}

export function drawCinecodeLogo(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  scale: number,
  time: number,
  reveal = 1,
  pulse = 0,
): void {
  const rev = clamp01(reveal);
  if (rev <= 0.005) return;
  ctx.save();
  ctx.translate(cx, cy);
  const s = scale * (0.76 + 0.24 * easeOutCubic(rev) + pulse * 0.035);
  ctx.scale(s, s);
  ctx.globalAlpha = rev;

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const halo = ctx.createRadialGradient(0, 0, 12, 0, 0, 190);
  halo.addColorStop(0, `rgba(34, 211, 238, ${0.42 + pulse * 0.26})`);
  halo.addColorStop(0.45, `rgba(99, 102, 241, ${0.22 + pulse * 0.14})`);
  halo.addColorStop(0.75, "rgba(168, 85, 247, 0.08)");
  halo.addColorStop(1, "rgba(5, 7, 14, 0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, 190, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.rotate(time * 0.22);
  ctx.strokeStyle = "rgba(148, 184, 255, 0.24)";
  ctx.lineWidth = 1.25;
  ctx.setLineDash([18, 12, 6, 12]);
  ctx.beginPath();
  ctx.arc(0, 0, 122, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  for (let i = 0; i < 24; i += 1) {
    const ang = (i / 24) * TAU;
    const inner = i % 6 === 0 ? 110 : 116;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
    ctx.lineTo(Math.cos(ang) * 124, Math.sin(ang) * 124);
    ctx.strokeStyle = i % 6 === 0 ? "rgba(34, 211, 238, 0.65)" : "rgba(148, 184, 255, 0.22)";
    ctx.lineWidth = i % 6 === 0 ? 2 : 1;
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.rotate(-time * 0.35);
  const ringGrad = ctx.createLinearGradient(-102, -102, 102, 102);
  ringGrad.addColorStop(0, PALETTE.cyan);
  ringGrad.addColorStop(0.5, PALETTE.indigo);
  ringGrad.addColorStop(1, PALETTE.magenta);
  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = 2.5;
  for (let k = 0; k < 3; k += 1) {
    const startA = (k * TAU) / 3 + 0.16;
    const endA = startA + TAU / 3 - 0.32;
    ctx.beginPath();
    ctx.arc(0, 0, 100, startA, endA);
    ctx.stroke();
  }
  ctx.restore();

  const hexR = 82;
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * TAU - Math.PI / 6;
    const px = Math.cos(a) * hexR;
    const py = Math.sin(a) * hexR;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  const hexFill = ctx.createLinearGradient(-hexR, -hexR, hexR, hexR);
  hexFill.addColorStop(0, "rgba(18, 28, 56, 0.94)");
  hexFill.addColorStop(0.5, "rgba(10, 16, 36, 0.96)");
  hexFill.addColorStop(1, "rgba(22, 18, 48, 0.94)");
  ctx.fillStyle = hexFill;
  ctx.shadowColor = "rgba(34, 211, 238, 0.55)";
  ctx.shadowBlur = 28;
  ctx.fill();
  ctx.shadowBlur = 0;

  const hexStroke = ctx.createLinearGradient(-hexR, -hexR, hexR, hexR);
  hexStroke.addColorStop(0, "#67e8f9");
  hexStroke.addColorStop(0.5, "#818cf8");
  hexStroke.addColorStop(1, "#e879f9");
  ctx.strokeStyle = hexStroke;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.save();
  ctx.clip();
  const topFacet = ctx.createLinearGradient(0, -hexR, 0, 8);
  topFacet.addColorStop(0, "rgba(255, 255, 255, 0.16)");
  topFacet.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = topFacet;
  ctx.fillRect(-hexR, -hexR, hexR * 2, hexR + 8);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = 4.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.shadowColor = PALETTE.cyan;
  ctx.shadowBlur = 14;

  ctx.beginPath();
  ctx.moveTo(-29, -18);
  ctx.lineTo(-47, 0);
  ctx.lineTo(-29, 18);
  ctx.stroke();

  ctx.strokeStyle = PALETTE.violet;
  ctx.shadowColor = PALETTE.violet;
  ctx.beginPath();
  ctx.moveTo(29, -18);
  ctx.lineTo(47, 0);
  ctx.lineTo(29, 18);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  const playGrad = ctx.createLinearGradient(-12, -22, 22, 22);
  playGrad.addColorStop(0, "#ffffff");
  playGrad.addColorStop(0.55, "#67e8f9");
  playGrad.addColorStop(1, "#818cf8");
  ctx.fillStyle = playGrad;
  ctx.shadowColor = "#38bdf8";
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.moveTo(-11, -20);
  ctx.lineTo(20, 0);
  ctx.lineTo(-11, 20);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

export function drawAmbientAurora(
  ctx: CanvasCtx,
  width: number,
  height: number,
  time: number,
  intensity = 1,
  energy = 0,
): void {
  ctx.save();

  const orb1X = width * (0.28 + 0.16 * Math.sin(time * 0.21));
  const orb1Y = height * (0.30 + 0.12 * Math.cos(time * 0.17));
  const orb2X = width * (0.72 + 0.15 * Math.cos(time * 0.19));
  const orb2Y = height * (0.68 + 0.13 * Math.sin(time * 0.23));
  const orb3X = width * (0.50 + 0.18 * Math.sin(time * 0.13 + 1.2));
  const orb3Y = height * (0.48 + 0.14 * Math.cos(time * 0.15 + 0.6));

  ctx.globalCompositeOperation = "lighter";

  const drawOrb = (x: number, y: number, r: number, colorA: string, colorB: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, colorA);
    g.addColorStop(0.45, colorB);
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  };

  const a1 = clamp((0.15 + energy * 0.08) * intensity, 0, 0.45);
  const a2 = clamp((0.14 + energy * 0.08) * intensity, 0, 0.45);
  const a3 = clamp((0.10 + energy * 0.06) * intensity, 0, 0.35);

  drawOrb(orb1X, orb1Y, width * 0.44, `rgba(34, 211, 238, ${a1})`, `rgba(34, 211, 238, ${a1 * 0.3})`);
  drawOrb(orb2X, orb2Y, width * 0.46, `rgba(168, 85, 247, ${a2})`, `rgba(99, 102, 241, ${a2 * 0.35})`);
  drawOrb(orb3X, orb3Y, width * 0.38, `rgba(236, 72, 153, ${a3})`, `rgba(99, 102, 241, ${a3 * 0.25})`);

  ctx.globalCompositeOperation = "source-over";
  const step = 96;
  const shiftX = (time * 14) % step;
  const shiftY = (time * 9) % step;
  ctx.strokeStyle = `rgba(148, 184, 255, ${0.032 * intensity})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -step + shiftX; x <= width + step; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = -step + shiftY; y <= height + step; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    width * 0.28,
    width * 0.5,
    height * 0.5,
    width * 0.72,
  );
  vig.addColorStop(0, "rgba(0, 0, 0, 0)");
  vig.addColorStop(1, "rgba(2, 4, 10, 0.52)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  ctx.restore();
}

function getActBadge(time: number): string {
  if (time < ACTS.heroReveal.start) return "01 • COLD OPEN";
  if (time < ACTS.codeToCinema.start) return "02 • ARCHITECTURE";
  if (time < ACTS.proceduralWave.start) return "03 • CODE TO CINEMA";
  if (time < ACTS.geometry3d.start) return "04 • MOTION ENGINE";
  if (time < ACTS.dataViz.start) return "05 • 3D PIPELINE";
  if (time < ACTS.audioEngine.start) return "06 • TELEMETRY";
  if (time < ACTS.cliFinale.start) return "07 • AUDIO DSP";
  if (time < ACTS.brandLockup.start) return "08 • CLI RENDER";
  return "09 • CINECODE";
}

export function drawHudOverlay(
  ctx: CanvasCtx,
  width: number,
  height: number,
  time: number,
): void {
  const fadeIn = smoothstep(8.2, 8.9, time);
  const fadeOut = 1 - smoothstep(53.0, 53.7, time);
  const alpha = fadeIn * fadeOut;
  if (alpha <= 0.01) return;

  ctx.save();
  ctx.globalAlpha = alpha;

  const badge = getActBadge(time);
  const padX = 54;
  const topY = 44;

  ctx.font = `600 13px ${FONTS.mono}`;
  const badgeW = ctx.measureText(badge).width;
  const pillLeftW = Math.max(204, Math.ceil(badgeW + 58));

  roundedRectPath(ctx, padX, topY, pillLeftW, 34, 17);
  ctx.fillStyle = "rgba(8, 13, 28, 0.72)";
  ctx.fill();
  ctx.strokeStyle = "rgba(148, 184, 255, 0.22)";
  ctx.lineWidth = 1;
  ctx.stroke();

  const pulse = 0.65 + 0.35 * Math.sin(time * 6);
  ctx.beginPath();
  ctx.arc(padX + 19, topY + 17, 4.5, 0, TAU);
  ctx.fillStyle = `rgba(34, 211, 238, ${pulse})`;
  ctx.fill();

  ctx.fillStyle = PALETTE.silver;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(badge, padX + 34, topY + 17.5);

  const rightText = `${formatTimecode(time)}   1080P60`;
  const pillW = 248;
  const pillX = width - padX - pillW;
  roundedRectPath(ctx, pillX, topY, pillW, 34, 17);
  ctx.fillStyle = "rgba(8, 13, 28, 0.72)";
  ctx.fill();
  ctx.strokeStyle = "rgba(148, 184, 255, 0.22)";
  ctx.stroke();

  ctx.font = `500 13px ${FONTS.mono}`;
  ctx.fillStyle = "#e2e8f0";
  ctx.textAlign = "center";
  ctx.fillText(rightText, pillX + pillW * 0.5, topY + 17.5);

  const bracket = 16;
  ctx.strokeStyle = "rgba(148, 184, 255, 0.26)";
  ctx.lineWidth = 1.5;
  const bY = height - 42;
  ctx.beginPath();
  ctx.moveTo(padX, bY - bracket);
  ctx.lineTo(padX, bY);
  ctx.lineTo(padX + bracket, bY);
  ctx.moveTo(width - padX - bracket, bY);
  ctx.lineTo(width - padX, bY);
  ctx.lineTo(width - padX, bY - bracket);
  ctx.stroke();

  const barX = padX + 36;
  const barW = width - (padX + 36) * 2;
  const barY = height - 42;
  ctx.fillStyle = "rgba(148, 184, 255, 0.14)";
  ctx.fillRect(barX, barY - 1.5, barW, 3);

  const progress = clamp01(time / 60);
  const progGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
  progGrad.addColorStop(0, PALETTE.cyan);
  progGrad.addColorStop(0.5, PALETTE.indigo);
  progGrad.addColorStop(1, PALETTE.magenta);
  ctx.fillStyle = progGrad;
  ctx.fillRect(barX, barY - 1.5, barW * progress, 3);

  const markers = [8, 16, 26, 30, 34, 38, 48, 54];
  for (const m of markers) {
    const mx = barX + (m / 60) * barW;
    ctx.fillStyle = time >= m ? PALETTE.cyan : "rgba(148, 184, 255, 0.35)";
    ctx.fillRect(mx - 1, barY - 4, 2, 8);
  }

  const headX = barX + barW * progress;
  ctx.beginPath();
  ctx.arc(headX, barY, 5, 0, TAU);
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = PALETTE.cyan;
  ctx.shadowBlur = 12;
  ctx.fill();

  ctx.restore();
}

export function getSpectrumAt(time: number): {
  readonly rms: number;
  readonly bands: readonly number[];
} {
  const fExact = clamp(time * 60, 0, AUDIO_SPECTRUM.length - 1);
  const f0 = Math.floor(fExact);
  const f1 = Math.min(AUDIO_SPECTRUM.length - 1, f0 + 1);
  const frac = fExact - f0;
  const b0 = AUDIO_SPECTRUM[f0]!;
  const b1 = AUDIO_SPECTRUM[f1]!;
  const bands: number[] = [];
  for (let i = 0; i < b0.length; i += 1) {
    bands.push(lerp(b0[i]!, b1[i]!, frac) / 255);
  }
  const rms = lerp(AUDIO_RMS[f0] ?? 0, AUDIO_RMS[f1] ?? 0, frac);
  return { rms, bands };
}
