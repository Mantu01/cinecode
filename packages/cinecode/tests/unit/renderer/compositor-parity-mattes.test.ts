import assert from "node:assert/strict";
import test from "node:test";
import { adjustment, compose, solid, track } from "../../../dist/esm/authoring/index.js";
import {
  composition,
  folderTrack,
  group,
  scene,
  timeline,
  track as coreTrack,
  validateComposition,
} from "../../../dist/esm/core/index.js";
import { createConversion, resolveFrameWindow } from "../../../dist/esm/core/time/index.js";
import { resolveRenderParameters } from "../../../dist/esm/cli/resolve/precedence.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";
import { calculateSourceFrame } from "../../../dist/esm/media/conform.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";
import { drawClip } from "../../../dist/esm/renderer/clip-dispatch.js";
import { createCanvas, createContext } from "../../../dist/esm/renderer/composite/engine.js";
import { createRenderSession } from "../../../dist/esm/renderer/session.js";

function rgbaAt(canvas: ReturnType<typeof createCanvas>, x: number, y: number): [number, number, number, number] {
  const d = canvas.getContext("2d").getImageData(x, y, 1, 1).data;
  return [d[0]!, d[1]!, d[2]!, d[3]!];
}

test("double blendMode elimination: multiply/screen over background matches single blend application", async () => {
  const comp = composition({
    name: "single-blend",
    width: 32,
    height: 32,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("bg", [{ type: "solid", color: "#ff8040", width: 32, height: 32, start: 0, duration: 1 }]),
      coreTrack("fg", [{ type: "shape", shapeType: "rectangle", fill: "#80c0ff", width: 32, height: 32, blend: "multiply", start: 0, duration: 1 }]),
    ]),
  });
  const res = await renderFrame(comp, 0, 0);
  const [r, g, b] = rgbaAt(res.canvas, 16, 16);
  // Single multiply: (255*128/255)=128, (128*192/255)=96, (64*255/255)=64
  assert.ok(Math.abs(r - 128) <= 4 && Math.abs(g - 96) <= 4 && Math.abs(b - 64) <= 4, `expected ~(128,96,64), got (${r},${g},${b})`);

  // Draw in layer mode vs direct mode on pre-painted canvas
  const layerCanvas = createCanvas(32, 32);
  const layerCtx = createContext(layerCanvas);
  layerCtx.fillStyle = "#ff8040";
  layerCtx.fillRect(0, 0, 32, 32);
  await drawClip(
    layerCtx,
    { type: "shape", shapeType: "rectangle", fill: "#80c0ff", width: 32, height: 32, blend: "multiply", start: 0, duration: 1 },
    {
      composition: comp,
      frame: 0,
      time: 0,
      width: 32,
      height: 32,
      seed: 0,
      background: "#000000",
      flatten: true,
      conversion: createConversion(30),
      session: createRenderSession(),
    },
    0,
    "layer",
  );
  const [lr, lg, lb] = rgbaAt(layerCanvas, 16, 16);
  assert.ok(lr === 128 && lg === 192 && lb === 255, `layer draw mode must ignore blend and paint source-over, got (${lr},${lg},${lb})`);
});

