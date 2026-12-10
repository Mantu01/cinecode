import type { CanvasDrawContext } from "cinecode";
import { drawSpaceDogsFrame } from "./director.ts";

export function drawSpaceDogs(c: CanvasDrawContext): void {
  drawSpaceDogsFrame(c.ctx, c.width, c.height, c.time);
}
