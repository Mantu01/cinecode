import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Canvas } from "@napi-rs/canvas";
import { camera2d, cel, compose, shape, track } from "../../../dist/esm/authoring/index.js";
import {
  camera2d as coreCamera2d,
  celClip,
  composition,
  parseSvgPathToContours,
  resolveMorphKeyframes,
  shape as coreShape,
  subdividePathPair,
  timeline,
  track as coreTrack,
  validateComposition,
  type ShapeClip,
} from "../../../dist/esm/core/index.js";
import {
  ANIME_EFFECTS,
  clearTempCanvasPool,
  createEffectInput,
  getEffectAllocationCounts,
  resetEffectAllocationCounts,
  setEffectsEngine,
} from "../../../dist/esm/effects/index.js";
import { clearKernelBufferPools } from "../../../dist/esm/effects/kernels/pool.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";
import { clipCoverageIssues } from "../../../dist/esm/renderer/clip-dispatch.js";
import { collectActiveCelAssetRefs, resolveCelSequenceItem } from "../../../dist/esm/renderer/cel-sequence.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";
import { createCanvas } from "../../../dist/esm/renderer/composite/engine.js";
import { createRenderSession } from "../../../dist/esm/renderer/session.js";

function rgbaAt(canvas: ReturnType<typeof createCanvas>, x: number, y: number): [number, number, number, number] {
  const d = canvas.getContext("2d").getImageData(x, y, 1, 1).data;
  return [d[0]!, d[1]!, d[2]!, d[3]!];
}

test("clipCoverageIssues has zero gaps with cel and camera2d", () => {
  assert.deepEqual(clipCoverageIssues(), []);
});

