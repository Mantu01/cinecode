import assert from "node:assert/strict";
import test from "node:test";
import { compose, shape, track } from "../../../dist/esm/authoring/index.js";
import {
  component,
  composition,
  defineComponent,
  group,
  quantizeFrame,
  scene,
  timeline,
  track as coreTrack,
  validateComposition,
  type ShapeClip,
  type Timeline,
} from "../../../dist/esm/core/index.js";
import { resolveClipKeyframes } from "../../../dist/esm/core/keyframes/engine.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";
import { measureClipBounds } from "../../../dist/esm/renderer/bounds/index.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";
import { createCanvas } from "../../../dist/esm/renderer/composite/engine.js";
import { createRenderSession } from "../../../dist/esm/renderer/session.js";

function rgbaAt(canvas: ReturnType<typeof createCanvas>, x: number, y: number): [number, number, number, number] {
  const d = canvas.getContext("2d").getImageData(x, y, 1, 1).data;
  return [d[0]!, d[1]!, d[2]!, d[3]!];
}

type RectOpts = Omit<ShapeClip, "type" | "shapeType" | "start" | "duration"> & {
  readonly x?: number;
  readonly y?: number;
  readonly start?: number;
  readonly duration?: number;
};

function solidRect(opts: RectOpts): ShapeClip {
  const { x, y, transform, ...rest } = opts;
  const merged =
    x !== undefined || y !== undefined || transform !== undefined
      ? { ...(x !== undefined ? { x } : {}), ...(y !== undefined ? { y } : {}), ...transform }
      : undefined;
  return {
    type: "shape",
    shapeType: "rectangle",
    start: 0,
    duration: 2,
    ...rest,
    ...(merged !== undefined ? { transform: merged } : {}),
  };
}

test("quantizeFrame supports timeStep, holdFrames, timeScale, loop, pingpong, and muted", () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((f) => quantizeFrame(f, { timeStep: 2 })), [0, 0, 2, 2, 4]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((f) => quantizeFrame(f, { holdFrames: 3 })), [0, 0, 0, 3, 3, 3]);
  assert.equal(quantizeFrame(4, { timeScale: 0.5 }), 2);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((f) => quantizeFrame(f, { loop: true, durationFrames: 3 })), [0, 1, 2, 0, 1, 2]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((f) => quantizeFrame(f, { loop: "pingpong", durationFrames: 3 })), [0, 1, 2, 1, 0, 1]);
  assert.equal(quantizeFrame(2, { muted: true }), null);
});

