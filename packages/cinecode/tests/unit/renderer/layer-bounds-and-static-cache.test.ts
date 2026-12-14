import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { Canvas } from "@napi-rs/canvas";
import type { Composition, VisualClip } from "../../../dist/esm/core/types/index.js";
import { resolveEffectMargin } from "../../../dist/esm/effects/engine.js";
import "../../../dist/esm/effects/index.js";
import { renderFrameBatch } from "../../../dist/esm/pipeline/frame-batch.js";
import { OrderedFrameFeed } from "../../../dist/esm/pipeline/ordered-feed.js";
import { withTempDir } from "../../helpers/helpers.ts";
import { measureClipBounds } from "../../../dist/esm/renderer/bounds/index.js";
import { getProcessCacheRegistry } from "../../../dist/esm/renderer/cache-registry.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";
import { getDefaultRenderRuntime } from "../../../dist/esm/renderer/runtime.js";
import { createRenderSession } from "../../../dist/esm/renderer/session.js";
import { bumpFontRegistryVersion } from "../../../dist/esm/renderer/text/fonts.js";

function makeComp(tracks: Composition["rootTimeline"]["tracks"], width = 320, height = 180): Composition {
  return {
    name: "phase-12-test",
    width,
    height,
    fps: 30,
    duration: 4,
    background: "#0f172a",
    audio: {},
    rootTimeline: { tracks },
  } as unknown as Composition;
}

function pixelsEqual(a: Uint8ClampedArray, b: Uint8ClampedArray, maxDiff = 2): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (Math.abs(a[i]! - b[i]!) > maxDiff) return false;
  }
  return true;
}

test("effect margins expand bounds for blur/glow/film-border and fall back for full-frame effects", () => {
  assert.deepEqual(resolveEffectMargin("box-blur", { radius: 4 }), { left: 12, top: 12, right: 12, bottom: 12 });
  assert.deepEqual(resolveEffectMargin("gaussian-blur", { radius: 6 }), { left: 18, top: 18, right: 18, bottom: 18 });
  assert.deepEqual(resolveEffectMargin("neon-glow", { glowWidth: 5 }), { left: 15, top: 15, right: 15, bottom: 15 });
  assert.deepEqual(resolveEffectMargin("bloom", { blurRadius: 10 }), { left: 30, top: 30, right: 30, bottom: 30 });
  assert.deepEqual(resolveEffectMargin("film-border", { barWidth: 0.1 }), { left: 0, top: 0, right: 0, bottom: 0 });
  assert.equal(resolveEffectMargin("vignette", {}), null);
  assert.equal(resolveEffectMargin("color-grading", {}), null);

  const comp = makeComp([]);
  const baseClip = {
    type: "shape",
    shapeType: "rectangle",
    width: 60,
    height: 40,
    fill: "#38bdf8",
    transform: { x: 100, y: 60 },
    start: 0,
    duration: 2,
  } as unknown as VisualClip;
  const blurredClip = {
    ...baseClip,
    effects: [{ name: "gaussian-blur", params: { radius: 5 } }],
  } as unknown as VisualClip;
  const vignetteClip = {
    ...baseClip,
    effects: [{ name: "vignette", params: { intensity: 0.5 } }],
  } as unknown as VisualClip;

  const baseBounds = measureClipBounds(baseClip, { width: 320, height: 180, frame: 0, time: 0, composition: comp });
  const blurBounds = measureClipBounds(blurredClip, { width: 320, height: 180, frame: 0, time: 0, composition: comp });
  const vigBounds = measureClipBounds(vignetteClip, { width: 320, height: 180, frame: 0, time: 0, composition: comp });

  assert.ok(baseBounds && blurBounds);
  assert.equal(blurBounds.width, baseBounds.width + 30);
  assert.equal(blurBounds.height, baseBounds.height + 30);
  assert.equal(vigBounds, null);
});