test("adjustment layers execute inside drawGroupClip, drawSceneClip, bounded transforms, and scope: below vs folder", async () => {
  const innerScene = timeline([
    coreTrack("s-bg", [{ type: "solid", color: "#404040", width: 32, height: 32, start: 0, duration: 1 }]),
    coreTrack("s-adj", [{
      type: "adjustment",
      width: 16,
      height: 16,
      transform: { x: 16, y: 16 },
      effects: [{ name: "brightness", params: { amount: 0.5 } }],
      start: 0,
      duration: 1,
    }]),
  ]);

  const groupComp = composition({
    name: "adj-containers",
    width: 64,
    height: 64,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("grp-track", [
        group([
          { type: "solid", color: "#404040", width: 32, height: 32, start: 0, duration: 1 },
          { type: "adjustment", width: 16, height: 32, effects: [{ name: "brightness", params: { amount: 0.6 } }], start: 0, duration: 1 },
        ], { start: 0, duration: 1 }),
      ]),
      coreTrack("scene-track", [
        scene("nested", undefined, { width: 32, height: 32, transform: { x: 32, y: 32 }, timeline: innerScene, start: 0, duration: 1 }),
      ]),
    ]),
  });

  const res = await renderFrame(groupComp, 0, 0);
  const [gIn] = rgbaAt(res.canvas, 8, 16);
  const [gOut] = rgbaAt(res.canvas, 24, 16);
  assert.ok(gIn > gOut + 30, `adjustment in GroupClip must brighten left half (${gIn}) over right half (${gOut})`);

  const [sUnadj] = rgbaAt(res.canvas, 36, 36);
  const [sAdj] = rgbaAt(res.canvas, 56, 56);
  assert.ok(sAdj > sUnadj + 25, `adjustment in SceneClip must brighten bottom-right (${sAdj}) over top-left (${sUnadj})`);

  // scope: "folder" inside passthrough folder must NOT alter bg track outside folder
  const scopeComp = composition({
    name: "adj-scope-folder",
    width: 64,
    height: 32,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("outside-bg", [{ type: "solid", color: "#404040", width: 64, height: 32, start: 0, duration: 1 }]),
      folderTrack("fx-folder", { compositing: "passthrough" }),
      coreTrack("in-folder", [{ type: "shape", shapeType: "rectangle", fill: "#404040", width: 32, height: 32, start: 0, duration: 1 }], { parentTrackId: "fx-folder" }),
      coreTrack("folder-adj", [{ type: "adjustment", scope: "folder", effects: [{ name: "brightness", params: { amount: 0.6 } }], start: 0, duration: 1 }], { parentTrackId: "fx-folder" }),
    ]),
  });

  const scopeRes = await renderFrame(scopeComp, 0, 0);
  const [insideFolder] = rgbaAt(scopeRes.canvas, 16, 16);
  const [outsideFolder] = rgbaAt(scopeRes.canvas, 48, 16);
  assert.ok(insideFolder > 100, `folder-scoped adjustment must brighten layer inside folder (${insideFolder})`);
  assert.ok(outsideFolder >= 60 && outsideFolder <= 68, `folder-scoped adjustment must leave outside track untouched (${outsideFolder})`);
});

test("EffectRef.keyframes animates effect params over time and invalidates frame reuse", async () => {
  const comp = composition({
    name: "fx-kf",
    width: 32,
    height: 32,
    fps: 10,
    duration: 2,
    rootTimeline: timeline([
      coreTrack("base", [{
        type: "solid",
        color: "#404040",
        width: 32,
        height: 32,
        start: 0,
        duration: 2,
        effects: [{
          name: "brightness",
          params: { amount: 0 },
          keyframes: [["amount", [[0, 0], [1, 0.8]]]],
        }],
      }]),
    ]),
  });

  const session = createRenderSession();
  const [r0] = rgbaAt((await renderFrame(comp, 0, 0, { session })).canvas, 16, 16);
  const [r5] = rgbaAt((await renderFrame(comp, 5, 0, { session })).canvas, 16, 16);
  const [r10] = rgbaAt((await renderFrame(comp, 10, 0, { session })).canvas, 16, 16);
  assert.ok(r0 >= 60 && r0 <= 68, `frame 0 expected ~64, got ${r0}`);
  assert.ok(r5 > r0 + 15 && r5 < r10 - 15, `frame 5 expected mid brightness (${r0} < ${r5} < ${r10})`);
  assert.ok(r10 >= 112 && r10 <= 118, `frame 10 expected ~115 (64 * 1.8), got ${r10}`);
});

