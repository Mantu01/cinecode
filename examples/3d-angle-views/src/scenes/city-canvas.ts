import type { CanvasDrawContext } from "cinecode";
import { cameraAt } from "../engine/motion.ts";
import { drawSky, drawHorizonMist } from "../city/sky.ts";
import { drawFarGroundHaze, drawGround } from "../city/ground.ts";
import { drawStaticGroundShadows } from "../city/ground-shadows.ts";
import { drawBuildings } from "../city/buildings.ts";
import { getNatureRenderables } from "../city/props-nature.ts";
import { getStreetRenderables } from "../city/props-street.ts";
import { getCarRenderables } from "../city/cars.ts";
import { getBoyRenderable } from "../boy/boy-draw.ts";
import { drawPost } from "../post.ts";

export function drawCityWalk(c: CanvasDrawContext): void {
  const { ctx, time, frame } = c;
  const cam = cameraAt(time);
  const horizonY = drawSky(ctx, cam, time);
  drawGround(ctx, cam, time);
  drawFarGroundHaze(ctx, horizonY);
  drawStaticGroundShadows(ctx, cam, time);
  drawBuildings(ctx, cam);
  drawHorizonMist(ctx, horizonY, cam);
  const renderables = [
    ...getNatureRenderables(ctx, cam, time),
    ...getStreetRenderables(ctx, cam, time),
    ...getCarRenderables(ctx, cam, time),
    getBoyRenderable(ctx, cam, time),
  ];
  renderables.sort((a, b) => b.depth - a.depth);
  for (const item of renderables) item.draw();
  drawPost(ctx, cam, time, frame);
}