test("bounded layers avoid full-frame drawBuffers and match unbounded output", async () => {
  const comp = makeComp([
    {
      name: "moving-shadow",
      kind: "visual",
      clips: [
        {
          type: "shape",
          shapeType: "rounded-rectangle",
          width: 80,
          height: 50,
          radius: 8,
          fill: "#f59e0b",
          shadow: { color: "#000000", blur: 6, offsetX: 3, offsetY: 4 },
          start: 0,
          duration: 2,
          keyframes: { "transform.x": [[0, -40], [1, 40]] },
        } as unknown as VisualClip,
      ],
    },
  ]);

  const boundedSession = createRenderSession("bounded");
  const unboundedSession = createRenderSession("unbounded");
  try {
    const bounded = await renderFrame(comp, 3, 0, {
      session: boundedSession,
      cache: { boundedLayers: true, staticLayers: false, frameReuse: false },
    });
    const unbounded = await renderFrame(comp, 3, 0, {
      session: unboundedSession,
      cache: { boundedLayers: false, staticLayers: false, frameReuse: false },
    });

    const drawBuffersStat = boundedSession.getCacheStats().find((s) => s.name.endsWith(":draw-buffers"));
    assert.equal(drawBuffersStat?.bytes ?? 0, 0);

    const bd = bounded.canvas.getContext("2d").getImageData(0, 0, 320, 180).data;
    const ud = unbounded.canvas.getContext("2d").getImageData(0, 0, 320, 180).data;
    assert.equal(pixelsEqual(bd, ud, 2), true);
  } finally {
    boundedSession.dispose();
    unboundedSession.dispose();
  }
});

test("static layer cache hits on static clips, respects ProcessCacheRegistry, and invalidates on asset/font/property change", async () => {
  await withTempDir(async (dir) => {
    const imgPath = join(dir, "tile.png");
    const paintImage = async (color: string) => {
      const c = new Canvas(48, 48);
      const ctx = c.getContext("2d");
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 48, 48);
      await writeFile(imgPath, await c.encode("png"));
    };
    await paintImage("#ef4444");

    const buildComp = (fillColor: string) =>
      makeComp([
        {
          name: "img",
          kind: "visual",
          clips: [
            { type: "image", src: imgPath, fit: "fill", width: 48, height: 48, start: 0, duration: 2, transform: { x: 40, y: 40 } } as unknown as VisualClip,
          ],
        },
        {
          name: "label",
          kind: "visual",
          clips: [
            { type: "text", content: "Static", fontSize: 28, fill: fillColor, start: 0, duration: 2, transform: { x: 140, y: 60 } } as unknown as VisualClip,
          ],
        },
      ]);

    const session = createRenderSession("static-cache-test");
    try {
      const comp1 = buildComp("#f8fafc");
      await renderFrame(comp1, 0, 0, { session, cache: { staticLayers: true, frameReuse: false } });
      await renderFrame(comp1, 1, 0, { session, cache: { staticLayers: true, frameReuse: false } });
      assert.equal(session.staticLayerCache.size, 2);
      const registryStats = getProcessCacheRegistry().getStats();
      assert.ok(registryStats.totalBytes > 0);
      assert.ok(registryStats.totalBytes <= registryStats.maxBytes);

      const keysBefore = [...session.staticLayerCache.keys()];

      // Invalidate via asset file change at the same path (clear imageCache to isolate staticLayerCache)
      await paintImage("#22c55e");
      session.imageCache.clear();
      const afterAsset = await renderFrame(comp1, 2, 0, { session, cache: { staticLayers: true, frameReuse: false } });
      await renderFrame(comp1, 3, 0, { session, cache: { staticLayers: true, frameReuse: false } });
      const keysAfterAsset = [...session.staticLayerCache.keys()];
      assert.notDeepEqual(keysAfterAsset, keysBefore);

      const uncachedSession = createRenderSession("uncached-asset");
      try {
        const ref = await renderFrame(comp1, 2, 0, { session: uncachedSession, cache: { staticLayers: false, frameReuse: false } });
        const d1 = afterAsset.canvas.getContext("2d").getImageData(0, 0, 320, 180).data;
        const d2 = ref.canvas.getContext("2d").getImageData(0, 0, 320, 180).data;
        assert.equal(pixelsEqual(d1, d2, 2), true);
      } finally {
        uncachedSession.dispose();
      }

      // Invalidate via font registry change
      bumpFontRegistryVersion();
      await renderFrame(comp1, 4, 0, { session, cache: { staticLayers: true, frameReuse: false } });
      assert.ok(session.staticLayerCache.size >= 4);

      // Invalidate via property change
      const comp2 = buildComp("#38bdf8");
      const afterProp = await renderFrame(comp2, 5, 0, { session, cache: { staticLayers: true, frameReuse: false } });
      const uncachedProp = createRenderSession("uncached-prop");
      try {
        const ref = await renderFrame(comp2, 5, 0, { session: uncachedProp, cache: { staticLayers: false, frameReuse: false } });
        const d1 = afterProp.canvas.getContext("2d").getImageData(0, 0, 320, 180).data;
        const d2 = ref.canvas.getContext("2d").getImageData(0, 0, 320, 180).data;
        assert.equal(pixelsEqual(d1, d2, 2), true);
      } finally {
        uncachedProp.dispose();
      }
    } finally {
      session.dispose();
    }
  });
});