test("cel clip switches hold/cues/manual index cleanly and decodes only active cels", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-p7-cel-"));
  try {
    const imgCanvas = new Canvas(24, 24);
    const ictx = imgCanvas.getContext("2d");
    ictx.fillStyle = "#ff2040";
    ictx.fillRect(0, 0, 24, 24);
    const activePng = join(dir, "active-cel.png");
    writeFileSync(activePng, await imgCanvas.encode("png"));
    const inactiveMissingPng = join(dir, "never-decoded-inactive.png");

    const swapClip = celClip({
      start: 0,
      duration: 1,
      width: 24,
      height: 24,
      frames: [
        { kind: "image", src: activePng, hold: 10 },
        { kind: "image", src: inactiveMissingPng, hold: 2 },
      ],
    });
    assert.deepEqual(collectActiveCelAssetRefs(swapClip, 0), [activePng]);
    assert.deepEqual(collectActiveCelAssetRefs(swapClip, 1), [activePng]);
    assert.deepEqual(collectActiveCelAssetRefs(swapClip, 10), [inactiveMissingPng]);

    const colorCels = celClip({
      start: 0,
      duration: 1,
      width: 40,
      height: 40,
      playMode: "loop",
      frames: [
        { kind: "path", d: "M 0 0 L 40 0 L 40 40 L 0 40 Z", fill: "#ff0000", hold: 2 },
        { kind: "path", d: "M 0 0 L 40 0 L 40 40 L 0 40 Z", fill: "#00ff00", hold: 1 },
      ],
    });
    const manualCels = celClip({
      start: 0,
      duration: 1,
      width: 20,
      height: 20,
      transform: { x: 50, y: 0 },
      playMode: "manual",
      keyframes: { index: [{ at: 0, value: 0 }, { at: "3f", value: 1, interpolation: "hold" }] },
      frames: [
        { kind: "path", d: "M 0 0 L 20 0 L 20 20 L 0 20 Z", fill: "#0000ff" },
        { kind: "path", d: "M 0 0 L 20 0 L 20 20 L 0 20 Z", fill: "#ffff00" },
      ],
    });
    const cueClip = celClip({
      start: 0,
      duration: 1,
      cues: [
        { atFrame: 0, item: { kind: "path", d: "M 0 0 L 10 0 L 10 10 Z", fill: "#111111" } },
        { atFrame: 5, item: { kind: "path", d: "M 0 0 L 10 0 L 10 10 Z", fill: "#222222" } },
      ],
    });
    assert.equal((resolveCelSequenceItem(cueClip, 4) as { fill?: string })?.fill, "#111111");
    assert.equal((resolveCelSequenceItem(cueClip, 5) as { fill?: string })?.fill, "#222222");

    const comp = composition({
      name: "cel-render",
      width: 100,
      height: 60,
      fps: 30,
      duration: 1,
      rootTimeline: timeline([
        coreTrack("bg", [{ type: "solid", color: "#000000", width: 100, height: 60, start: 0, duration: 1 }]),
        coreTrack("img-cel", [{ ...swapClip, transform: { x: 74, y: 30 } }]),
        coreTrack("loop-cel", [colorCels]),
        coreTrack("manual-cel", [manualCels]),
      ]),
    });

    const session = createRenderSession();
    // Sample frame 0/1/2/3 sequentially since RenderSession reuses target canvas
    const f0 = await renderFrame(comp, 0, 0, { session });
    assert.ok(rgbaAt(f0.canvas, 82, 38)[0] > 230, "active cel 0 image renders without touching missing cel 1");
    assert.ok(rgbaAt(f0.canvas, 15, 15)[0] > 230, "hold:2 frame 0 shows red cel");
    assert.ok(rgbaAt(f0.canvas, 60, 10)[2] > 230, "manual index 0 shows blue cel");

    const f1 = await renderFrame(comp, 1, 0, { session });
    assert.ok(rgbaAt(f1.canvas, 15, 15)[0] > 230, "hold:2 frame 1 holds red cel");

    const f2 = await renderFrame(comp, 2, 0, { session });
    assert.ok(rgbaAt(f2.canvas, 15, 15)[1] > 230, "frame 2 swaps to green cel");

    const f3 = await renderFrame(comp, 3, 0, { session });
    assert.ok(rgbaAt(f3.canvas, 15, 15)[0] > 230, "playMode loop wraps frame 3 back to red");
    const [yr, yg] = rgbaAt(f3.canvas, 60, 10);
    assert.ok(yr > 230 && yg > 230, "keyframed index 1 selects yellow cel");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("SVG parser + De Casteljau morphing interpolates mismatched contours without NaNs", async () => {
  const arcContours = parseSvgPathToContours("M 10 20 H 40 V 50 A 10 10 0 0150 60 Q 45 70 30 60 T 10 50 C 5 45 5 30 10 20 Z");
  assert.ok(arcContours[0] && arcContours[0].segments.length >= 6);
  for (const seg of arcContours[0].segments) {
    for (const pt of [seg.p0, seg.p1, seg.p2, seg.p3]) {
      assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y), "parsed control points finite");
    }
  }

  const tri = "M 50 10 L 90 80 L 10 80 Z";
  const star = "M 50 5 L 61 35 L 95 35 L 68 55 L 78 90 L 50 70 L 22 90 L 32 55 L 5 35 L 39 35 Z";
  const pair = subdividePathPair(tri, star);
  assert.equal(pair.from[0]!.segments.length, pair.to[0]!.segments.length);
  assert.equal(pair.from[0]!.segments.length, 10);

  const midSegs = resolveMorphKeyframes(
    [{ at: 0, d: tri }, { at: 1, d: star }],
    15,
    30,
  );
  assert.ok(midSegs.length > 0);
  for (const s of midSegs) {
    for (const p of s.points) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
    }
  }

  const morphShape = coreShape("path", {
    start: 0,
    duration: 1,
    fill: "#ff4080",
    morphKeyframes: [{ at: 0, d: tri }, { at: "20f", d: "M 0 0 L 100 0 L 100 100 L 0 100 Z" }],
  });
  const comp = composition({
    name: "morph-render",
    width: 120,
    height: 120,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("bg", [{ type: "solid", color: "#000000", width: 120, height: 120, start: 0, duration: 1 }]),
      coreTrack("morph", [morphShape]),
    ]),
  });
  const s = createRenderSession();
  const r0 = await renderFrame(comp, 0, 0, { session: s });
  assert.ok(rgbaAt(r0.canvas, 15, 15)[0] < 15, "triangle empty near corner (15,15)");
  const r1 = await renderFrame(comp, 25, 0, { session: s });
  assert.ok(rgbaAt(r1.canvas, 15, 15)[0] > 230, "morphed square fills corner (15,15)");
});

