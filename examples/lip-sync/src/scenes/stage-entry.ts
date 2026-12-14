import type { CanvasDrawContext } from "cinecode";
import { evaluateLipSyncAt, getLipSyncAnalysis } from "../audio/lipsync-engine.ts";
import { drawRealisticCharacter } from "../character/body-torso.ts";
import { computeCharacterPose } from "../character/pose.ts";
import { HEIGHT, PALETTE, WIDTH, rgba } from "../theme.ts";
import { drawBottomCaptions, drawTopHud } from "./captions.ts";
import { drawSqlBoard } from "./sql-board.ts";

export async function drawStudioStage(c: CanvasDrawContext): Promise<void> {
  const { ctx, time, seed } = c;
  const analysis = await getLipSyncAnalysis();
  const lipSync = evaluateLipSyncAt(analysis, time);
  const pose = computeCharacterPose(time, lipSync, seed);

  const bgGrad = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  bgGrad.addColorStop(0, PALETTE.bgWarm);
  bgGrad.addColorStop(0.55, PALETTE.bgPaper);
  bgGrad.addColorStop(1, PALETTE.bgDeep);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const haloGrad = ctx.createRadialGradient(WIDTH * 0.5, 1100, 60, WIDTH * 0.5, 1100, 560);
  haloGrad.addColorStop(0, rgba("#fffaf2", 0.72));
  haloGrad.addColorStop(0.55, rgba("#f6ecda", 0.28));
  haloGrad.addColorStop(1, rgba(PALETTE.bgPaper, 0));
  ctx.fillStyle = haloGrad;
  ctx.fillRect(0, 620, WIDTH, 960);

  drawSqlBoard(ctx, time);
  drawRealisticCharacter(ctx, WIDTH * 0.5, 1132, pose);
  drawBottomCaptions(ctx, time);
  drawTopHud(ctx, time, lipSync);
}