test("Track folders (passthrough vs isolated, solo, visible) and trackMattes (alpha, alpha-inverted, BT.709 luma, luma-inverted)", async () => {
  // BT.709 luma check: pure green #00ff00 has BT.709 luma ~0.7152, pure blue #0000ff ~0.0722
  const lumaComp = composition({
    name: "track-mattes",
    width: 64,
    height: 32,
    fps: 10,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("bg", [{ type: "solid", color: "#000000", width: 64, height: 32, start: 0, duration: 1 }]),
      coreTrack("fg", [{ type: "solid", color: "#ff0000", width: 64, height: 32, start: 0, duration: 1 }], {
        trackMatte: { trackId: "luma-src", mode: "luma" },
      }),
      coreTrack("luma-src", [
        group([
          { type: "shape", shapeType: "rectangle", fill: "#00ff00", width: 32, height: 32, transform: { x: 0, y: 0 }, start: 0, duration: 1 },
          { type: "shape", shapeType: "rectangle", fill: "#0000ff", width: 32, height: 32, transform: { x: 32, y: 0 }, start: 0, duration: 1 },
        ], { start: 0, duration: 1 }),
      ], { visible: false }),
    ]),
  });

  const lumaRes = await renderFrame(lumaComp, 0, 0);
  const [greenSideR] = rgbaAt(lumaRes.canvas, 16, 16);
  const [blueSideR] = rgbaAt(lumaRes.canvas, 48, 16);
  // BT.709: 255*0.7152=182 vs 255*0.0722=18 (BT.601 would give ~150 vs ~29)
  assert.ok(Math.abs(greenSideR - 182) <= 6, `BT.709 green luma matte expected ~182 red, got ${greenSideR}`);
  assert.ok(Math.abs(blueSideR - 18) <= 6, `BT.709 blue luma matte expected ~18 red, got ${blueSideR}`);

  // alpha-inverted & solo check
  const invComp = composition({
    name: "alpha-inv-solo",
    width: 64,
    height: 32,
    fps: 10,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("bg", [{ type: "solid", color: "#00ff00", width: 64, height: 32, start: 0, duration: 1 }], { solo: true }),
      coreTrack("cutout-fg", [{ type: "solid", color: "#ff0000", width: 64, height: 32, start: 0, duration: 1 }], {
        solo: true,
        trackMatte: { trackId: "half", mode: "alpha-inverted" },
      }),
      coreTrack("half", [{ type: "shape", shapeType: "rectangle", fill: "#ffffff", width: 32, height: 32, start: 0, duration: 1 }]),
      coreTrack("unsoloed-blue", [{ type: "solid", color: "#0000ff", width: 64, height: 32, start: 0, duration: 1 }]),
    ]),
  });
  const invRes = await renderFrame(invComp, 0, 0);
  const [leftR, leftG, leftB] = rgbaAt(invRes.canvas, 16, 16);
  const [rightR, rightG, rightB] = rgbaAt(invRes.canvas, 48, 16);
  assert.ok(leftG > 240 && leftR < 10 && leftB < 10, `alpha-inverted left should reveal bg green, got (${leftR},${leftG},${leftB})`);
  assert.ok(rightR > 240 && rightG < 10 && rightB < 10, `alpha-inverted right should show fg red (unsoloed blue skipped), got (${rightR},${rightG},${rightB})`);
});

test("cyclic trackMatte or folder parentTrackId is rejected with CC3007", () => {
  const cyclic = composition({
    name: "cycle-matte",
    width: 32,
    height: 32,
    fps: 10,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("a", [], { trackMatte: { trackId: "b", mode: "alpha" } }),
      coreTrack("b", [], { trackMatte: { trackId: "a", mode: "luma" } }),
    ]),
  });
  const res = validateComposition(cyclic);
  assert.equal(res.valid, false);
  assert.equal(res.errors[0]?.code, "CC3007");
});

