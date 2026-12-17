import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bone,
  cameraAngles,
  canvas,
  chromaKey,
  colorMesh,
  compose,
  drive,
  gradient,
  ink,
  model3d,
  multiCamera,
  noise,
  particle,
  rig,
  shape,
  sound,
  svg,
  text3d,
  track,
  tts,
  views,
  visualizer,
  warp,
} from "../../../dist/esm/authoring/index.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";
import { clipCoverageIssues } from "../../../dist/esm/renderer/clip-dispatch.js";

test("all Level-1 advanced clip builders and gradient() compile cleanly with zero coverage gaps", () => {
  const gradNode = gradient(["#0ea5e9", "#6366f1"], { kind: "linear", angle: 45 });
  assert.equal(gradNode.node.type, "shape", "gradient() must never emit a flat solid clip");

  const doc = compose({ name: "all-builders", size: [320, 180], fps: 30, duration: 2 }, [
    gradNode.for(2),
    colorMesh({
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
    visualizer("sfx", { vizType: "bars", width: 160, height: 60 }).for(2),
    warp("./media/poster.png", { cols: 3, rows: 3, width: 160, height: 90 }).for(2),
    chromaKey("./media/green.mp4", { keyColor: "#00ff00", width: 160, height: 90 }).for(2),
    canvas(({ ctx }) => { ctx.fillRect(0, 0, 10, 10); }, { width: 100, height: 100 }).for(2),
    views({
      front: shape("rectangle", { width: 40, height: 40, fill: "#38bdf8" }),
      side: shape("rectangle", { width: 20, height: 40, fill: "#22c55e" }),
      back: shape("rectangle", { width: 40, height: 40, fill: "#f59e0b" }),
    }, { angle: "left" }).for(2),
    rig([
      bone("torso", { length: 40, parts: [shape("rectangle", { width: 16, height: 40, fill: "#e2e8f0" })] }),
      bone("arm", { parent: "torso", length: 30, parts: [ink([{ x: 0, y: 0 }, { x: 24, y: 0 }], { width: 6, fill: "#0f172a" })] }),
    ], [], { keyframes: drive("rotation", (_t, p) => p * 15, { to: 1 }) }).for(2),
    track("sfx", [sound("whoosh", { volume: 0.8 }).for(1), tts("Hello world", { speed: 1 }).at(1).for(1)], { kind: "audio" }),
  ]);

  const rigs = cameraAngles({ distance: 5, fov: 45 });
  assert.ok(rigs.front && rigs.side && rigs.back);
  const comp = compileAir(doc);
  assert.ok(comp.rootTimeline.tracks.length >= 15);
  assert.deepEqual(clipCoverageIssues(), []);
});

test("3-angle views auto-mirror side<->left and 3D plane projection transforms corners", async () => {
  const { resolveAngleViewKey } = await import("../../../dist/esm/core/define/angles.js");
  assert.deepEqual(resolveAngleViewKey(["front", "side", "back"], "left"), { key: "side", autoMirror: true });
  assert.deepEqual(resolveAngleViewKey(["front", "left"], "right"), { key: "left", autoMirror: true });
  assert.deepEqual(resolveAngleViewKey(["front", "threeQuarterFront"], "3/4"), { key: "threeQuarterFront", autoMirror: false });

  const { expandComponentClip } = await import("../../../dist/esm/core/define/component-expand.js");
  const { renderFrame } = await import("../../../dist/esm/renderer/engine.js");
  const mirrored = expandComponentClip({
    type: "component",
    ref: "actor",
    angle: "left",
    views: {
      front: { type: "solid", color: "#ff0000", width: 20, height: 20, start: 0, duration: 1 },
      side: { type: "solid", color: "#00ff00", width: 10, height: 20, start: 0, duration: 1 },
    },
  }, 0, {});
  assert.ok(mirrored);
  assert.equal((mirrored.group.transform as { scaleX?: number } | undefined)?.scaleX, -1);

  const tilted = compileAir(compose({ name: "plane-3d", size: [64, 64], fps: 30, duration: 1 }, [
    shape("rectangle", { width: 32, height: 32, fill: "#38bdf8", rotateY: 35, perspective: 600 }).for(1),
  ]));
  const rendered = await renderFrame(tilted, 0, 1);
  const px = rendered.canvas.getContext("2d").getImageData(0, 0, 64, 64).data;
  assert.ok(px.some((v) => v > 0));
});
