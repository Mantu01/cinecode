import { activeBoardAt, SPEECH_CUES } from "../audio/script-cues.ts";
import { type CanvasCtx, clamp01, roundedRectPath } from "../character/math.ts";
import { evaluateMotionProp } from "../motions/defs.ts";
import { FONTS, PALETTE, rgba } from "../theme.ts";

function boardStartTime(boardId: string): number {
  for (let i = 0; i < SPEECH_CUES.length; i += 1) {
    if (SPEECH_CUES[i]!.boardId === boardId) return SPEECH_CUES[i]!.start;
  }
  return 0;
}

function drawBadge(ctx: CanvasCtx, x: number, y: number, label: string, fg: string, bg: string): void {
  ctx.font = `700 18px ${FONTS.display}`;
  const tw = ctx.measureText(label).width;
  const w = tw + 28;
  ctx.fillStyle = bg;
  roundedRectPath(ctx, x, y, w, 34, 17);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(label, x + 14, y + 17);
}

function drawCodeEditor(ctx: CanvasCtx, x: number, y: number, w: number, h: number, title: string, lines: readonly { readonly text: string; readonly color: string }[]): void {
  ctx.fillStyle = PALETTE.codeBg;
  roundedRectPath(ctx, x, y, w, h, 20);
  ctx.fill();
  ctx.strokeStyle = PALETTE.codeBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = PALETTE.codeHeader;
  roundedRectPath(ctx, x, y, w, 46, 20);
  ctx.fill();
  ctx.fillRect(x, y + 26, w, 20);

  const dots = ["#ef4444", "#f59e0b", "#10b981"];
  dots.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x + 26 + i * 20, y + 23, 6, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = "#a8a29e";
  ctx.font = `600 17px ${FONTS.mono}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(title, x + w - 22, y + 23);

  ctx.textAlign = "left";
  ctx.font = `600 28px ${FONTS.mono}`;
  lines.forEach((ln, idx) => {
    ctx.fillStyle = ln.color;
    ctx.fillText(ln.text, x + 28, y + 92 + idx * 44);
  });
}

function drawComparisonCards(ctx: CanvasCtx, cx: number, cy: number): void {
  const items = [
    { val: "0", tag: "NUMBER", bg: "#fffbeb", border: "#f59e0b", fg: "#92400e" },
    { val: "''", tag: "EMPTY STRING", bg: "#f0fdf4", border: "#10b981", fg: "#065f46" },
    { val: "NULL", tag: "UNKNOWN", bg: "#fff1f2", border: PALETTE.crimson, fg: PALETTE.crimson },
  ];
  const cardW = 248;
  const gap = 22;
  const startX = cx - (cardW * 3 + gap * 2) * 0.5;
  items.forEach((it, i) => {
    const x = startX + i * (cardW + gap);
    const y = cy - 92;
    ctx.fillStyle = it.bg;
    roundedRectPath(ctx, x, y, cardW, 184, 22);
    ctx.fill();
    ctx.strokeStyle = it.border;
    ctx.lineWidth = i === 2 ? 3.5 : 2;
    ctx.stroke();

    ctx.fillStyle = it.fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 48px ${FONTS.mono}`;
    ctx.fillText(it.val, x + cardW * 0.5, y + 82);

    ctx.fillStyle = PALETTE.inkSoft;
    ctx.font = `700 17px ${FONTS.display}`;
    ctx.fillText(it.tag, x + cardW * 0.5, y + 144);
  });
}

