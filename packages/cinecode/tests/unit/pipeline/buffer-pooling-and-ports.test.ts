import assert from "node:assert/strict";
import { Canvas } from "@napi-rs/canvas";
import { test } from "node:test";
import {
  kernelDitherToRgba64Le,
  kernelDitherToRgba64LeInto,
  kernelDitherToUint8,
  readNormalizedPixels,
} from "../../../dist/esm/effects/kernels/dither.js";
import { createHotBufferPool } from "../../../dist/esm/renderer/hot-buffers.js";
import { createRenderSession } from "../../../dist/esm/renderer/session.js";
import { clearColorLutCache, fastTransformBuffer, getCachedColorLut } from "../../../dist/esm/renderer/color/lut-cache.js";
import { createColorTransform } from "../../../dist/esm/renderer/color/profiles.js";
import { drawGroupClip, drawSceneClip } from "../../../dist/esm/renderer/clip-containers.js";
import { drawClip } from "../../../dist/esm/renderer/clip-dispatch.js";
import { createConversion } from "../../../dist/esm/core/time/index.js";
import { buildConcatDemuxerManifest } from "../../../dist/esm/pipeline/segments.js";

test("HotBufferPool and RenderSession reuse scratch buffers cleanly across calls", () => {
  const pool = createHotBufferPool();
  const f1 = pool.getNormalizedScratch(64 * 64 * 4);
  const f2 = pool.getNormalizedScratch(64 * 64 * 4);
  assert.equal(f1.buffer, f2.buffer);

  const u1 = pool.getDitherUint8Scratch(64 * 64 * 4);
  const u2 = pool.getDitherUint8Scratch(64 * 64 * 4);
  assert.equal(u1, u2);

  const p1 = pool.getPrecisionCanvas(32, 32);
  const p2 = pool.getPrecisionCanvas(32, 32);
  assert.equal(p1, p2);

  const d1 = pool.getDitherCanvas(32, 32);
  const d2 = pool.getDitherCanvas(32, 32);
  assert.equal(d1.canvas, d2.canvas);
  pool.dispose();

  const session = createRenderSession();
  const s1 = session.hotBuffers.getNormalizedScratch(128);
  assert.equal(s1.length, 128);
  session.dispose();
  assert.equal(session.isDisposed, true);
});

test("kernelDitherToUint8 and kernelDitherToRgba64LeInto match fresh buffers bit-for-bit", () => {
  const canvas = new Canvas(8, 8);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#5a8bc4";
  ctx.fillRect(0, 0, 8, 8);

  const freshPixels = readNormalizedPixels(canvas);
  const scratch = new Float32Array(8 * 8 * 4);
  const pooledPixels = readNormalizedPixels(canvas, scratch);
  assert.equal(pooledPixels.buffer, scratch.buffer);
  assert.deepEqual(pooledPixels, freshPixels);

  const freshU8 = kernelDitherToUint8(freshPixels, 8, 8, { mode: "tpdf", seed: 42, frame: 3 });
  const u8Out = new Uint8ClampedArray(8 * 8 * 4);
  const pooledU8 = kernelDitherToUint8(pooledPixels, 8, 8, { mode: "tpdf", seed: 42, frame: 3, out: u8Out });
  assert.equal(pooledU8, u8Out);
  assert.deepEqual(pooledU8, freshU8);

  const fresh64 = kernelDitherToRgba64Le(freshPixels, 8, 8, { mode: "blue-noise", targetBits: 10, seed: 7, frame: 1 });
  const slot64 = new Uint8Array(8 * 8 * 8);
  kernelDitherToRgba64LeInto(pooledPixels, 8, 8, slot64, { mode: "blue-noise", targetBits: 10, seed: 7, frame: 1 });
  assert.deepEqual(Buffer.from(slot64), fresh64);
});

