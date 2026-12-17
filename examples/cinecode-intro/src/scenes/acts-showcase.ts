import { icosahedron, torusKnot, type MeshGeometry } from "cinecode/3d";
import { noise2d, random } from "cinecode/core";
import {
  type CanvasCtx,
  FONTS,
  PALETTE,
  TAU,
  beatPulse,
  clamp,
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
  drawGlassCard,
  drawSpacedText,
  getSpectrumAt,
  roundedRectPath,
} from "./primitives.ts";

const TS_KEYWORDS = new Set(["import", "from", "export", "default", "const", "let", "return", "true", "false"]);
const TOKEN_RE = /("[^"]*"|'[^']*'|\b\d+(?:\.\d+)?\b|[A-Za-z_][A-Za-z0-9_]*|[{}()[\].,:;]|=>|[=+\-*/<>]+|\s+)/g;

function tokenizeCode(source: string): ReadonlyArray<ReadonlyArray<{ readonly text: string; readonly type: string }>> {
  return source.split("\n").map((line) => {
    const out: Array<{ text: string; type: string }> = [];
    for (const m of line.matchAll(TOKEN_RE)) {
      const text = m[0];
      let type = "plain";
      if (text.startsWith('"') || text.startsWith("'")) type = "string";
      else if (/^\d/.test(text)) type = "number";
      else if (TS_KEYWORDS.has(text)) type = "keyword";
      else if (/^[{}()[\].,:;]+$/.test(text)) type = "punctuation";
      else if (/^[=+\-*/<>]+$/.test(text)) type = "operator";
      else if (/^[A-Z]/.test(text)) type = "type";
      else if (/^[A-Za-z_]/.test(text) && line.slice((m.index ?? 0) + text.length).startsWith("(")) type = "function";
      out.push({ text, type });
    }
    return out;
  });
}

const CODE_SNIPPET = [
  'import { compose, track, scene, text, springTo } from "cinecode";',
  "",
  "export default compose({ width: 1920, height: 1080, fps: 60 }, [",
  '  track("visuals", [',
  '    scene({ duration: 4, transition: "irisOpen" }, [',
  '      gradient({ colors: ["#22d3ee", "#6366f1", "#ec4899"] }),',
  "      particles({ count: 240, seed: 2026, glow: 0.85 }),",
  '      text("Hello, Cinema", {',
  "        fontSize: 88,",
  "        weight: 800,",
  "        scale: spring(0, 1.0),",
  '      }).effect("bloom", { intensity: 0.48 }),',
  "    ]),",
  "  ]),",
  '  track("audio", [audio("./media/soundtrack.wav", { lufs: -14 })]),',
  "]);",
].join("\n");

const TOKEN_LINES = tokenizeCode(CODE_SNIPPET);

function tokenColor(type: string): string {
  switch (type) {
    case "keyword":
      return "#c084fc";
    case "string":
      return "#34d399";
    case "number":
      return "#fbbf24";
    case "function":
      return "#38bdf8";
    case "type":
      return "#67e8f9";
    case "operator":
      return "#f472b6";
    case "punctuation":
      return "#94a3b8";
    default:
      return "#f1f5f9";
  }
}

const PREVIEW_PARTICLES = (() => {
  const rng = random(202603);
  const pts: { angle: number; dist: number; speed: number; size: number; color: string }[] = [];
  const colors = [PALETTE.cyan, PALETTE.sky, PALETTE.violet, PALETTE.magenta, PALETTE.white];
  for (let i = 0; i < 64; i += 1) {
    pts.push({
      angle: rng.range(0, TAU),
      dist: rng.range(0.18, 0.92),
      speed: rng.range(0.28, 0.85) * (i % 2 === 0 ? 1 : -1),
      size: rng.range(1.8, 4.4),
      color: colors[i % colors.length]!,
    });
  }
  return pts;
})();

