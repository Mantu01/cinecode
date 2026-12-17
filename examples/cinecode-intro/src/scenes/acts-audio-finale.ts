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
  getSpectrumAt,
  roundedRectPath,
} from "./primitives.ts";

const ANSI_COLORS: Record<number, string> = { 32: "#4ade80", 36: "#22d3ee" };

function parseAnsi(input: string): ReadonlyArray<ReadonlyArray<{ readonly text: string; readonly color?: string; readonly bold?: boolean }>> {
  const escRe = /\x1b\[([0-9;]*)m/g;
  return input.split("\n").map((line) => {
    const segs: Array<{ text: string; color?: string; bold?: boolean }> = [];
    let color: string | undefined;
    let bold = false;
    let last = 0;
    for (const m of line.matchAll(escRe)) {
      const idx = m.index ?? 0;
      if (idx > last) segs.push({ text: line.slice(last, idx), color, bold });
      for (const code of m[1]!.split(";").map(Number)) {
        if (code === 0) { color = undefined; bold = false; }
        else if (code === 1) bold = true;
        else if (ANSI_COLORS[code]) color = ANSI_COLORS[code];
      }
      last = idx + m[0].length;
    }
    if (last < line.length) segs.push({ text: line.slice(last), color, bold });
    return segs;
  });
}

export function drawAudioEngineScene(
  ctx: CanvasCtx,
  width: number,
  height: number,
  time: number,
): void {
  const localT = time - 38.0;
  const enter = smoothstep(0, 0.65, localT);
  const exit = 1 - smoothstep(9.35, 10.0, localT);
  const alpha = enter * exit;
  if (alpha <= 0.01) return;

  const pulse = beatPulse(time, 4.8);
  const dropBoost = smoothstep(3.9, 4.3, localT);
  const { rms, bands } = getSpectrumAt(time);
  const cx = width * 0.5;

  ctx.save();
  ctx.globalAlpha = alpha;

  ctx.font = `700 16px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.magenta;
  ctx.textBaseline = "middle";
  drawSpacedText(ctx, "CINECODE / AUDIO ENGINE", cx, 104, 7, "center");

  ctx.font = `800 50px ${FONTS.display}`;
  ctx.fillStyle = PALETTE.white;
  drawSpacedText(ctx, "Studio Synthesis, Convolution & Mastering", cx, 152, 1, "center");

  const nodes = [
    { label: "48kHz SYNTH", c: PALETTE.cyan },
    { label: "HALL IR REVERB", c: PALETTE.sky },
    { label: "PARAMETRIC EQ", c: PALETTE.indigo },
    { label: "SIDECHAIN COMP", c: PALETTE.violet },
    { label: "-14 LUFS LIMIT", c: PALETTE.magenta },
  ];
  const nodeW = 264;
  const nodeGap = 48;
  const chainW = nodes.length * nodeW + (nodes.length - 1) * nodeGap;
  const chainStartX = (width - chainW) * 0.5;
  const chainY = 216;

  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i]!;
    const nx = chainStartX + i * (nodeW + nodeGap);
    const active = smoothstep(0.15 + i * 0.25, 0.55 + i * 0.25, localT);
    const nodeGlow = active * (0.12 + dropBoost * 0.1 + pulse * 0.06);

    if (i < nodes.length - 1) {
      const lineY = chainY + 32;
      ctx.strokeStyle = "rgba(148, 184, 255, 0.26)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(nx + nodeW, lineY);
      ctx.lineTo(nx + nodeW + nodeGap, lineY);
      ctx.stroke();

      const sigP = (localT * 1.4 - i * 0.2) % 1;
      if (sigP >= 0) {
        ctx.beginPath();
        ctx.arc(lerp(nx + nodeW, nx + nodeW + nodeGap, sigP), lineY, 3.5, 0, TAU);
        ctx.fillStyle = n.c;
        ctx.fill();
      }
    }

    drawGlassCard(ctx, {
      x: nx,
      y: chainY,
      width: nodeW,
      height: 64,
      radius: 14,
      borderAccent: n.c,
      glowColor: n.c,
      glowAlpha: nodeGlow,
    });
    ctx.beginPath();
    ctx.arc(nx + 24, chainY + 32, 4.5, 0, TAU);
    ctx.fillStyle = n.c;
    ctx.fill();
    ctx.font = `700 13px ${FONTS.mono}`;
    ctx.fillStyle = PALETTE.white;
    ctx.textAlign = "left";
    ctx.fillText(n.label, nx + 40, chainY + 33);
  }

  const wheelCx = 510;
  const wheelCy = 618;
  const baseR = 148 + rms * 24 + dropBoost * pulse * 12;

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const wheelHalo = ctx.createRadialGradient(wheelCx, wheelCy, 24, wheelCx, wheelCy, 320);
  wheelHalo.addColorStop(0, `rgba(34, 211, 238, ${0.22 + rms * 0.28})`);
  wheelHalo.addColorStop(0.5, `rgba(168, 85, 247, ${0.14 + dropBoost * 0.1})`);
  wheelHalo.addColorStop(1, "rgba(5, 7, 14, 0)");
  ctx.fillStyle = wheelHalo;
  ctx.beginPath();
  ctx.arc(wheelCx, wheelCy, 320, 0, TAU);
  ctx.fill();

  const mirrorCount = bands.length * 2;
  for (let i = 0; i < mirrorCount; i += 1) {
    const bIdx = i < bands.length ? i : mirrorCount - 1 - i;
    const energy = bands[bIdx] ?? 0;
    const ang = (i / mirrorCount) * TAU - Math.PI * 0.5 + time * 0.18;
    const barLen = 14 + energy * (120 + dropBoost * 42);
    const x0 = wheelCx + Math.cos(ang) * baseR;
    const y0 = wheelCy + Math.sin(ang) * baseR;
    const x1 = wheelCx + Math.cos(ang) * (baseR + barLen);
    const y1 = wheelCy + Math.sin(ang) * (baseR + barLen);

    const mix = bIdx / bands.length;
    ctx.strokeStyle =
      mix < 0.33
        ? `rgba(34, 211, 238, ${0.65 + energy * 0.35})`
        : mix < 0.66
          ? `rgba(129, 140, 248, ${0.65 + energy * 0.35})`
          : `rgba(236, 72, 153, ${0.65 + energy * 0.35})`;
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(wheelCx, wheelCy, baseR - 14, 0, TAU);
  const coreG = ctx.createRadialGradient(wheelCx, wheelCy, 10, wheelCx, wheelCy, baseR - 14);
  coreG.addColorStop(0, "rgba(18, 28, 56, 0.96)");
  coreG.addColorStop(1, "rgba(7, 11, 24, 0.94)");
  ctx.fillStyle = coreG;
  ctx.fill();
  ctx.strokeStyle = "rgba(103, 232, 249, 0.55)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.font = `700 13px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.cyan;
  ctx.fillText("LOUDNESS TARGET", wheelCx, wheelCy - 28);
  ctx.font = `800 42px ${FONTS.display}`;
  ctx.fillStyle = PALETTE.white;
  ctx.fillText("-14.0 LUFS", wheelCx, wheelCy + 10);
  ctx.font = `600 13px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.emerald;
  ctx.fillText(`TRUE PEAK -1.35 dBTP`, wheelCx, wheelCy + 46);
  ctx.restore();

  const cardX = 910;
  const cardY = 326;
  const cardW = 876;
  const cardH = 594;

  drawGlassCard(ctx, {
    x: cardX,
    y: cardY,
    width: cardW,
    height: cardH,
    radius: 22,
    borderAccent: "rgba(168, 85, 247, 0.35)",
    glowColor: PALETTE.violet,
    glowAlpha: 0.12 + rms * 0.08,
  });

  ctx.textAlign = "left";
  ctx.font = `700 14px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.cyan;
  ctx.fillText("32-BAND LOGARITHMIC SPECTRUM ANALYZER", cardX + 34, cardY + 40);

  const specX = cardX + 34;
  const specW = cardW - 68;
  const specBottom = cardY + 312;
  const specH = 220;
  const slotW = specW / bands.length;
  const barW = slotW * 0.64;

  for (let g = 0; g <= 3; g += 1) {
    const gy = specBottom - (g / 3) * specH;
    ctx.strokeStyle = "rgba(148, 184, 255, 0.1)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(specX, gy);
    ctx.lineTo(specX + specW, gy);
    ctx.stroke();
  }

  for (let b = 0; b < bands.length; b += 1) {
    const raw = bands[b] ?? 0;
    const tilt = 1 + (b / bands.length) * 0.45;
    const val = clamp01(Math.pow(raw, 0.78) * (0.94 + dropBoost * 0.24) * tilt);
    const h = Math.max(8, val * specH);
    const bx = specX + b * slotW + (slotW - barW) * 0.5;
    const by = specBottom - h;
    const grad = ctx.createLinearGradient(bx, specBottom, bx, specBottom - specH * 0.85);
    grad.addColorStop(0, PALETTE.cyan);
    grad.addColorStop(0.55, PALETTE.indigo);
    grad.addColorStop(1, PALETTE.magenta);
    roundedRectPath(ctx, bx, by, barW, h, 4);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(bx, by - 4, barW, 2.5);
  }

  const scopeY = cardY + 450;
  const scopeH = 160;
  roundedRectPath(ctx, specX, scopeY - scopeH * 0.5, specW, scopeH, 14);
  ctx.fillStyle = "rgba(4, 8, 20, 0.8)";
  ctx.fill();
  ctx.strokeStyle = "rgba(148, 184, 255, 0.14)";
  ctx.stroke();

  ctx.font = `700 12px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.silver;
  ctx.fillText("STEREO PHASE OSCILLOSCOPE • L / R", specX + 18, scopeY - scopeH * 0.5 + 22);

  for (let ch = 0; ch < 2; ch += 1) {
    ctx.beginPath();
    const pts = 96;
    for (let i = 0; i <= pts; i += 1) {
      const p = i / pts;
      const sx = lerp(specX + 16, specX + specW - 16, p);
      const env = Math.sin(p * Math.PI);
      const amp = (16 + rms * 38 + dropBoost * pulse * 14) * env;
      const wave =
        Math.sin(p * TAU * (3 + ch) - time * (9 + ch * 2.5)) * 0.65 +
        Math.sin(p * TAU * (7 + ch * 2) + time * 14) * 0.35;
      const sy = scopeY + 8 + wave * amp;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.strokeStyle = ch === 0 ? PALETTE.cyan : PALETTE.magenta;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  ctx.font = `600 12px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText("48,000 HZ  •  24-BIT PCM  •  NO CLIPPING  •  SUB-MIX SYNCED", specX, cardY + cardH - 28);

  ctx.restore();
}

const TERM_LOGS: readonly {
  readonly time: number;
  readonly ansi: string;
  readonly kind: "cmd" | "log";
}[] = [
  {
    time: 0.25,
    kind: "cmd",
    ansi: "\x1b[36m$\x1b[0m \x1b[1mnpx cinecode validate --strict --json\x1b[0m",
  },
  {
    time: 1.65,
    kind: "log",
    ansi: "\x1b[32m[PASS]\x1b[0m  Project manifest & four roots verified (0 issues)",
  },
  {
    time: 2.05,
    kind: "log",
    ansi: "\x1b[32m[PASS]\x1b[0m  Determinism scan: clean across 8 source modules",
  },
  {
    time: 2.45,
    kind: "log",
    ansi: "\x1b[36m[AUDIO]\x1b[0m Mastered 48kHz stereo stems (-14.0 LUFS, -1.35 dBTP)",
  },
  {
    time: 2.9,
    kind: "cmd",
    ansi: "\x1b[36m$\x1b[0m \x1b[1mnpx cinecode render --quality final --fps 60 --out cinecode-intro.mp4\x1b[0m",
  },
];

export function drawTerminalFinaleScene(
  ctx: CanvasCtx,
  width: number,
  height: number,
  time: number,
): void {
  const localT = time - 48.0;
  const enter = smoothstep(0, 0.55, localT);
  const exit = 1 - smoothstep(5.55, 6.0, localT);
  const alpha = enter * exit;
  if (alpha <= 0.01) return;

  const cx = width * 0.5;
  ctx.save();
  ctx.globalAlpha = alpha;

  const lift = lerp(24, 0, easeOutCubic(enter));
  ctx.font = `700 16px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.cyan;
  ctx.textBaseline = "middle";
  drawSpacedText(ctx, "SHIP IN ONE COMMAND", cx, 108 + lift, 7, "center");

  ctx.font = `800 50px ${FONTS.display}`;
  ctx.fillStyle = PALETTE.white;
  drawSpacedText(ctx, "Validate. Render. Deliver.", cx, 158 + lift, 1, "center");

  const termW = 1440;
  const termH = 680;
  const termX = (width - termW) * 0.5;
  const termY = 224 + lift;

  drawGlassCard(ctx, {
    x: termX,
    y: termY,
    width: termW,
    height: termH,
    radius: 22,
    borderAccent: "rgba(34, 211, 238, 0.36)",
    glowColor: PALETTE.cyan,
    glowAlpha: 0.14,
  });

  ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
  roundedRectPath(ctx, termX + 2, termY + 2, termW - 4, 54, 20);
  ctx.fill();

  const dots = ["#ef4444", "#f59e0b", "#22c55e"];
  for (let d = 0; d < 3; d += 1) {
    ctx.beginPath();
    ctx.arc(termX + 34 + d * 22, termY + 29, 6.5, 0, TAU);
    ctx.fillStyle = dots[d]!;
    ctx.fill();
  }

  ctx.font = `600 15px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.silver;
  ctx.textAlign = "center";
  ctx.fillText("bash  —  cinecode-intro  —  1920×1080 @ 60fps", cx, termY + 30);

  let rowY = termY + 110;
  ctx.textAlign = "left";
  ctx.font = `500 22px ${FONTS.mono}`;

  for (let i = 0; i < TERM_LOGS.length; i += 1) {
    const entry = TERM_LOGS[i]!;
    if (localT < entry.time) continue;
    const segments = parseAnsi(entry.ansi)[0] ?? [];
    let plainTotal = 0;
    for (const s of segments) plainTotal += s.text.length;

    let charsAllowed = plainTotal;
    if (entry.kind === "cmd") {
      const cmdDur = i === 0 ? 1.1 : 1.05;
      charsAllowed = Math.floor(plainTotal * clamp01((localT - entry.time) / cmdDur));
    }

    let x = termX + 56;
    let remaining = charsAllowed;
    for (const seg of segments) {
      if (remaining <= 0) break;
      const chunk = remaining >= seg.text.length ? seg.text : seg.text.slice(0, remaining);
      ctx.font = `${seg.bold ? 700 : 500} 22px ${FONTS.mono}`;
      ctx.fillStyle =
        seg.text.includes("$")
          ? PALETTE.cyan
          : seg.text.includes("[PASS]")
            ? PALETTE.emerald
            : seg.text.includes("[AUDIO]")
              ? PALETTE.cyan
              : seg.bold
                ? PALETTE.white
                : seg.color && seg.color !== "#ffffff" && seg.color !== "#e5e5e5"
                  ? seg.color
                  : "#e2e8f0";
      ctx.fillText(chunk, x, rowY);
      x += ctx.measureText(chunk).width;
      remaining -= seg.text.length;
    }

    const nextEntryTime = i + 1 < TERM_LOGS.length ? TERM_LOGS[i + 1]!.time : 99;
    if (localT < nextEntryTime && entry.kind === "cmd" && Math.floor(localT * 4) % 2 === 0) {
      ctx.fillStyle = PALETTE.cyan;
      ctx.fillRect(x + 4, rowY - 12, 12, 24);
    }

    rowY += entry.kind === "cmd" ? 64 : 52;
  }

  if (localT >= 4.0) {
    const prog = easeInOutCubic(invLerp(4.0, 5.55, localT));
    const barX = termX + 56;
    const barY = termY + 438;
    const barW = termW - 112;

    ctx.font = `600 18px ${FONTS.mono}`;
    ctx.fillStyle = PALETTE.silver;
    const frameDone = Math.round(prog * 3600);
    ctx.fillText(`Encoding frames  ${frameDone} / 3600  (${Math.round(prog * 100)}%)`, barX, barY - 26);

    roundedRectPath(ctx, barX, barY, barW, 24, 12);
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fill();

    const pGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
    pGrad.addColorStop(0, PALETTE.cyan);
    pGrad.addColorStop(0.55, PALETTE.indigo);
    pGrad.addColorStop(1, PALETTE.magenta);
    roundedRectPath(ctx, barX, barY, Math.max(24, barW * prog), 24, 12);
    ctx.fillStyle = pGrad;
    ctx.fill();

    if (localT >= 5.4) {
      const doneAlpha = smoothstep(5.4, 5.65, localT);
      ctx.save();
      ctx.globalAlpha = doneAlpha * alpha;
      ctx.font = `700 22px ${FONTS.mono}`;
      ctx.fillStyle = PALETTE.emerald;
      ctx.fillText("[DONE]  Rendered cinecode-intro.mp4  •  60.00s  •  H.264 High  •  AAC 320 kbps", barX, barY + 72);
      ctx.restore();
    }
  }

  if (localT >= 5.2) {
    const surge = invLerp(5.2, 6.0, localT);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const fg = ctx.createRadialGradient(cx, height * 0.5, 10, cx, height * 0.5, 680 * surge);
    fg.addColorStop(0, `rgba(255, 255, 255, ${0.42 * surge * surge})`);
    fg.addColorStop(0.5, `rgba(34, 211, 238, ${0.22 * surge * surge})`);
    fg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = fg;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  ctx.restore();
}

export function drawBrandLockupScene(
  ctx: CanvasCtx,
  width: number,
  height: number,
  time: number,
): void {
  const localT = time - 54.0;
  const cx = width * 0.5;
  const pulse = beatPulse(time, 4.5);
  const fadeOut = 1 - smoothstep(4.2, 5.95, localT);
  if (fadeOut <= 0.005) return;

  ctx.save();
  ctx.globalAlpha = fadeOut;

  if (localT < 1.5) {
    const p = invLerp(0, 1.5, localT);
    const waveR = easeOutExpo(p) * 1120;
    const waveA = (1 - smoothstep(0.08, 1.0, p)) * 0.78;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.beginPath();
    ctx.arc(cx, 316, waveR, 0, TAU);
    ctx.strokeStyle = `rgba(103, 232, 249, ${waveA})`;
    ctx.lineWidth = lerp(28, 2, p);
    ctx.stroke();

    for (let i = 0; i < 12; i += 1) {
      const ang = (i / 12) * TAU + localT * 0.12;
      ctx.beginPath();
      ctx.moveTo(cx, 316);
      ctx.lineTo(cx + Math.cos(ang) * 760 * (1 - p * 0.2), 316 + Math.sin(ang) * 420 * (1 - p * 0.2));
      ctx.strokeStyle = i % 2 === 0 ? `rgba(34,211,238,${waveA * 0.35})` : `rgba(168,85,247,${waveA * 0.35})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.restore();
  }

  const logoScale = 1.28 + pulse * 0.02;
  drawCinecodeLogo(ctx, cx, 316, logoScale, time, smoothstep(0, 0.5, localT), pulse * 0.9);

  const sweep = invLerp(0.35, 2.2, localT);
  const track = lerp(30, 18, easeOutCubic(invLerp(0, 0.85, localT)));
  drawMetallicWordmark(ctx, "CINECODE", cx, 536, 122, sweep, smoothstep(0.05, 0.65, localT), track);

  const tagIn = smoothstep(0.6, 1.25, localT);
  if (tagIn > 0.01) {
    ctx.save();
    ctx.globalAlpha = tagIn * fadeOut;
    ctx.font = `500 32px ${FONTS.sans}`;
    ctx.fillStyle = PALETTE.silver;
    ctx.textBaseline = "middle";
    drawSpacedText(ctx, "DETERMINISTIC.  CODE-FIRST.  CINEMA-GRADE.", cx, 636, 4.5, "center");
    ctx.restore();
  }

  const ctaIn = invLerp(1.15, 1.85, localT);
  if (ctaIn > 0.01) {
    const sp = springOut(ctaIn, 10, 7.2);
    const pillW = 540;
    const pillH = 68;
    const pillX = cx - pillW * 0.5;
    const pillY = 720 + (1 - sp) * 26;

    ctx.save();
    ctx.globalAlpha = clamp01(ctaIn * 2) * fadeOut;
    drawGlassCard(ctx, {
      x: pillX,
      y: pillY,
      width: pillW,
      height: pillH,
      radius: 34,
      borderAccent: PALETTE.cyan,
      glowColor: PALETTE.cyan,
      glowAlpha: 0.22 + pulse * 0.08,
    });

    ctx.font = `700 22px ${FONTS.mono}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillStyle = PALETTE.cyan;
    const promptW = ctx.measureText("$ npm create cinecode@latest").width;
    const tx = cx - promptW * 0.5;
    ctx.textAlign = "left";
    ctx.fillStyle = PALETTE.cyan;
    ctx.fillText("$ ", tx, pillY + pillH * 0.5 + 1);
    const dollarW = ctx.measureText("$ ").width;
    ctx.fillStyle = PALETTE.white;
    ctx.fillText("npm create cinecode@latest", tx + dollarW, pillY + pillH * 0.5 + 1);

    ctx.textAlign = "center";
    ctx.font = `600 13px ${FONTS.mono}`;
    ctx.fillStyle = PALETTE.muted;
    drawSpacedText(ctx, "TYPESCRIPT  •  NODE 22+  •  MIT LICENSE", cx, pillY + 106, 4, "center");
    ctx.restore();
  }

  ctx.restore();
}
