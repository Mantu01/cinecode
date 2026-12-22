import { timeline, track } from "cinecode/core";
import { canvasClip } from "cinecode/core";

export default timeline(
  [
    track("city-walk-visuals", [
      canvasClip({
        id: "city-walk-frame",
        name: "Golden Hour City Walk 360",
        module: "./src/scenes/city-canvas.ts",
        exportName: "drawCityWalk",
        width: 1080,
        height: 1920,
        start: 0,
        duration: 10,
        seed: 20261218,
      }),
    ]),
  ],
  { name: "Golden Hour City Walk 360", duration: 10 },
);