test("pivot in px and percent + skewX/skewY + animated pivot/skew keyframes & projected bounds", async () => {
  const bone = solidRect({ x: 100, y: 100, width: 60, height: 20, fill: "#ff0000", transform: { pivot: { x: 0, y: 0 }, pivotUnit: "px", rotation: 90 } });
  const skewRect = solidRect({ x: 20, y: 20, width: 40, height: 40, fill: "#00ff00", transform: { pivot: { x: 0, y: 0 }, pivotUnit: "px", skewX: 45 } });
  const pctRect = solidRect({ x: 180, y: 80, width: 40, height: 40, fill: "#0080ff", transform: { pivot: { x: 50, y: 50 }, pivotUnit: "percent", rotation: 45 } });

  const comp = composition({
    name: "pivot-and-skew",
    width: 260,
    height: 200,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("bg", [{ type: "solid", color: "#000000", width: 260, height: 200, start: 0, duration: 1 }]),
      coreTrack("shape-bone", [bone]),
      coreTrack("shape-skew", [skewRect]),
      coreTrack("shape-pct", [pctRect]),
    ]),
  });

  const res = await renderFrame(comp, 0, 0);
  // 90deg CW around (100, 100) maps [0..60]x[0..20] -> [80..100]x[100..160]
  assert.ok(rgbaAt(res.canvas, 90, 130)[0] > 230, "rotated bone sweeps downward");
  assert.ok(rgbaAt(res.canvas, 130, 110)[0] < 15, "unrotated sweep region stays background");
  // skewX=45 on 40x40 at (20,20): y=55 (dy=35) shifts x to [55..95]
  assert.ok(rgbaAt(res.canvas, 75, 55)[1] > 230, "skewed pixel at (75,55) is painted");
  assert.ok(rgbaAt(res.canvas, 25, 55)[1] < 15, "left of skewed shear at (25,55) is empty");
  // 50% pivot rotation preserves center (200,100)
  assert.ok(rgbaAt(res.canvas, 200, 100)[2] > 230, "percent pivot center remains fixed");

  const skewBounds = measureClipBounds(skewRect, { width: 260, height: 200, frame: 0, time: 0, composition: comp });
  assert.deepEqual(skewBounds, { x: 20, y: 20, width: 80, height: 40 });

  const animated = solidRect({
    x: 0,
    y: 0,
    width: 40,
    height: 40,
    fill: "#ffffff",
    keyframes: {
      skewX: [{ at: 0, value: 0 }, { at: 1, value: 45 }],
      "pivot.x": [{ at: 0, value: 0 }, { at: 1, value: 20 }],
    },
  });
  const mid = resolveClipKeyframes(animated, 15, 30);
  assert.ok(Math.abs((mid.transform?.skewX ?? 0) - 22.5) < 1e-6);
  assert.ok(Math.abs((mid.transform?.pivot?.x ?? 0) - 10) < 1e-6);
});

test("20-bone passthrough rig uses zero bounded offscreen layers while isolated compositing uses one", async () => {
  let inner: ReturnType<typeof solidRect> | ReturnType<typeof group> = solidRect({
    x: 4,
    y: 0,
    width: 12,
    height: 8,
    fill: "#ff4040",
    duration: 1,
  });
  for (let i = 0; i < 20; i++) {
    inner = group([inner], {
      compositing: "passthrough",
      transform: { x: 2, y: 2, pivot: { x: 0, y: 0 }, pivotUnit: "px" },
      start: 0,
      duration: 1,
    });
  }

  const passthroughComp = composition({
    name: "deep-passthrough",
    width: 120,
    height: 120,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("bg", [{ type: "solid", color: "#000000", width: 120, height: 120, start: 0, duration: 1 }]),
      coreTrack("rig", [inner]),
    ]),
  });

  const session = createRenderSession();
  let allocations = 0;
  const origAcquire = session.acquireBoundedLayer.bind(session);
  session.acquireBoundedLayer = ((w, h, opts) => {
    allocations += 1;
    return origAcquire(w, h, opts);
  }) as typeof session.acquireBoundedLayer;

  const res = await renderFrame(passthroughComp, 0, 0, { session });
  assert.equal(allocations, 0, `expected 0 offscreen layer allocations for 20-bone passthrough rig, got ${allocations}`);
  // Cumulative offset: x = 20*2 + 4 = 44..56, y = 20*2 = 40..48
  assert.ok(rgbaAt(res.canvas, 50, 44)[0] > 230, "deep 20-bone tip renders at exact accumulated transform");

  const isolatedComp = composition({
    name: "isolated-group",
    width: 100,
    height: 100,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("bg", [{ type: "solid", color: "#000000", width: 100, height: 100, start: 0, duration: 1 }]),
      coreTrack("iso", [
        group(
          [
            solidRect({ x: 10, y: 10, width: 40, height: 40, fill: "#ffffff", duration: 1 }),
            solidRect({ x: 20, y: 20, width: 40, height: 40, fill: "#ffffff", duration: 1 }),
          ],
          { compositing: "isolated", opacity: 0.5, start: 0, duration: 1 },
        ),
      ]),
    ]),
  });

  allocations = 0;
  const isoRes = await renderFrame(isolatedComp, 0, 0, { session });
  assert.ok(allocations > 0, "isolated group must allocate tight offscreen layer");
  // Overlap pixel (30,30) in isolated 0.5-opacity white group stays ~128 instead of ~191 double-composite
  const [ir] = rgbaAt(isoRes.canvas, 30, 30);
  assert.ok(Math.abs(ir - 128) <= 6, `isolated overlap should be ~128, got ${ir}`);
});

