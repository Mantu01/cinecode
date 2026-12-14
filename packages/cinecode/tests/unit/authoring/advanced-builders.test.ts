import assert from "node:assert/strict";
import { test } from "node:test";
import {
  audioVisualizer,
  canvas,
  chromakey,
  compose,
  dataViz,
  gradient,
  gradientMesh,
  meshWarp,
  model3d,
  multiCamera,
  noise,
  particle,
  sound,
  sticker,
  svg,
  text3d,
  track,
  tts,
} from "../../../dist/esm/authoring/index.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";
import { clipCoverageIssues } from "../../../dist/esm/renderer/clip-dispatch.js";

test("all Level-1 advanced clip builders and gradient() compile cleanly with zero coverage gaps", () => {
  const gradNode = gradient(["#0ea5e9", "#6366f1"], { kind: "linear", angle: 45 });
  assert.equal(gradNode.node.type, "shape", "gradient() must never emit a flat solid clip");

  const doc = compose({ name: "all-builders", size: [320, 180], fps: 30, duration: 2 }, [
    gradNode.for(2),
    gradientMesh({
      gridCols: 2,
      gridRows: 2,
      anchors: [
        { x: 0, y: 0, color: "#111111" },
        { x: 1, y: 0, color: "#222222" },
        { x: 0, y: 1, color: "#333333" },
        { x: 1, y: 1, color: "#444444" },
      ],
    }).for(2),
    model3d("./media/ship.glb", { width: 160, height: 90 }).for(2),
    multiCamera("./media/stage.glb", {
      cameras: { main: { id: "main", name: "Main", position: [0, 0, 5], target: [0, 0, 0], fov: 45 } },
      width: 160,
      height: 90,
    }).for(2),
    text3d("CINECODE", { fontSize: 48, extrusionDepth: 8 }).for(2),
    svg({ content: "<svg viewBox='0 0 10 10'><circle cx='5' cy='5' r='4'/></svg>", width: 64, height: 64 }).for(2),
    particle({ emitRate: 10, lifetime: 1, sizeStart: 4, colorStart: "#ffffff" }, { width: 160, height: 90 }).for(2),
    noise({ kind: "simplex", dimensions: 2, scale: 0.02 }, { width: 160, height: 90 }).for(2),
    audioVisualizer("sfx", { vizType: "bars", width: 160, height: 60 }).for(2),
    dataViz([10, 25, 40], { chartType: "bar" }).for(2),
    meshWarp("./media/poster.png", { cols: 3, rows: 3, width: 160, height: 90 }).for(2),
    sticker("🎬", { size: 48 }).for(2),
    chromakey("./media/green.mp4", { keyColor: "#00ff00", width: 160, height: 90 }).for(2),
    canvas(({ ctx }) => { ctx.fillRect(0, 0, 10, 10); }, { width: 100, height: 100 }).for(2),
    track("sfx", [sound("whoosh", { volume: 0.8 }).for(1), tts("Hello world", { speed: 1 }).at(1).for(1)], { kind: "audio" }),
  ]);

  const comp = compileAir(doc);
  assert.ok(comp.rootTimeline.tracks.length >= 15);
  assert.deepEqual(clipCoverageIssues(), []);
});