export function drawCodeToCinemaScene(
  ctx: CanvasCtx,
  width: number,
  height: number,
  time: number,
): void {
  const localT = time - 16.0;
  const enter = smoothstep(0, 0.65, localT);
  const exit = 1 - smoothstep(9.35, 10.0, localT);
  const alpha = enter * exit;
  if (alpha <= 0.01) return;

  const pulse = beatPulse(time, 5.2);
  const { rms } = getSpectrumAt(time);

  ctx.save();
  ctx.globalAlpha = alpha;

  const headLift = lerp(24, 0, easeOutCubic(enter));
  ctx.font = `700 16px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.cyan;
  ctx.textBaseline = "middle";
  drawSpacedText(ctx, "DEVELOPER WORKFLOW", width * 0.5, 104 + headLift, 7, "center");

  ctx.font = `800 50px ${FONTS.display}`;
  ctx.fillStyle = PALETTE.white;
  drawSpacedText(ctx, "Code compiles straight into cinema.", width * 0.5, 152 + headLift, 1, "center");

  const cardY = 216;
  const cardH = 720;
  const leftX = 110;
  const leftW = 816;
  const rightX = 994;
  const rightW = 816;

  drawGlassCard(ctx, {
    x: leftX,
    y: cardY,
    width: leftW,
    height: cardH,
    radius: 22,
    borderAccent: "rgba(99, 102, 241, 0.36)",
    glowColor: PALETTE.indigo,
    glowAlpha: 0.14,
  });

  drawGlassCard(ctx, {
    x: rightX,
    y: cardY,
    width: rightW,
    height: cardH,
    radius: 22,
    borderAccent: "rgba(34, 211, 238, 0.38)",
    glowColor: PALETTE.cyan,
    glowAlpha: 0.14 + pulse * 0.05,
  });

  ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
  roundedRectPath(ctx, leftX + 2, cardY + 2, leftW - 4, 54, 20);
  ctx.fill();
  roundedRectPath(ctx, rightX + 2, cardY + 2, rightW - 4, 54, 20);
  ctx.fill();

  const dots = ["#ef4444", "#f59e0b", "#22c55e"];
  for (let d = 0; d < 3; d += 1) {
    ctx.beginPath();
    ctx.arc(leftX + 30 + d * 20, cardY + 29, 6, 0, TAU);
    ctx.fillStyle = dots[d]!;
    ctx.fill();
  }
  ctx.font = `600 15px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.silver;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("src/scenes/hero.ts", leftX + 104, cardY + 30);

  ctx.fillStyle = "#67e8f9";
  ctx.textAlign = "right";
  ctx.fillText("TS 5.9 • STRICT", leftX + leftW - 28, cardY + 30);

  const codeProg = invLerp(0.35, 7.6, localT);
  const totalChars = CODE_SNIPPET.length;
  const shownChars = Math.floor(totalChars * easeInOutCubic(codeProg));

  let remaining = shownChars;
  let activeLine = 0;
  let cursorX = leftX + 76;
  let cursorY = cardY + 96;
  const lineH = 35;

  ctx.font = `500 18px ${FONTS.mono}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  let lineCursorY = cardY + 96;
  for (let l = 0; l < TOKEN_LINES.length; l += 1) {
    const lineTokens = TOKEN_LINES[l]!;
    const lineTextLen = lineTokens.reduce((acc, tk) => acc + tk.text.length, 0);
    const isLineStarted = remaining > 0 || (l === 0 && shownChars >= 0);

    if (remaining >= 0 && remaining <= lineTextLen && codeProg > 0 && codeProg < 0.995) {
      activeLine = l;
      ctx.fillStyle = "rgba(34, 211, 238, 0.08)";
      ctx.fillRect(leftX + 18, lineCursorY - lineH * 0.5, leftW - 36, lineH);
    }

    ctx.fillStyle = "rgba(100, 116, 139, 0.65)";
    ctx.textAlign = "right";
    ctx.fillText(String(l + 1).padStart(2, "0"), leftX + 54, lineCursorY);
    ctx.textAlign = "left";

    if (isLineStarted) {
      let x = leftX + 76;
      let leftForLine = remaining;
      for (const tk of lineTokens) {
        if (leftForLine <= 0) break;
        const slice = leftForLine >= tk.text.length ? tk.text : tk.text.slice(0, leftForLine);
        ctx.fillStyle = tokenColor(tk.type);
        ctx.fillText(slice, x, lineCursorY);
        x += ctx.measureText(slice).width;
        leftForLine -= tk.text.length;
      }
      if (remaining >= 0 && remaining <= lineTextLen) {
        cursorX = x;
        cursorY = lineCursorY;
      }
    }
    remaining -= lineTextLen + 1;
    lineCursorY += lineH;
  }

  if (codeProg > 0.01 && codeProg < 0.99 && Math.floor(localT * 4) % 2 === 0 && activeLine < TOKEN_LINES.length) {
    ctx.fillStyle = PALETTE.cyan;
    ctx.fillRect(cursorX + 2, cursorY - 11, 10, 22);
  }

  ctx.textAlign = "left";
  ctx.fillStyle = PALETTE.silver;
  ctx.font = `600 15px ${FONTS.mono}`;
  ctx.fillText("LIVE PREVIEW • 1920×1080", rightX + 28, cardY + 30);

  const synced = codeProg > 0.2;
  roundedRectPath(ctx, rightX + rightW - 134, cardY + 15, 108, 28, 14);
  ctx.fillStyle = synced ? "rgba(16, 185, 129, 0.18)" : "rgba(245, 158, 11, 0.18)";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.font = `700 12px ${FONTS.mono}`;
  ctx.fillStyle = synced ? PALETTE.emerald : PALETTE.amber;
  ctx.fillText(synced ? "● SYNCED" : "○ COMPILING", rightX + rightW - 80, cardY + 30);

  const vpX = rightX + 36;
  const vpY = cardY + 86;
  const vpW = rightW - 72;
  const vpH = 444;

  ctx.save();
  roundedRectPath(ctx, vpX, vpY, vpW, vpH, 16);
  ctx.clip();

  ctx.fillStyle = "#040712";
  ctx.fillRect(vpX, vpY, vpW, vpH);

  const gradAlpha = smoothstep(0.28, 0.45, codeProg);
  if (gradAlpha > 0.01) {
    const vpCx = vpX + vpW * 0.5;
    const vpCy = vpY + vpH * 0.5;
    const mesh1 = ctx.createRadialGradient(
      vpCx + Math.sin(time * 1.1) * 110,
      vpCy + Math.cos(time * 0.9) * 70,
      20,
      vpCx,
      vpCy,
      vpW * 0.65,
    );
    mesh1.addColorStop(0, `rgba(34, 211, 238, ${0.42 * gradAlpha})`);
    mesh1.addColorStop(0.5, `rgba(99, 102, 241, ${0.28 * gradAlpha})`);
    mesh1.addColorStop(1, "rgba(5, 7, 14, 0)");
    ctx.fillStyle = mesh1;
    ctx.fillRect(vpX, vpY, vpW, vpH);

    const mesh2 = ctx.createRadialGradient(
      vpCx - Math.cos(time * 0.8) * 120,
      vpCy - Math.sin(time * 1.2) * 65,
      15,
      vpCx,
      vpCy,
      vpW * 0.52,
    );
    mesh2.addColorStop(0, `rgba(236, 72, 153, ${0.32 * gradAlpha})`);
    mesh2.addColorStop(1, "rgba(5, 7, 14, 0)");
    ctx.fillStyle = mesh2;
    ctx.fillRect(vpX, vpY, vpW, vpH);
  }

  const partAlpha = smoothstep(0.42, 0.58, codeProg);
  if (partAlpha > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const vpCx = vpX + vpW * 0.5;
    const vpCy = vpY + vpH * 0.5;
    for (const pt of PREVIEW_PARTICLES) {
      const ang = pt.angle + time * pt.speed * 0.45;
      const rx = vpW * 0.42 * pt.dist;
      const ry = vpH * 0.4 * pt.dist;
      const px = vpCx + Math.cos(ang) * rx;
      const py = vpCy + Math.sin(ang * 1.1) * ry;
      ctx.beginPath();
      ctx.arc(px, py, pt.size, 0, TAU);
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = partAlpha * alpha * 0.72;
      ctx.fill();
    }
    ctx.restore();
  }

  const titleProg = invLerp(0.58, 0.76, codeProg);
  if (titleProg > 0.01) {
    const sp = springOut(titleProg, 10.5, 6.8);
    const vpCx = vpX + vpW * 0.5;
    const vpCy = vpY + vpH * 0.5;
    ctx.save();
    ctx.translate(vpCx, vpCy);
    const sc = 0.7 + 0.3 * sp;
    ctx.scale(sc, sc);
    ctx.globalAlpha = clamp01(titleProg * 2) * alpha;
    ctx.font = `800 58px ${FONTS.display}`;
    ctx.textBaseline = "middle";
    const bloomGlow = smoothstep(0.72, 0.9, codeProg);
    if (bloomGlow > 0.01) {
      ctx.shadowColor = "rgba(103, 232, 249, 0.85)";
      ctx.shadowBlur = 28 * bloomGlow;
    }
    const tg = ctx.createLinearGradient(-220, -24, 220, 24);
    tg.addColorStop(0, "#ffffff");
    tg.addColorStop(0.5, "#a5f3fc");
    tg.addColorStop(1, "#e879f9");
    ctx.fillStyle = tg;
    drawSpacedText(ctx, "Hello, Cinema", 0, 0, 2, "center");
    ctx.restore();
  }

  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 1;
  ctx.strokeRect(vpX + 1, vpY + 1, vpW - 2, vpH - 2);
  ctx.restore();

  const tlX = rightX + 36;
  const tlY = vpY + vpH + 26;
  const tlW = rightW - 72;
  const tlH = 136;
  roundedRectPath(ctx, tlX, tlY, tlW, tlH, 14);
  ctx.fillStyle = "rgba(4, 8, 20, 0.78)";
  ctx.fill();
  ctx.strokeStyle = "rgba(148, 184, 255, 0.16)";
  ctx.stroke();

  const trackColors = [PALETTE.cyan, PALETTE.violet, PALETTE.emerald];
  const trackNames = ["visuals", "effects", "audio (-14 LUFS)"];
  for (let t = 0; t < 3; t += 1) {
    const ty = tlY + 26 + t * 36;
    ctx.font = `600 12px ${FONTS.mono}`;
    ctx.fillStyle = PALETTE.silver;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(trackNames[t]!, tlX + 18, ty + 11);

    const active = codeProg > 0.25 + t * 0.22;
    const barX = tlX + 168;
    const barW = tlW - 190;
    roundedRectPath(ctx, barX, ty, barW, 22, 6);
    ctx.fillStyle = active ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.02)";
    ctx.fill();

    if (active) {
      const fillProg = clamp01((codeProg - (0.25 + t * 0.22)) * 2.5);
      roundedRectPath(ctx, barX, ty, barW * fillProg, 22, 6);
      ctx.fillStyle = trackColors[t]!;
      ctx.globalAlpha = 0.28 * alpha;
      ctx.fill();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = trackColors[t]!;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      if (t === 2) {
        ctx.beginPath();
        const midY = ty + 11;
        for (let sx = 0; sx < barW * fillProg; sx += 5) {
          const amp = (4 + rms * 8) * Math.abs(Math.sin(sx * 0.08 + time * 8));
          ctx.moveTo(barX + sx, midY - amp * 0.5);
          ctx.lineTo(barX + sx, midY + amp * 0.5);
        }
        ctx.strokeStyle = PALETTE.emerald;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  const midX = (leftX + leftW + rightX) * 0.5;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let p = 0; p < 3; p += 1) {
    const yDot = cardY + 260 + p * 120;
    const phase = (localT * 1.4 + p * 0.33) % 1;
    const bx = lerp(leftX + leftW, rightX, phase);
    ctx.beginPath();
    ctx.arc(bx, yDot, 4.5, 0, TAU);
    ctx.fillStyle = PALETTE.cyan;
    ctx.shadowColor = PALETTE.cyan;
    ctx.shadowBlur = 12;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(midX, cardY + cardH * 0.5, 16, 0, TAU);
  ctx.fillStyle = "rgba(34, 211, 238, 0.2)";
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

export function drawProceduralWaveScene(
  ctx: CanvasCtx,
  width: number,
  height: number,
  time: number,
): void {
  const localT = time - 26.0;
  const enter = smoothstep(0, 0.55, localT);
  const exit = 1 - smoothstep(3.45, 4.0, localT);
  const alpha = enter * exit;
  if (alpha <= 0.01) return;

  const pulse = beatPulse(time, 5);
  const { rms } = getSpectrumAt(time);
  const cx = width * 0.5;
  const cy = height * 0.55;

  ctx.save();
  ctx.globalAlpha = alpha;

  ctx.font = `700 16px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.cyan;
  ctx.textBaseline = "middle";
  drawSpacedText(ctx, "KEYFRAMES • SPRINGS • NOISE FIELDS", cx, 108, 6, "center");

  ctx.font = `800 52px ${FONTS.display}`;
  ctx.fillStyle = PALETTE.white;
  drawSpacedText(ctx, "Physics & Math In Every Pixel", cx, 158, 1, "center");

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const ringCount = 5;
  for (let r = 0; r < ringCount; r += 1) {
    const rad = 140 + r * 62 + pulse * 14;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.sin(time * (0.35 + r * 0.1) + r) * 0.22);
    ctx.beginPath();
    const pts = 128;
    for (let i = 0; i <= pts; i += 1) {
      const a = (i / pts) * TAU;
      const mod = 1 + 0.045 * Math.sin(a * (3 + r) + time * 3.2);
      const px = Math.cos(a) * rad * mod;
      const py = Math.sin(a) * rad * mod * 0.44;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle =
      r % 2 === 0
        ? `rgba(34, 211, 238, ${0.26 + r * 0.05})`
        : `rgba(168, 85, 247, ${0.24 + r * 0.05})`;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();
  }

  const strandColors = [
    ["rgba(34, 211, 238, 0.0)", "rgba(34, 211, 238, 0.85)", "rgba(99, 102, 241, 0.0)"],
    ["rgba(168, 85, 247, 0.0)", "rgba(168, 85, 247, 0.78)", "rgba(236, 72, 153, 0.0)"],
    ["rgba(56, 189, 248, 0.0)", "rgba(255, 255, 255, 0.72)", "rgba(34, 211, 238, 0.0)"],
    ["rgba(236, 72, 153, 0.0)", "rgba(236, 72, 153, 0.65)", "rgba(168, 85, 247, 0.0)"],
  ];

  for (let s = 0; s < 10; s += 1) {
    const paletteSet = strandColors[s % strandColors.length]!;
    const lg = ctx.createLinearGradient(120, cy, width - 120, cy);
    lg.addColorStop(0, paletteSet[0]!);
    lg.addColorStop(0.5, paletteSet[1]!);
    lg.addColorStop(1, paletteSet[2]!);
    ctx.strokeStyle = lg;
    ctx.lineWidth = s % 3 === 0 ? 3 : 1.5;
    ctx.beginPath();
    const steps = 110;
    for (let i = 0; i <= steps; i += 1) {
      const p = i / steps;
      const x = lerp(110, width - 110, p);
      const env = Math.sin(p * Math.PI);
      const nVal = noise2d(2026 + s * 17, p * 3.4 + time * 0.55, s * 0.45);
      const harmonic =
        Math.sin(p * TAU * (1.8 + s * 0.16) - time * (2.6 + s * 0.25)) * (85 + rms * 55) +
        nVal * 95;
      const y = cy + harmonic * env + (s - 4.5) * 14 * env;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();

  const curveCardX = 128;
  const curveCardY = 740;
  const curveCardW = 540;
  const curveCardH = 190;
  drawGlassCard(ctx, {
    x: curveCardX,
    y: curveCardY,
    width: curveCardW,
    height: curveCardH,
    radius: 18,
    borderAccent: "rgba(34, 211, 238, 0.35)",
  });

  ctx.font = `700 14px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.cyan;
  ctx.textAlign = "left";
  ctx.fillText("SPRING(STIFFNESS: 240, DAMPING: 18)", curveCardX + 24, curveCardY + 34);

  ctx.strokeStyle = PALETTE.cyan;
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i <= 60; i += 1) {
    const p = i / 60;
    const spVal = springOut(p, 11.5, 5.4);
    const px = lerp(curveCardX + 28, curveCardX + curveCardW - 28, p);
    const py = lerp(curveCardY + 154, curveCardY + 70, spVal / 1.12);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  const scanP = (localT * 0.45) % 1;
  const dotX = lerp(curveCardX + 28, curveCardX + curveCardW - 28, scanP);
  const dotY = lerp(curveCardY + 154, curveCardY + 70, springOut(scanP, 11.5, 5.4) / 1.12);
  ctx.beginPath();
  ctx.arc(dotX, dotY, 6, 0, TAU);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  const badgeW = 540;
  const badgeX = width - 128 - badgeW;
  drawGlassCard(ctx, {
    x: badgeX,
    y: curveCardY,
    width: badgeW,
    height: curveCardH,
    radius: 18,
    borderAccent: "rgba(168, 85, 247, 0.35)",
  });
  ctx.font = `700 14px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.violet;
  ctx.fillText("SIMPLEX 2D NOISE FIELD", badgeX + 26, curveCardY + 34);
  ctx.font = `800 34px ${FONTS.display}`;
  ctx.fillStyle = PALETTE.white;
  ctx.fillText("SEED 2026 • ZERO JITTER", badgeX + 26, curveCardY + 94);
  ctx.font = `400 16px ${FONTS.sans}`;
  ctx.fillStyle = PALETTE.silver;
  ctx.fillText("Exact floating-point determinism across threads", badgeX + 26, curveCardY + 142);

  ctx.restore();
}

const TORUS_MESH: MeshGeometry = torusKnot({
  radius: 145,
  tube: 40,
  p: 2,
  q: 3,
  radialSegments: 20,
  tubularSegments: 96,
});

const ICO_MESH: MeshGeometry = icosahedron({
  radius: 48,
  subdivisions: 1,
});

interface ProjectedTri {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly zAvg: number;
  readonly fill: string;
  readonly edgeAlpha: number;
}

function renderProjectedMesh(
  ctx: CanvasCtx,
  mesh: MeshGeometry,
  centerX: number,
  centerY: number,
  rotX: number,
  rotY: number,
  rotZ: number,
  focalLength: number,
  cameraZ: number,
  hueMode: "primary" | "accent",
  wireframeBoost: number,
): void {
  const pos = mesh.positions;
  const vCount = pos.length / 3;
  const vx = new Float32Array(vCount);
  const vy = new Float32Array(vCount);
  const vz = new Float32Array(vCount);
  const sx = new Float32Array(vCount);
  const sy = new Float32Array(vCount);

  const cx = Math.cos(rotX);
  const sxRot = Math.sin(rotX);
  const cy = Math.cos(rotY);
  const syRot = Math.sin(rotY);
  const cz = Math.cos(rotZ);
  const sz = Math.sin(rotZ);

  for (let i = 0; i < vCount; i += 1) {
    const px = pos[i * 3]!;
    const py = pos[i * 3 + 1]!;
    const pz = pos[i * 3 + 2]!;

    const x1 = px * cy + pz * syRot;
    const z1 = -px * syRot + pz * cy;

    const y2 = py * cx - z1 * sxRot;
    const z2 = py * sxRot + z1 * cx;

    const x3 = x1 * cz - y2 * sz;
    const y3 = x1 * sz + y2 * cz;

    vx[i] = x3;
    vy[i] = y3;
    vz[i] = z2 + cameraZ;

    const scale = focalLength / Math.max(80, vz[i]!);
    sx[i] = centerX + x3 * scale;
    sy[i] = centerY + y3 * scale;
  }

  const tris: ProjectedTri[] = [];
  const idx = mesh.indices;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]!;
    const b = idx[t + 1]!;
    const c = idx[t + 2]!;

    const ax = vx[a]!;
    const ay = vy[a]!;
    const az = vz[a]!;
    const abx = vx[b]! - ax;
    const aby = vy[b]! - ay;
    const abz = vz[b]! - az;
    const acx = vx[c]! - ax;
    const acy = vy[c]! - ay;
    const acz = vz[c]! - az;

    let nx = aby * acz - abz * acy;
    let ny = abz * acx - abx * acz;
    let nz = abx * acy - aby * acx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) continue;
    nx /= len;
    ny /= len;
    nz /= len;

    const screenCross = (sx[b]! - sx[a]!) * (sy[c]! - sy[a]!) - (sy[b]! - sy[a]!) * (sx[c]! - sx[a]!);
    if (screenCross >= 0) continue;

    if (nz > 0.25) continue;
    const viewNz = -nz;

    const light1 = Math.max(0, nx * -0.58 + ny * -0.56 + viewNz * 0.59);
    const light2 = Math.max(0, nx * 0.72 + ny * 0.35 + viewNz * 0.45);
    const spec1 = Math.pow(light1, 18);
    const fresnel = Math.pow(1 - clamp01(viewNz), 2.4);

    let r: number;
    let g: number;
    let bl: number;
    if (hueMode === "primary") {
      r = Math.round(clamp(16 + light1 * 48 + light2 * 165 + spec1 * 210 + fresnel * 90, 0, 255));
      g = Math.round(clamp(28 + light1 * 185 + light2 * 52 + spec1 * 235 + fresnel * 130, 0, 255));
      bl = Math.round(clamp(68 + light1 * 215 + light2 * 155 + spec1 * 250 + fresnel * 170, 0, 255));
    } else {
      r = Math.round(clamp(44 + light1 * 180 + light2 * 95 + spec1 * 220, 0, 255));
      g = Math.round(clamp(22 + light1 * 72 + light2 * 150 + spec1 * 210, 0, 255));
      bl = Math.round(clamp(74 + light1 * 210 + light2 * 180 + spec1 * 245, 0, 255));
    }

    tris.push({
      x0: sx[a]!,
      y0: sy[a]!,
      x1: sx[b]!,
      y1: sy[b]!,
      x2: sx[c]!,
      y2: sy[c]!,
      zAvg: (az + vz[b]! + vz[c]!) / 3,
      fill: `rgb(${r},${g},${bl})`,
      edgeAlpha: clamp01(fresnel * 0.32 + wireframeBoost),
    });
  }

  tris.sort((p, q) => q.zAvg - p.zAvg);

  for (const tri of tris) {
    ctx.beginPath();
    ctx.moveTo(tri.x0, tri.y0);
    ctx.lineTo(tri.x1, tri.y1);
    ctx.lineTo(tri.x2, tri.y2);
    ctx.closePath();
    ctx.fillStyle = tri.fill;
    ctx.fill();
    if (tri.edgeAlpha > 0.04) {
      ctx.strokeStyle = `rgba(186, 230, 253, ${tri.edgeAlpha})`;
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
  }
}