test("camera2d parallax depth (0, 0.4, 1.0, 1.5), seeded shake determinism, and offscreen layer culling", async () => {
  const block = (x: number, y: number, color: string) =>
    coreShape("rectangle", {
      width: 20,
      height: 20,
      fill: color,
      transform: { x, y },
      start: 0,
      duration: 2,
    });

  const comp = composition({
    name: "cam-parallax",
    width: 240,
    height: 120,
    fps: 30,
    duration: 2,
    rootTimeline: timeline([
      coreTrack("sky", [block(100, 10, "#ff0000")], { depth: 0 }),
      coreTrack("mountain", [block(100, 35, "#00ff00")], { depth: 0.4 }),
      coreTrack("stage", [block(100, 60, "#0000ff")], { depth: 1.0 }),
      coreTrack("fg", [block(100, 85, "#ffff00")], { parallax: { x: 1.5, y: 1.0 } }),
      coreTrack("offscreen-fx", [
        { ...block(10, 10, "#ffffff"), effects: [{ name: "blur", params: { radius: 2 } }] },
      ], { depth: 1.0 }),
      coreTrack("cam", [coreCamera2d({ x: 40, y: 0, zoom: 1, start: 0, duration: 2 })]),
    ]),
  });

  const s = createRenderSession();
  const f0 = await renderFrame(comp, 0, 0, { session: s });
  // sky depth=0 stays at x=100..120
  assert.ok(rgbaAt(f0.canvas, 110, 20)[0] > 230, "sky pinned at depth 0");
  // mountain depth=0.4 shifts -16px -> 84..104
  assert.ok(rgbaAt(f0.canvas, 94, 45)[1] > 230, "mountain parallax 0.4");
  assert.ok(rgbaAt(f0.canvas, 115, 45)[1] < 15, "mountain moved left of 115");
  // stage depth=1.0 shifts -40px -> 60..80
  assert.ok(rgbaAt(f0.canvas, 70, 70)[2] > 230, "stage parallax 1.0");
  // fg parallax.x=1.5 shifts -60px -> 40..60
  const [fgr, fgg] = rgbaAt(f0.canvas, 50, 95);
  assert.ok(fgr > 230 && fgg > 230, "foreground parallax 1.5");

  // Offscreen culling check: pan camera x=500 -> offscreen-fx at x=10 moves to x=-490 (outside 0..240)
  const cullComp = composition({
    name: "cam-cull",
    width: 120,
    height: 80,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("bg", [{ type: "solid", color: "#000000", width: 120, height: 80, start: 0, duration: 1 }]),
      coreTrack("fx-off", [
        { ...block(10, 10, "#ff00ff"), effects: [{ name: "blur", params: { radius: 3 } }] },
      ]),
      coreTrack("cam", [coreCamera2d({ x: 500, start: 0, duration: 1 })]),
    ]),
  });
  let offscreenLayerAllocs = 0;
  const sCull = createRenderSession();
  const origAcquire = sCull.acquireBoundedLayer.bind(sCull);
  sCull.acquireBoundedLayer = ((w, h, o) => {
    offscreenLayerAllocs += 1;
    return origAcquire(w, h, o);
  }) as typeof sCull.acquireBoundedLayer;
  await renderFrame(cullComp, 0, 0, { session: sCull });
  assert.equal(offscreenLayerAllocs, 0, "completely offscreen layer skipped before bounded buffer allocation");

  const shakeComp = composition({
    name: "cam-shake",
    width: 100,
    height: 100,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("stage", [block(40, 40, "#00ff80")]),
      coreTrack("cam", [coreCamera2d({ shake: { trauma: 0.8, maxOffset: 12, maxRotation: 4, seed: 9 }, start: 0, duration: 1 })]),
    ]),
  });
  const a = await renderFrame(shakeComp, 4, 0, { session: createRenderSession() });
  const b = await renderFrame(shakeComp, 4, 0, { session: createRenderSession() });
  assert.deepEqual(a.canvas.data(), b.canvas.data(), "Camera2D shake is deterministic");
});

