import assert from "node:assert/strict";
import test from "node:test";
import {
  celClip,
  composition,
  resolveClipKeyframes,
  solid,
  timeline,
  track,
} from "../../../dist/esm/core/index.js";
import { createDefaultTransform } from "../../../dist/esm/renderer/shapes/index.js";
import { compositionConversion } from "../../../dist/esm/core/time/index.js";
import {
  buildCompositionIndex,
  getActiveClipsAtFrame,
} from "../../../dist/esm/renderer/composition-index.js";
import { drawSceneClip } from "../../../dist/esm/renderer/clip-scene.js";
import {
  createRenderSession,
  renderFrame,
} from "../../../dist/esm/renderer/engine.js";
import { buildHierarchy } from "../../../dist/esm/renderer/track-tree.js";
import { dispatchHostPreview } from "../../../dist/esm/dev/server-context.js";
import { createCanvas, createContext } from "../../../dist/esm/renderer/composite/engine.js";
import type { VisualClip } from "../../../dist/esm/core/types/index.js";

test("CompositionIndex builds 100,000-frame x 40-track index under 50ms and queries in exact Z-order", () => {
  const fps = 30;
  const totalFrames = 100_000;
  const tracks = Array.from({ length: 40 }, (_, t) =>
    track(
      `t-${t}`,
      Array.from({ length: 25 }, (__, c) =>
        solid("#38bdf8", {
          start: c * 100,
          duration: 50,
          width: 32,
          height: 32,
        }),
      ),
    ),
  );
  const comp = composition({
    name: "big-index",
    width: 320,
    height: 180,
    fps,
    duration: totalFrames / fps,
    rootTimeline: timeline(tracks),
  });

  const memBefore = process.memoryUsage().heapUsed;
  const t0 = performance.now();
  const idx = buildCompositionIndex(comp);
  const buildMs = performance.now() - t0;
  const memDeltaMb = Math.max(0, (process.memoryUsage().heapUsed - memBefore) / (1024 * 1024));

  assert.equal(idx.totalFrames, totalFrames);
  assert.ok(buildMs < 50, `Expected build < 50ms, took ${buildMs.toFixed(2)}ms`);
  assert.ok(memDeltaMb < 5, `Expected < 5MB delta, used ${memDeltaMb.toFixed(2)}MB`);

  const at0 = getActiveClipsAtFrame(idx, 0);
  const at3100 = getActiveClipsAtFrame(idx, 3100);
  const atEmpty = getActiveClipsAtFrame(idx, 2000);
  assert.equal(at0.length, 40);
  assert.equal(at3100.length, 40);
  assert.equal(atEmpty.length, 0);
  for (let i = 0; i < at0.length; i++) {
    assert.equal(idx.trackByClip.get(at0[i]!), i);
  }
});

test("drawSceneClip avoids double speed/offset multiplication and honors nested solo hierarchy", async () => {
  const session = createRenderSession("p4-scene-time");
  try {
    const fps = 30;
    const nested = timeline([
      track("ignored", [solid("#ff0000", { start: 0, duration: 10, width: 64, height: 64 })]),
      track("winner", [solid("#00ff00", { start: 0, duration: 10, width: 64, height: 64 })], { solo: true }),
    ], { speed: 2, offset: 1.5 });

    const rootComp = composition({
      name: "scene-test",
      width: 64,
      height: 64,
      fps,
      rootTimeline: timeline([track("v", [solid("#000", { duration: 10 })])]),
    });

    const seenContexts: { frame: number; time: number }[] = [];
    const canvas = createCanvas(64, 64);
    const ctx = createContext(canvas);
    await drawSceneClip(
      ctx,
      { type: "scene", ref: "sub", timeline: nested, start: 0, duration: 10, width: 64, height: 64 },
      { x: 0, y: 0, width: 64, height: 64 },
      { transform: createDefaultTransform(), opacity: 1, blendMode: "source-over", fill: "#000" } as never,
      {
        composition: rootComp,
        conversion: compositionConversion(rootComp),
        frame: 30,
        time: 1,
        seed: 0,
        width: 64,
        height: 64,
        background: "#000000",
        flatten: true,
        session,
      },
      0,
      async (targetCtx, innerClip, innerCtx) => {
        seenContexts.push({ frame: innerCtx.frame, time: innerCtx.time });
        const fill = (innerClip as { color?: string }).color ?? "#000000";
        targetCtx.fillStyle = typeof fill === "string" ? fill : "#000000";
        targetCtx.fillRect(0, 0, 64, 64);
      },
    );

    assert.equal(seenContexts.length, 1, "only soloed nested track clip should draw");
    assert.equal(seenContexts[0]!.frame, 105);
    assert.ok(Math.abs(seenContexts[0]!.time - 105 / 30) < 1e-6, `Expected exact time 3.5, got ${seenContexts[0]!.time}`);

    const px = ctx.getImageData(32, 32, 1, 1).data;
    assert.equal(px[0], 0);
    assert.equal(px[1], 255);
  } finally {
    session.dispose();
  }
});