function drawThreeValuedCards(ctx: CanvasCtx, cx: number, cy: number, time: number): void {
  const pulse = Math.sin(time * 4) * 4;
  const items = [
    { val: "TRUE", sub: "Matched", bg: PALETTE.emeraldSoft, border: PALETTE.emerald, fg: PALETTE.emerald, lift: 0 },
    { val: "FALSE", sub: "Excluded", bg: PALETTE.crimsonSoft, border: PALETTE.crimson, fg: PALETTE.crimson, lift: 0 },
    { val: "UNKNOWN", sub: "NULL Result", bg: PALETTE.amberSoft, border: PALETTE.amber, fg: PALETTE.amber, lift: -10 + pulse },
  ];
  const cardW = 252;
  const gap = 20;
  const startX = cx - (cardW * 3 + gap * 2) * 0.5;
  items.forEach((it, i) => {
    const x = startX + i * (cardW + gap);
    const y = cy - 92 + it.lift;
    ctx.fillStyle = it.bg;
    roundedRectPath(ctx, x, y, cardW, 184, 22);
    ctx.fill();
    ctx.strokeStyle = it.border;
    ctx.lineWidth = i === 2 ? 3.5 : 2;
    ctx.stroke();

    ctx.fillStyle = it.fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 38px ${FONTS.mono}`;
    ctx.fillText(it.val, x + cardW * 0.5, y + 78);

    ctx.fillStyle = PALETTE.inkSoft;
    ctx.font = `600 20px ${FONTS.body}`;
    ctx.fillText(it.sub, x + cardW * 0.5, y + 138);
  });
}

function drawDbRows(ctx: CanvasCtx, x: number, y: number, w: number, matched: boolean): void {
  const rows = [
    { id: "101", name: "Ananya", score: "NULL", isNull: true },
    { id: "102", name: "Rohan", score: "92", isNull: false },
    { id: "103", name: "Meera", score: "NULL", isNull: true },
  ];
  ctx.fillStyle = PALETTE.bgWarm;
  roundedRectPath(ctx, x, y, w, 198, 16);
  ctx.fill();
  ctx.strokeStyle = PALETTE.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = PALETTE.muted;
  ctx.font = `700 18px ${FONTS.mono}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText("ID     NAME       SCORE", x + 28, y + 30);

  rows.forEach((row, idx) => {
    const ry = y + 66 + idx * 42;
    const hit = matched ? !row.isNull : false;
    if (hit) {
      ctx.fillStyle = rgba(PALETTE.emerald, 0.16);
      roundedRectPath(ctx, x + 14, ry - 16, w - 28, 34, 8);
      ctx.fill();
    }
    ctx.fillStyle = hit ? PALETTE.emerald : row.isNull ? PALETTE.amber : PALETTE.ink;
    ctx.font = `600 24px ${FONTS.mono}`;
    ctx.fillText(`${row.id}    ${row.name.padEnd(10, " ")} ${row.score}`, x + 28, ry);
  });
}

export function drawSqlBoard(ctx: CanvasCtx, time: number): void {
  const boardId = activeBoardAt(time);
  const start = boardStartTime(boardId);
  const popProgress = clamp01((time - start) / 0.55);
  const scale = evaluateMotionProp("stage-card-pop", "scale", popProgress, 1);
  const opacity = evaluateMotionProp("stage-card-pop", "opacity", popProgress, 1);

  const bx = 72;
  const by = 138;
  const bw = 936;
  const bh = 492;
  const cx = bx + bw * 0.5;
  const cy = by + bh * 0.5;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.globalAlpha *= opacity;
  ctx.translate(-cx, -cy);

  ctx.fillStyle = rgba(PALETTE.ink, 0.08);
  roundedRectPath(ctx, bx + 4, by + 12, bw, bh, 30);
  ctx.fill();

  ctx.fillStyle = PALETTE.cardBg;
  roundedRectPath(ctx, bx, by, bw, bh, 30);
  ctx.fill();
  ctx.strokeStyle = PALETTE.cardBorder;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  if (boardId === "trap-editor" || boardId === "trap-warning") {
    drawBadge(ctx, bx + 36, by + 32, "COMMON SQL TRAP", PALETTE.crimson, PALETTE.crimsonSoft);
    drawCodeEditor(ctx, bx + 36, by + 92, bw - 72, 232, "query.sql", [
      { text: "SELECT * FROM users", color: "#e7e5e4" },
      { text: "WHERE deleted_at = NULL;", color: "#fbbf24" },
      { text: "-- Returns 0 rows!", color: "#f87171" },
    ]);
    ctx.fillStyle = boardId === "trap-warning" ? PALETTE.crimson : PALETTE.inkSoft;
    ctx.font = `700 32px ${FONTS.display}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(boardId === "trap-warning" ? "NULL = NULL IS NEVER TRUE" : "WHY THIS SILENTLY FAILS", cx, by + 402);
  } else if (boardId === "zero-vs-null") {
    drawBadge(ctx, bx + 36, by + 32, "NOT ZERO · NOT EMPTY", PALETTE.accent, PALETTE.accentSoft);
    drawComparisonCards(ctx, cx, by + 240);
    ctx.fillStyle = PALETTE.inkSoft;
    ctx.font = `600 28px ${FONTS.display}`;
    ctx.textAlign = "center";
    ctx.fillText("Three completely different meanings in SQL", cx, by + 416);
  } else if (boardId === "unknown-meaning") {
    drawBadge(ctx, bx + 36, by + 32, "DEFINITION", PALETTE.amber, PALETTE.amberSoft);
    ctx.fillStyle = PALETTE.amberSoft;
    roundedRectPath(ctx, cx - 190, by + 115, 380, 220, 26);
    ctx.fill();
    ctx.strokeStyle = PALETTE.amber;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = PALETTE.amber;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 84px ${FONTS.mono}`;
    ctx.fillText("? NULL", cx, by + 206);
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `700 28px ${FONTS.display}`;
    ctx.fillText("MISSING / UNKNOWN VALUE", cx, by + 286);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 24px ${FONTS.body}`;
    ctx.fillText("Two unknowns cannot be proven equal", cx, by + 410);
  } else if (boardId === "comparison-unknown" || boardId === "unknown-result") {
    drawBadge(ctx, bx + 36, by + 32, "EVALUATION", PALETTE.amber, PALETTE.amberSoft);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = PALETTE.codeBg;
    roundedRectPath(ctx, cx - 360, by + 116, 220, 128, 20);
    ctx.fill();
    roundedRectPath(ctx, cx - 70, by + 132, 140, 96, 20);
    ctx.fillStyle = PALETTE.bgDeep;
    ctx.fill();
    ctx.fillStyle = PALETTE.codeBg;
    roundedRectPath(ctx, cx + 140, by + 116, 220, 128, 20);
    ctx.fill();

    ctx.fillStyle = "#fbbf24";
    ctx.font = `700 44px ${FONTS.mono}`;
    ctx.fillText("NULL", cx - 250, by + 180);
    ctx.fillText("NULL", cx + 250, by + 180);
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `700 56px ${FONTS.mono}`;
    ctx.fillText("=", cx, by + 180);

    ctx.fillStyle = boardId === "unknown-result" ? PALETTE.crimsonSoft : PALETTE.amberSoft;
    roundedRectPath(ctx, cx - 230, by + 296, 460, 118, 22);
    ctx.fill();
    ctx.strokeStyle = boardId === "unknown-result" ? PALETTE.crimson : PALETTE.amber;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = boardId === "unknown-result" ? PALETTE.crimson : PALETTE.amber;
    ctx.font = `700 46px ${FONTS.mono}`;
    ctx.fillText("=> UNKNOWN", cx, by + 355);
  } else if (boardId === "where-zero-rows") {
    drawBadge(ctx, bx + 36, by + 32, "WHERE FILTER", PALETTE.crimson, PALETTE.crimsonSoft);
    drawCodeEditor(ctx, bx + 36, by + 88, bw - 72, 134, "where-clause.sql", [
      { text: "WHERE column_name = NULL", color: "#f87171" },
    ]);
    drawDbRows(ctx, bx + 36, by + 244, bw - 72, false);
  } else if (boardId === "three-valued-logic") {
    drawBadge(ctx, bx + 36, by + 32, "3-VALUED LOGIC", PALETTE.amber, PALETTE.amberSoft);
    drawThreeValuedCards(ctx, cx, by + 246, time);
    ctx.fillStyle = PALETTE.inkSoft;
    ctx.font = `600 26px ${FONTS.display}`;
    ctx.textAlign = "center";
    ctx.fillText("SQL evaluates conditions to 3 states", cx, by + 422);
  } else if (boardId === "is-null-fix") {
    drawBadge(ctx, bx + 36, by + 32, "THE RIGHT SYNTAX", PALETTE.emerald, PALETTE.emeraldSoft);
    drawCodeEditor(ctx, bx + 36, by + 94, bw - 72, 232, "fixed.sql", [
      { text: "-- Avoid:   SELECT NULL = NULL;  (UNKNOWN)", color: "#a8a29e" },
      { text: "SELECT NULL IS NULL;", color: "#34d399" },
      { text: "-- Result: TRUE", color: "#6ee7b7" },
    ]);
    ctx.fillStyle = PALETTE.emerald;
    ctx.font = `700 32px ${FONTS.display}`;
    ctx.textAlign = "center";
    ctx.fillText("IS NULL RETURNS TRUE", cx, by + 402);
  } else if (boardId === "is-not-null-fix" || boardId === "db-filter-success") {
    drawBadge(ctx, bx + 36, by + 32, "FILTER NON-NULL ROWS", PALETTE.emerald, PALETTE.emeraldSoft);
    drawCodeEditor(ctx, bx + 36, by + 88, bw - 72, 134, "filter.sql", [
      { text: "WHERE score IS NOT NULL;", color: "#34d399" },
    ]);
    drawDbRows(ctx, bx + 36, by + 244, bw - 72, true);
  } else {
    drawBadge(ctx, bx + 36, by + 32, "GOLDEN RULE", PALETTE.emerald, PALETTE.emeraldSoft);
    ctx.fillStyle = PALETTE.emeraldSoft;
    roundedRectPath(ctx, bx + 64, by + 116, bw - 128, 224, 26);
    ctx.fill();
    ctx.strokeStyle = PALETTE.emerald;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `700 54px ${FONTS.mono}`;
    ctx.fillText("NULL  ->  IS", cx, by + 196);
    ctx.fillStyle = PALETTE.crimson;
    ctx.font = `700 34px ${FONTS.display}`;
    ctx.fillText("NEVER USE  = NULL", cx, by + 280);
    ctx.fillStyle = PALETTE.inkSoft;
    ctx.font = `600 26px ${FONTS.body}`;
    ctx.fillText("Keep every SQL query deterministic and accurate", cx, by + 412);
  }

  ctx.restore();
}