test("parentId hierarchy across direct and layer paths, muted propagation, and CC3007 validation cycles", async () => {
  const comp = composition({
    name: "parent-id-rig",
    width: 220,
    height: 220,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("bg", [{ type: "solid", color: "#000000", width: 220, height: 220, start: 0, duration: 1 }]),
      coreTrack("arm-upper", [
        solidRect({
          id: "upper",
          x: 100,
          y: 60,
          width: 40,
          height: 10,
          fill: "#ff0000",
          duration: 1,
          transform: { pivot: { x: 0, y: 0 }, pivotUnit: "px", rotation: 90 },
        }),
      ]),
      coreTrack("arm-forearm", [
        solidRect({
          id: "forearm",
          parentId: "upper",
          x: 40,
          y: 0,
          width: 30,
          height: 10,
          fill: "#00ff00",
          duration: 1,
          opacity: 0.8,
        }),
      ]),
    ]),
  });

  const res = await renderFrame(comp, 0, 0);
  // upper rotated 90deg around (100,60): tip (40,5) -> (95,100); forearm x=40..70,y=0..10 maps to x=[90..100], y=[100..130]
  assert.ok(rgbaAt(res.canvas, 95, 115)[1] > 180, "forearm follows upper arm rotation in layer path");
  assert.ok(rgbaAt(res.canvas, 155, 65)[1] < 15, "untransformed forearm coordinates stay dark");

  const mutedComp = composition({
    name: "muted-parent-rig",
    width: 100,
    height: 100,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("bg", [{ type: "solid", color: "#000000", width: 100, height: 100, start: 0, duration: 1 }]),
      coreTrack("rig-root", [
        solidRect({ id: "rootBone", x: 10, y: 10, width: 20, height: 20, fill: "#ff0000", muted: true, duration: 1 }),
      ]),
      coreTrack("rig-child", [
        solidRect({ id: "childBone", parentId: "rootBone", x: 30, y: 0, width: 20, height: 20, fill: "#00ff00", duration: 1 }),
      ]),
    ]),
  });
  const mutedRes = await renderFrame(mutedComp, 0, 0);
  assert.ok(rgbaAt(mutedRes.canvas, 45, 20)[1] < 15, "muting parent bone must silence child bone");

  const cycleComp = composition({
    name: "cycle-rig",
    width: 100,
    height: 100,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("rig-a", [
        solidRect({ id: "a", parentId: "b", x: 0, y: 0, width: 10, height: 10, fill: "#ffffff", duration: 1 }),
      ]),
      coreTrack("rig-b", [
        solidRect({ id: "b", parentId: "a", x: 0, y: 0, width: 10, height: 10, fill: "#ffffff", duration: 1 }),
      ]),
    ]),
  });
  const cycleResult = validateComposition(cycleComp);
  assert.equal(cycleResult.valid, false);
  assert.ok(cycleResult.errors.some((e) => e.code === "CC3007"), "cycle must fail with CC3007");
});

