import assert from "node:assert/strict";
import test from "node:test";
import { composition, shape, solid, text, timeline, track } from "../../../dist/esm/core/index.js";
import { createConversion } from "../../../dist/esm/core/time/index.js";
import { defineEffect } from "../../../dist/esm/effects/engine.js";
import { createRenderRuntime } from "../../../dist/esm/renderer/runtime.js";
import { createRenderSession, renderFrame } from "../../../dist/esm/renderer/engine.js";
import { computeMotionBlurSamples, resolveMotionBlur } from "../../../dist/esm/renderer/motion-blur.js";
import { getRenderPlanCounts, resetRenderPlanCounts } from "../../../dist/esm/renderer/render-plan.js";

function rgbaBuffer(
  canvas: {
    getContext: (type: "2d") => {
      getImageData: (x: number, y: number, w: number, h: number) => { data: Uint8ClampedArray };
    };
  },
  w: number,
  h: number,
): Buffer {
  return Buffer.from(canvas.getContext("2d").getImageData(0, 0, w, h).data);
}

function rowExtentAndBrightness(
  data: Uint8ClampedArray,
  width: number,
  y: number,
): {
  readonly minX: number;
  readonly maxX: number;
  readonly span: number;
  readonly totalRed: number;
} {
  let minX = width;
  let maxX = -1;
  let totalRed = 0;
  for (let x = 0; x < width; x++) {
    const r = data[(y * width + x) * 4]!;
    totalRed += r;
    if (r > 0) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
  }
  return {
    minX,
    maxX,
    span: maxX >= minX ? maxX - minX + 1 : 0,
    totalRed,
  };
}

test("analytic blur streak length matches v * shutter / 360 within 1 px and preserves brightness", async () => {
  const comp = composition({
    name: "mb-analytic",
    width: 320,
    height: 120,
    fps: 30,
    duration: 1,
    background: "#000000",
    rootTimeline: timeline(
      track("square", [
        shape("rectangle", {
          transform: { y: 40 },
          width: 40,
          height: 40,
          fill: "#ffffff",
          start: 0,
          duration: 1,
          keyframes: {
            "transform.x": [
              [0, 20],
              [1, 1220],
            ],
          },
        }),
      ]),
    ),
  });

  const offRes = await renderFrame(comp, 3, 0, { motionBlur: "off", session: createRenderSession() });
  const offData = offRes.canvas.getContext("2d").getImageData(0, 0, 320, 120).data;
  const onRes = await renderFrame(comp, 3, 0, {
    session: createRenderSession(),
    motionBlur: { shutter: 180, samples: 17, maxSamples: 32, phase: "centered" },
  });
  const onData = onRes.canvas.getContext("2d").getImageData(0, 0, 320, 120).data;
  const offRow = rowExtentAndBrightness(offData, 320, 60);
  const onRow = rowExtentAndBrightness(onData, 320, 60);

  assert.equal(offRow.span, 40);
  assert.ok(Math.abs(onRow.span - 60) <= 1, `expected span ~60, got ${onRow.span}`);
  const relDiff = Math.abs(onRow.totalRed - offRow.totalRed) / offRow.totalRed;
  assert.ok(relDiff < 0.02, `expected brightness conserved, got relDiff=${relDiff}`);

  const qRes = await renderFrame(comp, 3, 0, {
    motionBlur: { shutter: 90, samples: 11, maxSamples: 32, phase: "forward" },
  });
  const qData = qRes.canvas.getContext("2d").getImageData(0, 0, 320, 120).data;
  const qRow = rowExtentAndBrightness(qData, 320, 60);
  assert.ok(Math.abs(qRow.span - 50) <= 1, `expected span ~50 for 90deg shutter, got ${qRow.span}`);
});

