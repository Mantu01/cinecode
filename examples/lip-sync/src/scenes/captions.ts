import { activeCueAt } from "../audio/script-cues.ts";
import type { EvaluatedLipSync } from "../audio/lipsync-engine.ts";
import { type CanvasCtx, roundedRectPath } from "../character/math.ts";
import { DURATION, FONTS, HEIGHT, PALETTE, WIDTH, rgba } from "../theme.ts";

function wrapLines(ctx: CanvasCtx, text: string, maxWidth: number): readonly string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]!;
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth || !line) {
      line = next;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function drawTopHud(ctx: CanvasCtx, time: number, lipSync: EvaluatedLipSync): void {
  const progress = Math.max(0, Math.min(1, time / DURATION));

  ctx.fillStyle = PALETTE.bgDeep;
  ctx.fillRect(0, 0, WIDTH, 8);
  ctx.fillStyle = PALETTE.accent;
  ctx.fillRect(0, 0, WIDTH * progress, 8);

  ctx.fillStyle = PALETTE.inkSoft;
  ctx.font = `700 20px ${FONTS.display}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText("SQL · THREE-VALUED LOGIC", 72, 68);

  const pillW = 248;
  const pillX = WIDTH - 72 - pillW;
  const pillY = 46;
  ctx.fillStyle = PALETTE.cardBg;
  roundedRectPath(ctx, pillX, pillY, pillW, 44, 22);
  ctx.fill();
  ctx.strokeStyle = PALETTE.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  const barCount = 5;
  for (let i = 0; i < barCount; i += 1) {
    const phase = Math.abs(Math.sin(time * 9 + i * 1.1));
    const barH = 6 + (lipSync.isSilent ? 2 : lipSync.smoothedRms * 20 * (0.45 + 0.55 * phase));
    ctx.fillStyle = lipSync.isSilent ? PALETTE.faint : PALETTE.emerald;
    ctx.beginPath();
    ctx.roundRect(pillX + 20 + i * 10, pillY + 22 - barH * 0.5, 5, barH, 2.5);
    ctx.fill();
  }

  ctx.fillStyle = PALETTE.ink;
  ctx.font = `700 18px ${FONTS.mono}`;
  ctx.textAlign = "right";
  ctx.fillText(`VISEME:${lipSync.viseme.toUpperCase()}`, pillX + pillW - 18, pillY + 22);
}

export function drawBottomCaptions(ctx: CanvasCtx, time: number): void {
  const scrimGrad = ctx.createLinearGradient(0, 1460, 0, HEIGHT);
  scrimGrad.addColorStop(0, rgba(PALETTE.bgPaper, 0));
  scrimGrad.addColorStop(0.32, rgba(PALETTE.bgPaper, 0.86));
  scrimGrad.addColorStop(0.55, PALETTE.bgPaper);
  scrimGrad.addColorStop(1, PALETTE.bgPaper);
  ctx.fillStyle = scrimGrad;
  ctx.fillRect(0, 1460, WIDTH, HEIGHT - 1460);

  const cue = activeCueAt(time);
  if (!cue) return;

  ctx.font = `700 46px ${FONTS.display}`;
  const lines = wrapLines(ctx, cue.caption, 860);
  const lineHeight = 58;
  const totalH = lines.length * lineHeight;
  const startY = 1715 - totalH * 0.5 + lineHeight * 0.5;

  const boxW = Math.min(920, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 76);
  const boxH = totalH + 40;
  ctx.fillStyle = rgba(PALETTE.cardBg, 0.94);
  roundedRectPath(ctx, (WIDTH - boxW) * 0.5, startY - lineHeight * 0.5 - 20, boxW, boxH, 24);
  ctx.fill();
  ctx.strokeStyle = PALETTE.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = PALETTE.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((line, idx) => {
    ctx.fillText(line, WIDTH * 0.5, startY + idx * lineHeight);
  });
}