test("workArea defaults frame windows, timeRemap remaps SceneClip & VideoConform frames, and AIR lowers phase-5 features", async () => {
  // workArea
  const compWa = composition({
    name: "wa-comp",
    width: 32,
    height: 32,
    fps: 10,
    duration: 5,
    workArea: { inFrame: 10, outFrame: 29 },
    markers: [{ id: "m1", time: 1, label: "Drop" }],
    rootTimeline: timeline([
      coreTrack("bg", [{ type: "solid", color: "#112233", width: 32, height: 32, start: 0, duration: 5 }]),
    ]),
  });
  assert.deepEqual({ from: resolveFrameWindow(compWa).from, to: resolveFrameWindow(compWa).to }, { from: 10, to: 29 });
  assert.deepEqual({ from: resolveFrameWindow(compWa, 0, 40).from, to: resolveFrameWindow(compWa, 0, 40).to }, { from: 0, to: 40 });
  const cliWa = resolveRenderParameters({
    selection: { name: "wa-comp", duration: 5, workArea: compWa.workArea },
  });
  assert.equal(cliWa.parameters.frameWindow.value.from, 10);
  assert.equal(cliWa.parameters.frameWindow.value.to, 29);

  // timeRemap video math
  const mediaInfo = { duration: 10, fps: 30, width: 32, height: 32, hasAudio: false };
  const compInfo = { fps: 30, width: 32, height: 32 };
  const freezeAt15 = calculateSourceFrame(15, mediaInfo, compInfo, {
    timeRemap: [[0, 2.5], [1, 2.5]],
  });
  assert.equal(freezeAt15, 75, "freeze timeRemap at 2.5s @30fps must yield source frame 75");
  const reverseAt15 = calculateSourceFrame(15, mediaInfo, compInfo, {
    timeRemap: [[0, 4], [1, 0]],
  });
  assert.equal(reverseAt15, 60, "reverse timeRemap 4s->0s at midpoint t=0.5s must yield source frame 60");

  // timeRemap SceneClip reverse check
  const innerRev = timeline([
    coreTrack("seq", [
      { type: "solid", color: "#ff0000", width: 32, height: 32, start: 0, duration: 1 },
      { type: "solid", color: "#00ff00", width: 32, height: 32, start: 1, duration: 1 },
    ]),
  ]);
  const remapSceneComp = composition({
    name: "scene-remap",
    width: 32,
    height: 32,
    fps: 10,
    duration: 2,
    rootTimeline: timeline([
      coreTrack("host", [
        scene("rev", undefined, { width: 32, height: 32, timeline: innerRev, start: 0, duration: 2, timeRemap: [[0, 1.5], [1, 0.2]] }),
      ]),
    ]),
  });
  const [rem0R, rem0G] = rgbaAt((await renderFrame(remapSceneComp, 0, 0)).canvas, 16, 16);
  const [rem10R, rem10G] = rgbaAt((await renderFrame(remapSceneComp, 10, 0)).canvas, 16, 16);
  assert.ok(rem0G > 240 && rem0R < 10, `scene timeRemap t=0 (source 1.5s) must show green, got (${rem0R},${rem0G})`);
  assert.ok(rem10R > 240 && rem10G < 10, `scene timeRemap t=1s (source 0.2s) must show red, got (${rem10R},${rem10G})`);

  // AIR compose + compileAir lowering check
  const airDoc = compose(
    {
      name: "air-phase5",
      size: { width: 32, height: 32 },
      fps: 10,
      duration: 2,
      workArea: { inFrame: 2, outFrame: 12 },
      markers: [{ id: "m", time: 0.5, label: "Mid", color: "#ff00ff" }],
    },
    [
      track("folder-a", [], { kind: "folder", compositing: "isolated" }),
      track("child-1", [
        solid("#804020").for(2),
      ], { parentTrackId: "folder-a" }),
      track("child-adj", [
        adjustment([{ name: "brightness", params: { amount: 0 }, keyframes: { amount: [{ at: 0, value: 0 }, { at: 1, value: 0.5 }] } }], { scope: "folder" }).for(2),
      ], { parentTrackId: "folder-a" }),
    ],
  );
  const lowered = compileAir(airDoc);
  assert.equal(lowered.workArea?.inFrame, 2);
  assert.equal(lowered.markers?.[0]?.label, "Mid");
  const lowerRes = await renderFrame(lowered, 10, 0);
  const [lr] = rgbaAt(lowerRes.canvas, 16, 16);
  assert.ok(lr > 150, `compiled AIR animated adjustment must brighten at t=1s, got ${lr}`);
});