test("static scenes are byte-identical with motion blur on vs off and preview ignores it", async () => {
  const comp = composition({
    name: "mb-static",
    width: 160,
    height: 120,
    fps: 30,
    duration: 1,
    background: "#101010",
    rootTimeline: timeline(
      track("bg", [solid("#1e293b", { start: 0, duration: 1, width: 160, height: 120 })]),
      track("box", [shape("rectangle", { transform: { x: 40, y: 30 }, width: 50, height: 50, fill: "#38bdf8", start: 0, duration: 1 })]),
      track("lbl", [text("Static", 24, { transform: { x: 20, y: 20 }, fill: "#ffffff", start: 0, duration: 1 })]),
    ),
  });

  const offRes = await renderFrame(comp, 5, 0, { motionBlur: "off", session: createRenderSession() });
  const onRes = await renderFrame(comp, 5, 0, { motionBlur: "auto", session: createRenderSession() });
  assert.equal(Buffer.compare(rgbaBuffer(offRes.canvas, 160, 120), rgbaBuffer(onRes.canvas, 160, 120)), 0);

  const moving = composition({
    name: "mb-preview-ignore",
    width: 160,
    height: 120,
    fps: 30,
    duration: 1,
    background: "#000000",
    rootTimeline: timeline(
      track("sq", [
        shape("rectangle", {
          transform: { y: 40 },
          width: 30,
          height: 30,
          fill: "#ffffff",
          motionBlur: true,
          start: 0,
          duration: 1,
          keyframes: { "transform.x": [[0, 0], [1, 300]] },
        }),
      ]),
    ),
  });
  const previewOff = await renderFrame(moving, 5, 0, { motionBlur: "off", previewMode: true, session: createRenderSession() });
  const previewIgnored = await renderFrame(moving, 5, 0, { motionBlur: "auto", previewMode: true, session: createRenderSession() });
  assert.equal(
    Buffer.compare(rgbaBuffer(previewOff.canvas, 160, 120), rgbaBuffer(previewIgnored.canvas, 160, 120)),
    0,
  );
});

test("output is deterministic across runs and supports rotation, scale, text, and clip opt-in/out", async () => {
  const comp = composition({
    name: "mb-variants",
    width: 240,
    height: 160,
    fps: 30,
    duration: 1,
    background: "#000000",
    rootTimeline: timeline(
      track("rot", [
        shape("rectangle", {
          transform: { x: 60, y: 40 },
          width: 60,
          height: 30,
          fill: "#f97316",
          start: 0,
          duration: 1,
          keyframes: {
            "transform.rotation": [[0, 0], [1, 360]],
            "transform.scaleX": [[0, 0.8], [1, 1.4]],
          },
        }),
      ]),
      track("txt", [
        text("Zoom", 28, {
          transform: { y: 100 },
          fill: "#ffffff",
          start: 0,
          duration: 1,
          keyframes: { "transform.x": [[0, 10], [1, 160]] },
        }),
      ]),
      track("opt-out", [
        shape("rectangle", {
          transform: { y: 10 },
          width: 20,
          height: 20,
          fill: "#22c55e",
          motionBlur: false,
          start: 0,
          duration: 1,
          keyframes: { "transform.x": [[0, 0], [1, 200]] },
        }),
      ]),
    ),
  });

  const r1 = await renderFrame(comp, 10, 0, { motionBlur: "auto", session: createRenderSession() });
  const r2 = await renderFrame(comp, 10, 0, { motionBlur: "auto", session: createRenderSession() });
  assert.equal(Buffer.compare(rgbaBuffer(r1.canvas, 240, 160), rgbaBuffer(r2.canvas, 240, 160)), 0);

  const optInComp = composition({
    name: "mb-opt-in",
    width: 160,
    height: 80,
    fps: 30,
    duration: 1,
    background: "#000000",
    rootTimeline: timeline(
      track("sq", [
        shape("rectangle", {
          transform: { y: 20 },
          width: 30,
          height: 30,
          fill: "#ffffff",
          motionBlur: true,
          start: 0,
          duration: 1,
          keyframes: { "transform.x": [[0, 10], [1, 310]] },
        }),
      ]),
    ),
  });
  const optInRes = await renderFrame(optInComp, 5, 0, { motionBlur: "off" });
  const optInRow = rowExtentAndBrightness(optInRes.canvas.getContext("2d").getImageData(0, 0, 160, 80).data, 160, 35);
  assert.ok(optInRow.span > 32, `expected per-clip opt-in blur streak > 32 px, got ${optInRow.span}`);
});