export function draw3DShowcaseScene(
  ctx: CanvasCtx,
  width: number,
  height: number,
  time: number,
): void {
  const localT = time - 30.0;
  const enter = smoothstep(0, 0.55, localT);
  const exit = 1 - smoothstep(3.45, 4.0, localT);
  const alpha = enter * exit;
  if (alpha <= 0.01) return;

  const cx = width * 0.5;
  const cy = height * 0.56;
  const pulse = beatPulse(time, 5.5);

  ctx.save();
  ctx.globalAlpha = alpha;

  ctx.font = `700 16px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.violet;
  ctx.textBaseline = "middle";
  drawSpacedText(ctx, "CINECODE / MODEL-3D GEOMETRY ENGINE", cx, 108, 6, "center");

  ctx.font = `800 52px ${FONTS.display}`;
  ctx.fillStyle = PALETTE.white;
  drawSpacedText(ctx, "Real-Time 3D Meshes & Rim Lighting", cx, 158, 1, "center");

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const halo = ctx.createRadialGradient(cx, cy, 40, cx, cy, 380);
  halo.addColorStop(0, `rgba(34, 211, 238, ${0.24 + pulse * 0.1})`);
  halo.addColorStop(0.5, "rgba(168, 85, 247, 0.14)");
  halo.addColorStop(1, "rgba(5, 7, 14, 0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 380, 0, TAU);
  ctx.fill();
  ctx.restore();

  const orbAngle1 = time * 1.15;
  const orbX1 = cx + Math.cos(orbAngle1) * 440;
  const orbY1 = cy + Math.sin(orbAngle1) * 165;
  const orbZ1 = 780 + Math.sin(orbAngle1) * 200;

  const orbAngle2 = orbAngle1 + Math.PI;
  const orbX2 = cx + Math.cos(orbAngle2) * 440;
  const orbY2 = cy + Math.sin(orbAngle2) * 165;
  const orbZ2 = 780 + Math.sin(orbAngle2) * 200;

  if (orbZ1 > 780) {
    renderProjectedMesh(ctx, ICO_MESH, orbX1, orbY1, time * 1.4, time * 0.9, 0.3, 860, orbZ1, "accent", 0.18);
  }
  if (orbZ2 > 780) {
    renderProjectedMesh(ctx, ICO_MESH, orbX2, orbY2, -time * 1.1, time * 1.3, -0.4, 860, orbZ2, "accent", 0.18);
  }

  const heroSpinY = localT * 1.15 + 0.4;
  const heroSpinX = Math.sin(localT * 0.8) * 0.42 + 0.35;
  renderProjectedMesh(ctx, TORUS_MESH, cx, cy, heroSpinX, heroSpinY, localT * 0.25, 860, 720, "primary", 0.05 + pulse * 0.05);

  if (orbZ1 <= 780) {
    renderProjectedMesh(ctx, ICO_MESH, orbX1, orbY1, time * 1.4, time * 0.9, 0.3, 860, orbZ1, "accent", 0.18);
  }
  if (orbZ2 <= 780) {
    renderProjectedMesh(ctx, ICO_MESH, orbX2, orbY2, -time * 1.1, time * 1.3, -0.4, 860, orbZ2, "accent", 0.18);
  }

  drawGlassCard(ctx, {
    x: 108,
    y: 780,
    width: 410,
    height: 152,
    radius: 18,
    borderAccent: "rgba(34, 211, 238, 0.35)",
  });
  ctx.textAlign = "left";
  ctx.font = `700 13px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.cyan;
  ctx.fillText("MESH TOPOLOGY", 134, 816);
  ctx.font = `800 32px ${FONTS.display}`;
  ctx.fillStyle = PALETTE.white;
  ctx.fillText("TorusKnot (2, 3)", 134, 858);
  ctx.font = `400 15px ${FONTS.sans}`;
  ctx.fillStyle = PALETTE.silver;
  ctx.fillText("3,840 Z-sorted triangles • Dual rim lights", 134, 896);

  drawGlassCard(ctx, {
    x: width - 108 - 410,
    y: 780,
    width: 410,
    height: 152,
    radius: 18,
    borderAccent: "rgba(236, 72, 153, 0.35)",
  });
  ctx.font = `700 13px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.magenta;
  ctx.fillText("ORBITAL SATELLITES", width - 108 - 384, 816);
  ctx.font = `800 32px ${FONTS.display}`;
  ctx.fillStyle = PALETTE.white;
  ctx.fillText("2× Icosahedron", width - 108 - 384, 858);
  ctx.font = `400 15px ${FONTS.sans}`;
  ctx.fillStyle = PALETTE.silver;
  ctx.fillText("Dynamic perspective depth • Fresnel edges", width - 108 - 384, 896);

  ctx.restore();
}

export function drawDataVizScene(
  ctx: CanvasCtx,
  width: number,
  height: number,
  time: number,
): void {
  const localT = time - 34.0;
  const enter = smoothstep(0, 0.55, localT);
  const exit = 1 - smoothstep(3.45, 4.0, localT);
  const alpha = enter * exit;
  if (alpha <= 0.01) return;

  const cx = width * 0.5;
  const pulse = beatPulse(time, 5);

  ctx.save();
  ctx.globalAlpha = alpha;

  ctx.font = `700 16px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.emerald;
  ctx.textBaseline = "middle";
  drawSpacedText(ctx, "CINECODE / DATAVIZ TELEMETRY", cx, 108, 6, "center");

  ctx.font = `800 50px ${FONTS.display}`;
  ctx.fillStyle = PALETTE.white;
  drawSpacedText(ctx, "Data Storytelling At 60 FPS", cx, 156, 1, "center");

  const kpis: readonly {
    readonly label: string;
    readonly value: string;
    readonly unit: string;
    readonly sub: string;
    readonly color: string;
    readonly delay: number;
  }[] = [
    {
      label: "OUTPUT CADENCE",
      value: `${(60 * easeOutExpo(invLerp(0.1, 1.3, localT))).toFixed(2)}`,
      unit: "FPS",
      sub: "Hardware H.264 High • Rec.709",
      color: PALETTE.cyan,
      delay: 0.08,
    },
    {
      label: "AUDIO DYNAMIC TARGET",
      value: `-${lerp(24, 14.0, easeOutCubic(invLerp(0.2, 1.4, localT))).toFixed(1)}`,
      unit: "LUFS",
      sub: "-1.35 dBTP True-Peak Mastered",
      color: PALETTE.violet,
      delay: 0.22,
    },
    {
      label: "BUILD DETERMINISM",
      value: `${(100 * easeOutCubic(invLerp(0.3, 1.5, localT))).toFixed(1)}`,
      unit: "%",
      sub: "Zero clock/PRNG drift verified",
      color: PALETTE.emerald,
      delay: 0.36,
    },
  ];

  const kpiW = 532;
  const kpiGap = 32;
  const startX = (width - (kpiW * 3 + kpiGap * 2)) * 0.5;
  const kpiY = 212;
  for (let i = 0; i < kpis.length; i += 1) {
    const k = kpis[i]!;
    const p = invLerp(k.delay, k.delay + 0.55, localT);
    const sp = springOut(p, 10, 7);
    const x = startX + i * (kpiW + kpiGap);
    const y = kpiY + (1 - sp) * 28;
    drawGlassCard(ctx, {
      x,
      y,
      width: kpiW,
      height: 158,
      radius: 18,
      borderAccent: k.color,
      glowColor: k.color,
      glowAlpha: 0.1 + pulse * 0.04,
    });
    ctx.textAlign = "left";
    ctx.font = `700 13px ${FONTS.mono}`;
    ctx.fillStyle = k.color;
    ctx.fillText(k.label, x + 28, y + 36);

    ctx.font = `800 54px ${FONTS.display}`;
    ctx.fillStyle = PALETTE.white;
    ctx.fillText(k.value, x + 28, y + 88);
    const valW = ctx.measureText(k.value).width;
    ctx.font = `700 20px ${FONTS.mono}`;
    ctx.fillStyle = k.color;
    ctx.fillText(k.unit, x + 38 + valW, y + 96);

    ctx.font = `400 15px ${FONTS.sans}`;
    ctx.fillStyle = "#94a3b8";
    ctx.fillText(k.sub, x + 28, y + 132);
  }

  const panelY = 406;
  const panelH = 532;
  const panelW = 814;
  const leftPanelX = startX;
  const rightPanelX = startX + panelW + 32;

  drawGlassCard(ctx, {
    x: leftPanelX,
    y: panelY,
    width: panelW,
    height: panelH,
    radius: 22,
    borderAccent: "rgba(34, 211, 238, 0.32)",
  });

  drawGlassCard(ctx, {
    x: rightPanelX,
    y: panelY,
    width: panelW,
    height: panelH,
    radius: 22,
    borderAccent: "rgba(168, 85, 247, 0.32)",
  });

  ctx.textAlign = "left";
  ctx.font = `700 16px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.cyan;
  ctx.fillText("PER-STAGE FRAME PIPELINE BENCHMARK", leftPanelX + 34, panelY + 42);
  ctx.font = `400 14px ${FONTS.sans}`;
  ctx.fillStyle = "#94a3b8";
  ctx.fillText("Multi-worker render throughput across visual layers", leftPanelX + 34, panelY + 68);

  const stages = [
    { name: "LAYERS", val: 0.72, c: PALETTE.cyan },
    { name: "PARTICLES", val: 0.86, c: PALETTE.sky },
    { name: "MESH 3D", val: 0.79, c: PALETTE.indigo },
    { name: "BLOOM", val: 0.94, c: PALETTE.violet },
    { name: "DITHER", val: 0.88, c: PALETTE.magenta },
    { name: "H.264", val: 0.96, c: PALETTE.emerald },
  ];
  const chartBottom = panelY + panelH - 72;
  const chartTop = panelY + 122;
  const chartH = chartBottom - chartTop;

  for (let g = 0; g <= 4; g += 1) {
    const gy = lerp(chartBottom, chartTop, g / 4);
    ctx.strokeStyle = "rgba(148, 184, 255, 0.1)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(leftPanelX + 34, gy);
    ctx.lineTo(leftPanelX + panelW - 34, gy);
    ctx.stroke();
  }

  const barAreaW = panelW - 96;
  const slotW = barAreaW / stages.length;
  const barW = slotW * 0.56;
  for (let i = 0; i < stages.length; i += 1) {
    const st = stages[i]!;
    const p = easeOutExpo(invLerp(0.15 + i * 0.08, 1.3 + i * 0.08, localT));
    const dyn = st.val * p * (0.94 + 0.06 * Math.sin(time * 4 + i));
    const h = chartH * dyn;
    const bx = leftPanelX + 48 + i * slotW + (slotW - barW) * 0.5;
    const by = chartBottom - h;

    const grad = ctx.createLinearGradient(bx, by, bx, chartBottom);
    grad.addColorStop(0, st.c);
    grad.addColorStop(1, "rgba(15, 23, 42, 0.25)");
    roundedRectPath(ctx, bx, by, barW, Math.max(8, h), 8);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.font = `700 12px ${FONTS.mono}`;
    ctx.fillStyle = PALETTE.white;
    ctx.textAlign = "center";
    ctx.fillText(`${Math.round(dyn * 100)}%`, bx + barW * 0.5, by - 14);
    ctx.fillStyle = PALETTE.silver;
    ctx.fillText(st.name, bx + barW * 0.5, chartBottom + 26);
  }

  ctx.textAlign = "left";
  ctx.font = `700 16px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.violet;
  ctx.fillText("FRAME CONSISTENCY & BITRATE ENVELOPE", rightPanelX + 34, panelY + 42);
  ctx.font = `400 14px ${FONTS.sans}`;
  ctx.fillStyle = "#94a3b8";
  ctx.fillText("Live adaptive VBV headroom across complex transitions", rightPanelX + 34, panelY + 68);

  const areaLeft = rightPanelX + 42;
  const areaRight = rightPanelX + panelW - 42;
  const areaProg = easeOutCubic(invLerp(0.25, 1.8, localT));
  const areaPoints = 48;

  for (let g = 0; g <= 4; g += 1) {
    const gy = lerp(chartBottom, chartTop, g / 4);
    ctx.strokeStyle = "rgba(148, 184, 255, 0.1)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(areaLeft, gy);
    ctx.lineTo(areaRight, gy);
    ctx.stroke();
  }

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(areaLeft, chartBottom);
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i <= areaPoints; i += 1) {
    const u = i / areaPoints;
    if (u > areaProg) break;
    const x = lerp(areaLeft, areaRight, u);
    const val =
      0.56 +
      0.18 * Math.sin(u * 8.5 + time * 1.8) +
      0.11 * Math.cos(u * 17 - time * 2.4) +
      pulse * 0.05;
    const y = lerp(chartBottom, chartTop, clamp01(val));
    pts.push({ x, y });
    ctx.lineTo(x, y);
  }
  if (pts.length > 1) {
    ctx.lineTo(pts[pts.length - 1]!.x, chartBottom);
    ctx.closePath();
    const fillG = ctx.createLinearGradient(0, chartTop, 0, chartBottom);
    fillG.addColorStop(0, "rgba(168, 85, 247, 0.48)");
    fillG.addColorStop(0.6, "rgba(34, 211, 238, 0.16)");
    fillG.addColorStop(1, "rgba(5, 7, 14, 0)");
    ctx.fillStyle = fillG;
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      if (i === 0) ctx.moveTo(pts[i]!.x, pts[i]!.y);
      else ctx.lineTo(pts[i]!.x, pts[i]!.y);
    }
    const lineG = ctx.createLinearGradient(areaLeft, 0, areaRight, 0);
    lineG.addColorStop(0, PALETTE.cyan);
    lineG.addColorStop(0.5, PALETTE.violet);
    lineG.addColorStop(1, PALETTE.magenta);
    ctx.strokeStyle = lineG;
    ctx.lineWidth = 3.5;
    ctx.shadowColor = PALETTE.violet;
    ctx.shadowBlur = 14;
    ctx.stroke();
    ctx.shadowBlur = 0;

    const head = pts[pts.length - 1]!;
    ctx.beginPath();
    ctx.arc(head.x, head.y, 6.5, 0, TAU);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
  }
  ctx.restore();

  ctx.font = `600 12px ${FONTS.mono}`;
  ctx.fillStyle = PALETTE.silver;
  ctx.textAlign = "left";
  ctx.fillText("T-00s", areaLeft, chartBottom + 26);
  ctx.textAlign = "center";
  ctx.fillText("KEYFRAME PEAK", (areaLeft + areaRight) * 0.5, chartBottom + 26);
  ctx.textAlign = "right";
  ctx.fillText("T+30s", areaRight, chartBottom + 26);

  ctx.restore();
}