test("whole-frame reuse skips render and readback on slideshow frames and marks reusable for feed", async () => {
  const slideshow = makeComp([
    {
      name: "slides",
      kind: "visual",
      clips: [
        { type: "solid", color: "#1d4ed8", width: 320, height: 180, start: 0, duration: 0.2 } as unknown as VisualClip,
        { type: "solid", color: "#be123c", width: 320, height: 180, start: 0.2, duration: 0.2 } as unknown as VisualClip,
      ],
    },
    {
      name: "title",
      kind: "visual",
      clips: [
        { type: "text", content: "Slide Title", fontSize: 32, fill: "#ffffff", start: 0, duration: 0.4 } as unknown as VisualClip,
      ],
    },
  ]);

  const session = createRenderSession("slideshow-reuse");
  try {
    const batch = await renderFrameBatch({
      composition: slideshow,
      seed: 0,
      frames: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      policy: "abort",
      maxConsecutiveFailures: 3,
      frameWidth: 320,
      frameHeight: 180,
      runtime: getDefaultRenderRuntime(),
      session,
    });

    assert.equal(batch.frames.length, 12);
    assert.equal(batch.frames[0]!.reusable, false);
    for (const i of [1, 2, 3, 4, 5]) {
      assert.equal(batch.frames[i]!.reusable, true);
      assert.equal(batch.frames[i]!.buffer, batch.frames[0]!.buffer);
    }
    // Slide 2 starts at frame 6 (0.2s * 30fps)
    assert.equal(batch.frames[6]!.reusable, false);
    assert.notEqual(batch.frames[6]!.buffer, batch.frames[0]!.buffer);
    for (const i of [7, 8, 9, 10, 11]) {
      assert.equal(batch.frames[i]!.reusable, true);
      assert.equal(batch.frames[i]!.buffer, batch.frames[6]!.buffer);
    }

    const fed: { index: number; reusable: boolean }[] = [];
    const feed = new OrderedFrameFeed({
      totalFrames: 12,
      startFrame: 0,
      onFeedFrame: async (item) => {
        fed.push({ index: item.index, reusable: item.reusable });
      },
    });
    await feed.pushBatch(batch.frames, false);
    feed.finish();
    assert.equal(fed[0]!.reusable, false);
    assert.equal(fed[1]!.reusable, true);
    assert.equal(fed[6]!.reusable, false);
    assert.equal(fed[7]!.reusable, true);
  } finally {
    session.dispose();
  }
});
