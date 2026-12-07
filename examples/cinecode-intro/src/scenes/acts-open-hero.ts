import {
  type CanvasCtx,
  FONTS,
  PALETTE,
  TAU,
  beatPulse,
  clamp01,
  easeInOutCubic,
  easeOutCubic,
  easeOutExpo,
  invLerp,
  lerp,
  smoothstep,
  springOut,
} from "./palette.ts";
import {
  drawCinecodeLogo,
  drawGlassCard,
  drawMetallicWordmark,
  drawSpacedText,
  roundedRectPath,
} from "./primitives.ts";

export function drawColdOpenScene(
  ctx: CanvasCtx,
  width: number,
  height: number,
  time: number,
): void {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const t = clamp01(time / 8);

  const filamentAlpha = smoothstep(0.05, 0.45, time) * (1 - smoothstep(2.0, 2.5, time));
  if (filamentAlpha > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = filamentAlpha;
    const beamH = 260 * easeOutExpo(invLerp(0.1, 1.8, time));
    const grad = ctx.createLinearGradient(cx, cy - beamH, cx, cy + beamH);
    grad.addColorStop(0, "rgba(34, 211, 238, 0)");
    grad.addColorStop(0.5, "rgba(255, 255, 255, 0.95)");
    grad.addColorStop(1, "rgba(168, 85, 247, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(cx - 1.5, cy - beamH, 3, beamH * 2);

    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 180 + Math.sin(time * 5) * 20);
    glow.addColorStop(0, "rgba(255, 255, 255, 0.7)");
    glow.addColorStop(0.2, "rgba(34, 211, 238, 0.38)");
    glow.addColorStop(1, "rgba(5, 7, 14, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 200, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  for (let i = 0; i < 4; i += 1) {
    const startT = 0.5 + i * 0.45;
    const prog = invLerp(startT, 8.0, time);
    if (prog <= 0) continue;
    const radius = 50 + prog * 520 + (i % 2) * 30;
    const fade = smoothstep(0, 0.15, prog) * (1 - smoothstep(0.75, 1.0, time / 8));
    ctx.save();
    ctx.rotate(0);
    ctx.strokeStyle = i % 2 === 0 ? `rgba(34, 211, 238, ${0.22 * fade})` : `rgba(99, 102, 241, ${0.18 * fade})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  const questionIn = smoothstep(1.9, 2.5, time);
  const questionOut = 1 - smoothstep(3.6, 4.0, time);
  const qAlpha = questionIn * questionOut;
  if (qAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = qAlpha;
    const lift = lerp(22, 0, easeOutCubic(questionIn));

    ctx.font = `600 18px ${FONTS.mono}`;
    ctx.fillStyle = PALETTE.cyan;
    ctx.textBaseline = "middle";
    drawSpacedText(ctx, "A NEW PARADIGM FOR MOTION", cx, cy - 52 + lift, 8, "center");

    ctx.font = `700 68px ${FONTS.display}`;
    const hGrad = ctx.createLinearGradient(cx - 380, cy, cx + 380, cy);
    hGrad.addColorStop(0, "#e2e8f0");
    hGrad.addColorStop(0.5, "#ffffff");
    hGrad.addColorStop(1, "#bae6fd");
    ctx.fillStyle = hGrad;
    drawSpacedText(ctx, "WHAT IF VIDEO WAS", cx, cy + 16 + lift, 6, "center");
    ctx.restore();
  }

  const words: readonly { readonly text: string; readonly start: number; readonly y: number; readonly c1: string; readonly c2: string }[] = [
    { text: "DETERMINISTIC.", start: 4.0, y: cy - 118, c1: "#67e8f9", c2: "#22d3ee" },
    { text: "VERSIONED.", start: 5.0, y: cy + 2, c1: "#a5b4fc", c2: "#818cf8" },
    { text: "CODE.", start: 5.5, y: cy + 124, c1: "#f9a8d4", c2: "#ec4899" },
  ];

  const wordsFadeOut = 1 - smoothstep(7.45, 7.98, time);
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i]!;
    if (time < w.start) continue;
    const p = invLerp(w.start, w.start + 0.42, time);
    const sp = springOut(p, 11, 7.5);
    const flash = Math.exp(-(time - w.start) * 6.5);
    const alpha = clamp01(p * 3) * wordsFadeOut;
    if (alpha <= 0.01) continue;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, w.y);
    const sc = lerp(1.16, 1.0, easeOutCubic(p)) * (0.94 + 0.06 * sp);
    ctx.scale(sc, sc);

    if (flash > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const fg = ctx.createRadialGradient(0, 0, 10, 0, 0, 420);
      fg.addColorStop(0, `rgba(255, 255, 255, ${flash * 0.28})`);
      fg.addColorStop(0.4, `rgba(34, 211, 238, ${flash * 0.14})`);
      fg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(0, 0, 420, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    ctx.font = `800 ${i === 2 ? 96 : 78}px ${FONTS.display}`;
    ctx.textBaseline = "middle";
    const tg = ctx.createLinearGradient(-320, -40, 320, 40);
    tg.addColorStop(0, "#ffffff");
    tg.addColorStop(0.55, w.c1);
    tg.addColorStop(1, w.c2);
    ctx.fillStyle = tg;
    ctx.shadowColor = w.c2;
    ctx.shadowBlur = 24 + flash * 32;
    drawSpacedText(ctx, w.text, 0, 0, i === 2 ? 12 : 7, "center");
    ctx.restore();
  }

  if (time >= 6.0) {
    const build = invLerp(6.0, 8.0, time);
    const accel = build * build;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const rayCount = 16;
    for (let i = 0; i < rayCount; i += 1) {
      const ang = (i / rayCount) * TAU + accel * 1.4;
      const rInner = lerp(420, 18, easeInOutCubic(build));
      const rOuter = rInner + lerp(140, 480, accel);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * rInner, cy + Math.sin(ang) * rInner);
      ctx.lineTo(cx + Math.cos(ang) * rOuter, cy + Math.sin(ang) * rOuter);
      ctx.strokeStyle = i % 2 === 0 ? `rgba(34, 211, 238, ${0.42 * build})` : `rgba(168, 85, 247, ${0.38 * build})`;
      ctx.lineWidth = 1.5 + accel * 2.5;
      ctx.stroke();
    }
    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, lerp(40, 340, accel));
    core.addColorStop(0, `rgba(255, 255, 255, ${0.85 * accel})`);
    core.addColorStop(0.35, `rgba(34, 211, 238, ${0.55 * accel})`);
    core.addColorStop(1, "rgba(5, 7, 14, 0)");
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, 360, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  if (t > 0.99) {
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}

export function drawHeroRevealScene(
  ctx: CanvasCtx,
  width: number,
  height: number,
  time: number,
): void {
  const localT = time - 8.0;
  const cx = width * 0.5;
  const pulse = beatPulse(time, 5.2);

  if (localT < 1.3) {
    const p = invLerp(0, 1.3, localT);
    const waveR = easeOutExpo(p) * 980;
    const waveA = (1 - smoothstep(0.1, 1.0, p)) * 0.72;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.beginPath();
    ctx.arc(cx, 286, waveR, 0, TAU);
    ctx.strokeStyle = `rgba(103, 232, 249, ${waveA})`;
    ctx.lineWidth = lerp(24, 2, p);
    ctx.stroke();

    const streakW = width * 0.85 * (1 - p * 0.35);
    const streak = ctx.createLinearGradient(cx - streakW * 0.5, 286, cx + streakW * 0.5, 286);
    streak.addColorStop(0, "rgba(34,211,238,0)");
    streak.addColorStop(0.5, `rgba(224,242,254,${waveA * 0.9})`);
    streak.addColorStop(1, "rgba(168,85,247,0)");
    ctx.fillStyle = streak;
    ctx.fillRect(cx - streakW * 0.5, 282, streakW, 8);
    ctx.restore();
  }

  const fadeOut = 1 - smoothstep(15.4, 16.0, time);
  ctx.save();
  ctx.globalAlpha = fadeOut;

  const logoReveal = smoothstep(0, 0.75, localT);
  drawCinecodeLogo(ctx, cx, 286, 1.12, time, logoReveal, pulse * 0.75);

  const titleIn = invLerp(0.15, 0.95, localT);
  const tracking = lerp(28, 16, easeOutCubic(titleIn));
  const sweep1 = invLerp(0.45, 2.0, localT);
  const sweep2 = invLerp(4.8, 6.2, localT);
  const sweep = sweep1 < 1.2 ? sweep1 : sweep2;
  drawMetallicWordmark(ctx, "CINECODE", cx, 496, 108, sweep, titleIn, tracking);

  const subIn = smoothstep(0.95, 1.65, localT);
  if (subIn > 0.01) {
    ctx.save();
    ctx.globalAlpha = subIn * fadeOut;
    const subY = lerp(602, 584, easeOutCubic(subIn));
    ctx.font = `500 28px ${FONTS.sans}`;
    ctx.fillStyle = "#cbd5e1";
    ctx.textBaseline = "middle";
    drawSpacedText(ctx, "THE DETERMINISTIC CODE-FIRST VIDEO ENGINE", cx, subY, 5.5, "center");
    ctx.restore();
  }

  const pillars: readonly {
    readonly code: string;
    readonly title: string;
    readonly desc: string;
    readonly color: string;
    readonly delay: number;
  }[] = [
    {
      code: "01",
      title: "TYPESCRIPT NATIVE",
      desc: "Composable scenes, typed AIR & | strict offline validation",
      color: PALETTE.cyan,
      delay: 1.85,
    },
    {
      code: "02",
      title: "DETERMINISTIC",
      desc: "Seeded PRNG & bit-identical | frames across every platform",
      color: PALETTE.indigo,
      delay: 2.35,
    },
    {
      code: "03",
      title: "CINEMA PIPELINE",
      desc: "Keyframe springs, GPU bloom, | particles & real-time 3D meshes",
      color: PALETTE.violet,
      delay: 2.85,
    },
    {
      code: "04",
      title: "STUDIO AUDIO DSP",
      desc: "48 kHz multi-bus synth, hall | reverb & -14 LUFS mastering",
      color: PALETTE.emerald,
      delay: 3.35,
    },
  ];

  const cardW = 368;
  const gap = 28;
  const totalW = pillars.length * cardW + (pillars.length - 1) * gap;
  const startX = (width - totalW) * 0.5;
  const baseY = 676;

  for (let i = 0; i < pillars.length; i += 1) {
    const p = pillars[i]!;
    const prog = invLerp(p.delay, p.delay + 0.58, localT);
    if (prog <= 0) continue;
    const sp = springOut(prog, 10, 7.2);
    const x = startX + i * (cardW + gap);
    const y = baseY + (1 - sp) * 44;

    ctx.save();
    ctx.globalAlpha = clamp01(prog * 2.2) * fadeOut;
    drawGlassCard(ctx, {
      x,
      y,
      width: cardW,
      height: 184,
      radius: 20,
      borderAccent: p.color,
      glowColor: p.color,
      glowAlpha: 0.11 + pulse * 0.05,
    });

    roundedRectPath(ctx, x + 26, y + 26, 46, 26, 8);
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fill();
    ctx.font = `700 13px ${FONTS.mono}`;
    ctx.fillStyle = p.color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(p.code, x + 49, y + 40);

    ctx.beginPath();
    ctx.arc(x + cardW - 32, y + 39, 5, 0, TAU);
    ctx.fillStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.textAlign = "left";
    ctx.font = `700 20px ${FONTS.display}`;
    ctx.fillStyle = PALETTE.white;
    ctx.fillText(p.title, x + 26, y + 86);

    ctx.font = `400 15px ${FONTS.sans}`;
    ctx.fillStyle = "#94a3b8";
    const lines = p.desc.split(" | ");
    ctx.fillText(lines[0] ?? "", x + 26, y + 122);
    if (lines[1]) {
      ctx.fillText(lines[1], x + 26, y + 146);
    }

    ctx.restore();
  }

  ctx.restore();
}
