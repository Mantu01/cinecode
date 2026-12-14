import { defineScene } from "cinecode";
import { canvasClip, timeline, track } from "cinecode/core";
import { DURATION, HEIGHT, WIDTH } from "../theme.ts";

export default defineScene("sql-lip-sync-stage", () =>
  timeline(
    [
      track("presenter-stage", [
        canvasClip({
          id: "host-presenter-stage",
          name: "sql-lip-sync-stage",
          module: "./src/scenes/stage-entry.ts",
          exportName: "drawStudioStage",
          width: WIDTH,
          height: HEIGHT,
          start: 0,
          duration: DURATION,
          seed: 2026,
        }),
      ]),
    ],
    { name: "sql-lip-sync-stage", duration: DURATION },
  ),
);