test("cascaded timeStep and holdFrames across group, scene, track, defineComponent, and AIR compile", async () => {
  const badgeDef = defineComponent(
    "StepBadgePhase6",
    (): Timeline => timeline([
      coreTrack("badge-t", [
        solidRect({
          x: 0,
          y: 75,
          width: 20,
          height: 20,
          fill: "#0080ff",
          keyframes: { x: [{ at: 0, value: 0 }, { at: 1, value: 60 }] },
          start: 0,
          duration: 1,
        }),
      ]),
    ]),
    { timeStep: 2, compositing: "passthrough" },
  );

  const subScene = timeline([
    coreTrack("sc", [
      solidRect({
        x: 0,
        y: 45,
        width: 20,
        height: 20,
        fill: "#ff0000",
        keyframes: { x: [{ at: 0, value: 0 }, { at: 1, value: 60 }] },
        start: 0,
        duration: 1,
      }),
    ]),
  ]);

  const comp = composition({
    name: "cadence-cascade",
    width: 120,
    height: 100,
    fps: 30,
    duration: 1,
    rootTimeline: timeline([
      coreTrack("bg", [{ type: "solid", color: "#000000", width: 120, height: 100, start: 0, duration: 1 }]),
      coreTrack("grp", [
        group(
          [
            solidRect({
              x: 0,
              y: 10,
              width: 20,
              height: 20,
              fill: "#00ff00",
              keyframes: { x: [{ at: 0, value: 0 }, { at: 1, value: 60 }] },
              start: 0,
              duration: 1,
            }),
          ],
          { holdFrames: 3, start: 0, duration: 1 },
        ),
      ]),
      coreTrack("scene-layer", [
        scene("sub", {}, { timeline: subScene, timeStep: 2, width: 120, height: 100, start: 0, duration: 1 }),
      ]),
      coreTrack("comp-layer", [
        component(badgeDef, {}, { start: 0, duration: 1 }),
      ]),
    ]),
  });

  // Note: sample each frame before rendering next (RenderSession reuses target canvas)
  const s = createRenderSession();
  const f0 = await renderFrame(comp, 0, 0, { session: s });
  const g0 = rgbaAt(f0.canvas, 2, 20)[1];
  const sc0 = rgbaAt(f0.canvas, 2, 55)[0];
  const b0 = rgbaAt(f0.canvas, 2, 85)[2];
  const f1 = await renderFrame(comp, 1, 0, { session: s });
  const sc1 = rgbaAt(f1.canvas, 2, 55)[0];
  const b1 = rgbaAt(f1.canvas, 2, 85)[2];
  const f2 = await renderFrame(comp, 2, 0, { session: s });
  const g2 = rgbaAt(f2.canvas, 2, 20)[1];
  const sc2 = rgbaAt(f2.canvas, 2, 55)[0];
  const b2 = rgbaAt(f2.canvas, 2, 85)[2];
  assert.ok(g0 > 230 && g2 > 230, "holdFrames:3 group keeps child at frame 0 position through frame 2");
  assert.ok(sc0 > 230 && sc1 > 230 && sc2 < 15, "timeStep:2 scene holds frame 0..1 then advances at frame 2");
  assert.ok(b0 > 230 && b1 > 230 && b2 < 15, "timeStep:2 component holds frame 0..1 then advances at frame 2");

  const airDoc = compose({ name: "air-p6", size: [100, 100], fps: 30 }, [
    track(
      "rig-1",
      [
        shape("rectangle", { width: 30, height: 20, fill: "#ffffff" })
          .id("bone1")
          .pivot(50, 50, "percent")
          .skew(10, 0)
          .cadence(1, 2)
          .for(1)
          .at(0),
      ],
      { timeStep: 2 },
    ),
    track("rig-2", [
      shape("rectangle", { width: 20, height: 10, fill: "#00ff00" })
        .parent("bone1")
        .for(1)
        .at(0),
    ]),
  ]);
  const compiled = compileAir(airDoc);
  const compiledVal = validateComposition(compiled);
  assert.equal(compiledVal.valid, true);
  assert.equal(compiled.rootTimeline.tracks[0]?.timeStep, 2);
  const b1Clip = compiled.rootTimeline.tracks[0]?.clips[0] as ShapeClip;
  const b2Clip = compiled.rootTimeline.tracks[1]?.clips[0] as ShapeClip;
  assert.equal(b1Clip.transform?.pivotUnit, "percent");
  assert.equal(b1Clip.transform?.skewX, 10);
  assert.equal(b1Clip.holdFrames, 2);
  assert.equal(b2Clip.parentId, "bone1");
});