test("interactions: opacity, mask, blend mode, transition, adjustment, linear effect", async () => {
  let linearCalls = 0;
  let nonLinearCalls = 0;
  const runtime = createRenderRuntime();
  runtime.registry.register(
    "effect",
    "test-linear",
    defineEffect({
      name: "test-linear",
      linear: true,
      params: {},
      process: () => {
        linearCalls += 1;
      },
    }),
  );
  runtime.registry.register(
    "effect",
    "test-nonlinear",
    defineEffect({
      name: "test-nonlinear",
      linear: false,
      params: {},
      process: () => {
        nonLinearCalls += 1;
      },
    }),
  );

  const comp = composition({
    name: "mb-interactions",
    width: 200,
    height: 140,
    fps: 30,
    duration: 1,
    background: "#000000",
    rootTimeline: timeline(
      track("fx", [
        shape("rectangle", {
          transform: { y: 20 },
          width: 30,
          height: 30,
          fill: "#ffffff",
          opacity: 0.7,
          blend: "screen",
          mask: { kind: "shape", shape: { kind: "rectangle", x: 0, y: 0, width: 200, height: 140 } },
          effects: [{ name: "test-linear" }, { name: "test-nonlinear" }],
          transitionIn: { name: "fade", duration: 0.5 },
          start: 0,
          duration: 1,
          keyframes: { "transform.x": [[0, 10], [1, 160]] },
        }),
      ]),
      track("adj", [
        { type: "adjustment", start: 0, duration: 1, width: 80, height: 80, effects: [{ name: "test-linear" }] },
      ]),
    ),
  });

  const res = await renderFrame(comp, 5, 0, {
    runtime,
    motionBlur: { shutter: 180, samples: 4, maxSamples: 8, phase: "centered" },
  });
  assert.equal(res.frame, 5);
  assert.equal(nonLinearCalls, 4);
  assert.equal(linearCalls, 2);
});

test("static layers stay at 1 sample while moving layers adapt to speed", async () => {
  const staticClips = Array.from({ length: 15 }, (_, i) =>
    shape("rectangle", { transform: { x: i * 8, y: 10 }, width: 20, height: 20, fill: "#334155", start: 0, duration: 1 }),
  );
  const movingClip = shape("rectangle", {
    transform: { y: 60 },
    width: 30,
    height: 30,
    fill: "#ffffff",
    start: 0,
    duration: 1,
    keyframes: { "transform.x": [[0, 0], [1, 300]] },
  });

  const comp = composition({
    name: "mb-cost-scale",
    width: 240,
    height: 120,
    fps: 30,
    duration: 1,
    background: "#000000",
    rootTimeline: timeline(
      ...staticClips.map((c, i) => track(`s-${i}`, [c])),
      track("moving", [movingClip]),
    ),
  });

  const session = createRenderSession();
  resetRenderPlanCounts();
  await renderFrame(comp, 5, 0, { session, motionBlur: "auto" });
  const counts = getRenderPlanCounts();
  assert.equal(counts.reasons["motion-blur"], 1);
  assert.equal(counts.direct, 15);
  assert.equal(resolveMotionBlur("off").enabled, false);
  assert.equal(
    computeMotionBlurSamples(staticClips[0]!, {
      composition: comp,
      conversion: createConversion(30),
      frame: 5,
      time: 5 / 30,
      seed: 0,
      width: 240,
      height: 120,
      background: "#000000",
      flatten: true,
      session,
      motionBlur: "auto",
    }),
    1,
  );
});