test("vignette keeps centered symmetry on non-64px resolution (1000x562 @ resolutionScale 0.5)", async () => {
  const session = createRenderSession("p4-vignette-center");
  try {
    const comp = composition({
      name: "vignette-symmetry",
      width: 1000,
      height: 562,
      fps: 30,
      rootTimeline: timeline([
        track("v", [
          solid("#ffffff", {
            duration: 1,
            width: 1000,
            height: 562,
            effects: [{ name: "vignette", params: { intensity: 0.9, softness: 0.3, offset: 0.4, color: "#000000" } }],
          }),
        ]),
      ]),
    });

    const res = await renderFrame(comp, 0, 0, { resolutionScale: 0.5, session });
    assert.equal(res.canvas.width, 500);
    assert.equal(res.canvas.height, 281);

    const ctx = res.canvas.getContext("2d");
    const sampleLum = (x: number, y: number): number => ctx.getImageData(x, y, 1, 1).data[0]!;
    const tl = sampleLum(4, 4);
    const tr = sampleLum(495, 4);
    const bl = sampleLum(4, 276);
    const br = sampleLum(495, 276);
    const center = sampleLum(250, 140);

    assert.ok(center > tl + 20, `Center (${center}) should be brighter than corner (${tl})`);
    assert.ok(Math.abs(tl - tr) <= 2, `Horizontal vignette asymmetry: tl=${tl}, tr=${tr}`);
    assert.ok(Math.abs(bl - br) <= 2, `Horizontal bottom asymmetry: bl=${bl}, br=${br}`);
    assert.ok(Math.abs(tl - bl) <= 2, `Vertical vignette asymmetry: tl=${tl}, bl=${bl}`);
  } finally {
    session.dispose();
  }
});

test("cel inner opacity and effects render via isolation pipeline and keyframeTimeDomain timeline works consistently", async () => {
  const session = createRenderSession("p4-cel-isolation");
  try {
    const comp = composition({
      name: "cel-iso",
      width: 64,
      height: 64,
      fps: 20,
      rootTimeline: timeline([
        track("v", [
          celClip({
            start: 0.5,
            duration: 1,
            width: 64,
            height: 64,
            frames: [
              {
                kind: "clip",
                clip: {
                  type: "solid",
                  color: "#000000",
                  width: 64,
                  height: 64,
                  opacity: 0.5,
                  effects: [{ name: "invert", params: { strength: 1 } }],
                  start: 0,
                  duration: 1,
                } as VisualClip,
              },
            ],
          }),
        ]),
      ]),
    });

    const rendered = await renderFrame(comp, 10, 0, { alpha: false, session });
    const px = rendered.canvas.getContext("2d").getImageData(32, 32, 1, 1).data;
    assert.ok(px[0]! >= 110 && px[0]! <= 145, `Expected inverted 50% opacity (~128), got R=${px[0]}`);

    const shiftedClip = {
      type: "solid",
      start: 1,
      duration: 2,
      keyframeTimeDomain: "timeline",
      keyframes: { x: [{ atFrames: 20, value: 500 }, { atFrames: 40, value: 700 }] },
    };
    const evaluated = resolveClipKeyframes(shiftedClip, 30, 20, 30) as { transform?: { x?: number } };
    assert.equal(evaluated.transform?.x, 600);
  } finally {
    session.dispose();
  }
});

test("PreviewHost preserves fast effectsMode and cyclic parentTrackId throws CC3007 with fixHint", async () => {
  assert.throws(
    () =>
      buildHierarchy([
        track("a", [], { id: "a", parentTrackId: "b" }),
        track("b", [], { id: "b", parentTrackId: "a" }),
      ]),
    (err: { code?: string; fixHint?: string }) =>
      err?.code === "CC3007" && typeof err.fixHint === "string" && err.fixHint.includes("a") && err.fixHint.includes("b"),
  );

  let capturedMode: string | undefined;
  const fakeHmr = {
    hasWorker: () => true,
    getGraphRevision: () => 1,
    renderViaWorker: async (req: { effectsMode: string }) => {
      capturedMode = req.effectsMode;
      return {
        buffer: Buffer.from([]),
        contentType: "image/png",
        width: 10,
        height: 10,
        frame: 0,
        pass: "draft" as const,
        effectsMode: req.effectsMode as "fast",
        renderTimeMs: 1,
      };
    },
  };
  await dispatchHostPreview({
    node: { id: "main", kind: "timeline", name: "main", file: "src/main.ts" },
    frame: 0,
    scale: 0.5,
    effectsMode: "fast",
    scaleOrOptions: 0.5,
    hmrEngine: fakeHmr as never,
    readOnly: true,
    memoryCache: {} as never,
    projectSnapshot: {} as never,
    pooledEngines: new Map(),
  });
  assert.equal(capturedMode, "fast", "dispatchHostPreview must propagate fast effectsMode instead of forcing full");
});
