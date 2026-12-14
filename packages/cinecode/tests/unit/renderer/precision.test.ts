import assert from "node:assert/strict";
import test from "node:test";
import { composition, shape, timeline, track } from "../../../dist/esm/core/index.js";
import { buildHdrColorArgs, buildVideoEncoderArgs, resolveBitDepthPixFmt } from "../../../dist/esm/encoder/index.js";
import {
  float16ToFloat,
  floatToFloat16,
  kernelDitherToRgba64Le,
  kernelDitherToUint8,
  resolveDitherMode,
} from "../../../dist/esm/effects/kernels/dither.js";
import { frameBytes, frameToRgba64Le } from "../../../dist/esm/pipeline/frame-format.js";
import { createRenderSession, renderFrame } from "../../../dist/esm/renderer/engine.js";

function longestFlatRun(data: Uint8ClampedArray, width: number, y: number): { readonly longest: number; readonly distinct: number } {
  let longest = 0;
  let cur = 0;
  let prev = "";
  const distinct = new Set<string>();
  for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    const key = `${data[i]},${data[i + 1]},${data[i + 2]}`;
    distinct.add(key);
    if (key === prev) cur += 1;
    else {
      if (cur > longest) longest = cur;
      cur = 1;
      prev = key;
    }
  }
  if (cur > longest) longest = cur;
  return { longest, distinct: distinct.size };
}

test("float16 conversion round-trips normal values accurately", () => {
  for (const v of [0, 0.25, 0.5, 0.75, 1, 0.123046875]) {
    const h = floatToFloat16(v);
    const back = float16ToFloat(h);
    assert.ok(Math.abs(back - v) < 1e-3, `round-trip mismatch for ${v}: ${back}`);
  }
});

test("dither kernels are deterministic across runs and support tpdf and blue-noise", () => {
  const w = 64;
  const h = 32;
  const src = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const t = x / (w - 1);
      src[i] = 0.04 + t * 0.08;
      src[i + 1] = 0.05 + t * 0.08;
      src[i + 2] = 0.07 + t * 0.08;
      src[i + 3] = 1;
    }
  }

  const a1 = kernelDitherToUint8(src, w, h, { mode: "tpdf", seed: 42, frame: 3 });
  const a2 = kernelDitherToUint8(src, w, h, { mode: "tpdf", seed: 42, frame: 3 });
  assert.equal(Buffer.compare(Buffer.from(a1), Buffer.from(a2)), 0);

  const b1 = kernelDitherToUint8(src, w, h, { mode: "blue-noise", seed: 42, frame: 3 });
  const b2 = kernelDitherToUint8(src, w, h, { mode: "blue-noise", seed: 42, frame: 3 });
  assert.equal(Buffer.compare(Buffer.from(b1), Buffer.from(b2)), 0);
  assert.notEqual(Buffer.compare(Buffer.from(a1), Buffer.from(b1)), 0);

  const r64a = kernelDitherToRgba64Le(src, w, h, { mode: "tpdf", targetBits: 10, seed: 7, frame: 1 });
  const r64b = kernelDitherToRgba64Le(src, w, h, { mode: "tpdf", targetBits: 10, seed: 7, frame: 1 });
  assert.equal(r64a.length, w * h * 8);
  assert.equal(Buffer.compare(r64a, r64b), 0);

  assert.equal(resolveDitherMode("auto", "standard", 0), "off");
  assert.equal(resolveDitherMode("auto", "standard", 2), "tpdf");
  assert.equal(resolveDitherMode("auto", "high", 0), "tpdf");
  assert.equal(resolveDitherMode("off", "high", 5), "off");
});

test("high precision reduces banding on dark gradient + effect stack", async () => {
  const comp = composition({
    name: "precision-banding",
    width: 640,
    height: 64,
    fps: 30,
    duration: 1,
    background: "#000000",
    rootTimeline: timeline(
      track("grad", [
        shape("rectangle", {
          width: 640,
          height: 64,
          fill: {
            type: "linear",
            angle: 90,
            stops: [
              { offset: 0, color: "#0a0c12" },
              { offset: 1, color: "#1e2434" },
            ],
          },
          effects: [{ name: "vignette", params: { intensity: 0.35 } }, { name: "bloom", params: { intensity: 0.2 } }, { name: "color-grading", params: { contrast: 1.05 } }],
          start: 0,
          duration: 1,
        }),
      ]),
    ),
  });

  const std = await renderFrame(comp, 0, 1, { precision: "standard", dither: "off", session: createRenderSession() });
  const high = await renderFrame(comp, 0, 1, { precision: "high", dither: "tpdf", session: createRenderSession() });

  const stdData = std.canvas.getContext("2d").getImageData(0, 0, 640, 64).data;
  const highData = high.canvas.getContext("2d").getImageData(0, 0, 640, 64).data;
  const stdMetrics = longestFlatRun(stdData, 640, 32);
  const highMetrics = longestFlatRun(highData, 640, 32);

  assert.ok(highMetrics.longest < 16, `expected high precision flat run < 16 px, got ${highMetrics.longest}`);
  assert.ok(highMetrics.distinct >= stdMetrics.distinct);
});

test("10-bit delivery resolves pixel formats, ffmpeg args, frame slot sizing, and preserves HDR args", async () => {
  assert.equal(resolveBitDepthPixFmt("h265", "yuv420p", 10), "yuv420p10le");
  assert.equal(resolveBitDepthPixFmt("av1", "yuv420p", 10), "yuv420p10le");
  assert.equal(resolveBitDepthPixFmt("prores", "yuv422p10le", 10), "yuv422p10le");
  assert.equal(resolveBitDepthPixFmt("h264", "yuv420p", 10), "yuv420p10le");
  assert.throws(() => resolveBitDepthPixFmt("ffv1", "yuv420p", 10), /10-bit delivery is not supported/);

  const hevcArgs = buildVideoEncoderArgs({
    fps: 30,
    width: 320,
    height: 180,
    crf: 18,
    preset: "medium",
    pixFmt: resolveBitDepthPixFmt("h265", "yuv420p", 10),
    codec: "h265",
    format: "mp4",
    outputPath: "out.mp4",
    tempDir: ".",
    overwrite: true,
    bitDepth: 10,
  });
  assert.ok(hevcArgs.includes("main10"));
  assert.ok(hevcArgs.includes("yuv420p10le"));

  const hdrArgs = buildHdrColorArgs({ colorPrimaries: "bt2020", transfer: "pq", matrix: "bt2020nc" });
  assert.deepEqual(hdrArgs, ["-color_primaries", "bt2020", "-color_trc", "smpte2084", "-colorspace", "bt2020nc"]);

  assert.equal(frameBytes(320, 180, 8), 320 * 180 * 4);
  assert.equal(frameBytes(320, 180, 10), 320 * 180 * 8);

  const comp = composition({
    name: "ten-bit-frame",
    width: 64,
    height: 32,
    fps: 30,
    duration: 1,
    background: "#102030",
    rootTimeline: timeline(track("s", [shape("rectangle", { width: 64, height: 32, fill: "#203040", start: 0, duration: 1 })])),
  });
  const res = await renderFrame(comp, 0, 1, { precision: "high", bitDepth: 10, session: createRenderSession() });
  const rgba64 = frameToRgba64Le(res.canvas, { dither: "tpdf", seed: 1, frame: 0 });
  assert.equal(rgba64.length, 64 * 32 * 8);
});