test("all 8 anime FX filters are deterministic, allocate 0 buffers after warmup, and work in AIR", async () => {
  clearTempCanvasPool();
  clearKernelBufferPools();
  setEffectsEngine("v2");
  const w = 80, h = 80;
  const c = new Canvas(w, h);
  const ctx = c.getContext("2d");
  const paintFixture = (): void => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#cc4422";
    ctx.fillRect(20, 20, 40, 40);
  };

  for (const proc of ANIME_EFFECTS) {
    paintFixture();
    proc.apply(createEffectInput(c, ctx, 0.5, 42), {});
    resetEffectAllocationCounts();
    paintFixture();
    proc.apply(createEffectInput(c, ctx, 0.5, 42), {});
    assert.deepEqual(getEffectAllocationCounts(), { canvas: 0, buffer: 0 }, `${proc.name} zero warm allocations`);
  }

  for (const name of ["radial-blur", "directional-blur", "threshold", "posterize", "speed-lines", "camera-shake"] as const) {
    const cFx = composition({
      name: `fx-${name}`,
      width: 64,
      height: 64,
      fps: 30,
      duration: 1,
      rootTimeline: timeline([
        coreTrack("sp", [
          coreShape("rectangle", {
            width: 32,
            height: 32,
            fill: "#3388dd",
            transform: { x: 16, y: 16 },
            start: 0,
            duration: 1,
            effects: [{ name, params: {}, keyframes: name === "threshold" ? { cutoff: [{ at: 0, value: 64 }, { at: 1, value: 220 }] } : undefined }],
          }),
        ]),
      ]),
    });
    const out1 = await renderFrame(cFx, 5, 11, { session: createRenderSession() });
    const out2 = await renderFrame(cFx, 5, 11, { session: createRenderSession() });
    assert.deepEqual(out1.canvas.data(), out2.canvas.data(), `${name} renderFrame deterministic`);
  }

  // Pixel verification: invert turns #ffffff inside shape into #000000; outline creates outer #00ff00 border
  const fxComp = composition({
    name: "anime-fx",
    width: 80,
    height: 80,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("sprite", [
        coreShape("rectangle", {
          width: 20,
          height: 20,
          fill: "#ffffff",
          transform: { x: 30, y: 30 },
          start: 0,
          duration: 1,
          effects: [
            { name: "invert", params: { strength: 1 } },
            { name: "outline", params: { thickness: 3, color: "#00ff00" } },
          ],
        }),
      ]),
    ]),
  });
  const s1 = createRenderSession();
  const s2 = createRenderSession();
  const rA = await renderFrame(fxComp, 0, 7, { alpha: true, session: s1 });
  const rB = await renderFrame(fxComp, 0, 7, { alpha: true, session: s2 });
  assert.deepEqual(rA.canvas.data(), rB.canvas.data());
  const [ir, ig, ib, ia] = rgbaAt(rA.canvas, 40, 40);
  assert.ok(ir < 10 && ig < 10 && ib < 10 && ia === 255, "inverted center is black");
  const [or_, og, ob, oa] = rgbaAt(rA.canvas, 28, 40);
  assert.ok(or_ < 20 && og > 220 && ob < 20 && oa > 200, "outline draws green outer ink contour");

  const airDoc = compose({ name: "air-p7", size: [120, 80], fps: 30 }, [
    track(
      "bg",
      [shape("path", { d: "M 0 0 L 120 0 L 120 80 L 0 80 Z", fill: "#102030" }).for(1).at(0)],
      { depth: 0.2 },
    ),
    track("cels", [cel({ frames: [{ kind: "path", d: "M 10 10 L 30 10 L 20 30 Z", fill: "#ffffff" }] }).depth(1).for(1).at(0)]),
    track("cam", [camera2d({ x: 10, zoom: 1.2 }).for(1).at(0)]),
  ]);
  const compiled = compileAir(airDoc);
  const val = validateComposition(compiled);
  assert.equal(val.valid, true);
  assert.equal(compiled.rootTimeline.tracks[0]?.depth, 0.2);
  assert.equal((compiled.rootTimeline.tracks[0]?.clips[0] as ShapeClip).d, "M 0 0 L 120 0 L 120 80 L 0 80 Z");
  const resAir = await renderFrame(compiled, 0, 0);
  assert.equal(resAir.canvas.width, 120);
});