test("precomputed color LUTs handle srgb, linear, display-p3, rgba and bgra cleanly", () => {
  clearColorLutCache();
  const lut = getCachedColorLut("srgb", "display-p3", "srgb", "srgb", true);
  const lutAgain = getCachedColorLut("srgb", "display-p3", "srgb", "srgb", true);
  assert.equal(lut, lutAgain, "color LUT should cache deterministically");

  const t1d = createColorTransform("srgb", "rec709");
  const bufRgba = new Uint8ClampedArray([128, 64, 200, 255, 255, 0, 12, 128]);
  t1d.transformBuffer(bufRgba, { layout: "rgba" });
  const expectedRgb = t1d.transformRgb([128 / 255, 64 / 255, 200 / 255]);
  assert.ok(Math.abs(bufRgba[0]! - Math.round(expectedRgb[0]! * 255)) <= 1);
  assert.equal(bufRgba[3], 255);

  const directBuf = new Uint8ClampedArray([128, 64, 200, 255]);
  fastTransformBuffer(
    directBuf,
    getCachedColorLut("srgb", "acescg", "srgb", "linear", false),
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    "rgba",
  );
  const expectedLinearR = Math.round(((128 / 255 + 0.055) / 1.055) ** 2.4 * 255);
  assert.ok(Math.abs(directBuf[0]! - expectedLinearR) <= 1);

  const bufBgra = new Uint8ClampedArray([200, 64, 128, 255]);
  fastTransformBuffer(
    bufBgra,
    getCachedColorLut("srgb", "display-p3", "srgb", "srgb", true),
    createColorTransform("srgb", "display-p3").matrix,
    "bgra",
  );
  assert.equal(bufBgra[3], 255);
});

test("group and scene containers release bounded layers cleanly back to session pool", async () => {
  const session = createRenderSession();
  const comp = {
    name: "pool-check",
    width: 64,
    height: 64,
    fps: 30,
    duration: 1,
    background: "#000000",
    audio: {},
    rootTimeline: {
      tracks: [],
    },
    scenes: {
      nested: {
        tracks: [
          {
            kind: "visual",
            clips: [{ type: "solid", fill: "#ff0000", start: 0, duration: 1, x: 0, y: 0, width: 32, height: 32 }],
          },
        ],
      },
    },
  };
  const conversion = createConversion(30);
  const context = {
    composition: comp as never,
    conversion,
    frame: 0,
    time: 0,
    seed: 1,
    width: 64,
    height: 64,
    background: "#000000",
    flatten: true,
    session,
  };
  const canvas = new Canvas(64, 64);
  const ctx = canvas.getContext("2d");

  const groupRes = await drawGroupClip(
    ctx,
    {
      type: "group",
      start: 0,
      duration: 1,
      children: [{ type: "solid", fill: "#00ff00", start: 0, duration: 1, x: 0, y: 0, width: 20, height: 20 }],
    } as never,
    context,
    1,
    drawClip,
  );
  ctx.drawImage(groupRes.canvas, groupRes.x, groupRes.y);
  groupRes.release?.();

  await drawSceneClip(
    ctx,
    { type: "scene", ref: "nested", start: 0, duration: 1, x: 0, y: 0, width: 32, height: 32 } as never,
    { x: 0, y: 0, width: 32, height: 32 },
    { opacity: 1, blendMode: "normal", transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 0 } } as never,
    context,
    1,
    drawClip,
  );
  session.dispose();
});

test("buildConcatDemuxerManifest escapes quotes, normalizes slashes, and rejects control chars", () => {
  const manifest = buildConcatDemuxerManifest(["seg\\one's.mp4", "seg_002.mp4"]);
  assert.equal(manifest, "file 'seg/one'\\''s.mp4'\nfile 'seg_002.mp4'\n");
  assert.throws(() => buildConcatDemuxerManifest(["bad\npath.mp4"]), (err: { code?: string }) => err.code === "CC1003");
  assert.throws(() => buildConcatDemuxerManifest(["../escape.mp4"]), (err: { code?: string }) => err.code === "CC1003");
});
