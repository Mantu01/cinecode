import assert from "node:assert/strict";
import test from "node:test";
import {
  AdaptiveConcurrencyTuner,
  resolveEncoderThreads,
  scheduleResources,
} from "../../../dist/esm/pipeline/scheduler.js";
import { createResourcePlan } from "../../../dist/esm/pipeline/resource-planner.js";
import { rgbaToYuv420pBt709, yuv420pByteLength } from "../../../dist/esm/pipeline/pixel-convert.js";
import {
  buildConcatDemuxerManifest,
  buildSegmentConcatArgs,
  formatSegmentFilename,
  planSegments,
  resolveRenderTopology,
} from "../../../dist/esm/pipeline/segments.js";

test("Scheduler policy: encoderThreads and workers across 2, 4, 8, 16 cores and low memory", () => {
  assert.equal(resolveEncoderThreads(2, "software"), 1);
  assert.equal(resolveEncoderThreads(4, "software"), 1);
  assert.equal(resolveEncoderThreads(8, "software"), 3);
  assert.equal(resolveEncoderThreads(16, "software"), 6);
  assert.equal(resolveEncoderThreads(32, "software"), 8);
  assert.equal(resolveEncoderThreads(4, "hardware"), 1);
  assert.equal(resolveEncoderThreads(16, "hardware"), 2);

  const s2 = scheduleResources({ cores: 2, memoryBudgetBytes: 512 * 1024 * 1024, perWorkerPeakBytes: 64 * 1024 * 1024 });
  assert.equal(s2.workers, 1);

  const s4 = scheduleResources({ cores: 4, memoryBudgetBytes: 512 * 1024 * 1024, perWorkerPeakBytes: 64 * 1024 * 1024 });
  assert.equal(s4.workers, 3);

  const s8 = scheduleResources({ cores: 8, memoryBudgetBytes: 1024 * 1024 * 1024, perWorkerPeakBytes: 64 * 1024 * 1024 });
  assert.equal(s8.workers, 5);

  const s16 = scheduleResources({ cores: 16, memoryBudgetBytes: 2048 * 1024 * 1024, perWorkerPeakBytes: 64 * 1024 * 1024 });
  assert.equal(s16.workers, 10);

  const lowMem = scheduleResources({ cores: 16, memoryBudgetBytes: 128 * 1024 * 1024, perWorkerPeakBytes: 64 * 1024 * 1024 });
  assert.equal(lowMem.workers, 2);

  const plan = createResourcePlan({ width: 1920, height: 1080, frameCount: 120, cpuCount: 8, memoryBudgetMb: 1024 });
  assert.equal(plan.encoderThreads, 3);
  assert.ok(plan.workerCount <= 5);
});

test("AdaptiveConcurrencyTuner applies hysteresis before changing worker count", () => {
  const tuner = new AdaptiveConcurrencyTuner({
    initialWorkers: 4,
    minWorkers: 1,
    maxWorkers: 6,
    targetFrameMs: 20,
    hysteresisRatio: 0.2,
    minSamplesBeforeSwitch: 3,
  });
  // Warm up at target, then a single spike does not thrash worker count
  assert.equal(tuner.recordFrameTime(20), 4);
  assert.equal(tuner.recordFrameTime(30), 4);
  assert.equal(tuner.recordFrameTime(18), 4);
  // Sustained slow frames scale down after 3 samples above highMs (24ms)
  assert.equal(tuner.recordFrameTime(40), 4);
  assert.equal(tuner.recordFrameTime(40), 4);
  assert.equal(tuner.recordFrameTime(40), 3);
});

test("BT.709 limited-range RGBA -> YUV 4:2:0 kernel accuracy", () => {
  const w = 4;
  const h = 4;
  const rgba = new Uint8Array(w * h * 4);
  // Top-left 2x2 black, top-right 2x2 white, bottom-left 2x2 red, bottom-right 2x2 blue
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      if (y < 2 && x < 2) {
        rgba[i] = 0; rgba[i + 1] = 0; rgba[i + 2] = 0;
      } else if (y < 2 && x >= 2) {
        rgba[i] = 255; rgba[i + 1] = 255; rgba[i + 2] = 255;
      } else if (y >= 2 && x < 2) {
        rgba[i] = 255; rgba[i + 1] = 0; rgba[i + 2] = 0;
      } else {
        rgba[i] = 0; rgba[i + 1] = 0; rgba[i + 2] = 255;
      }
      rgba[i + 3] = 255;
    }
  }
  const yuv = rgbaToYuv420pBt709(rgba, w, h);
  assert.equal(yuv.byteLength, yuv420pByteLength(w, h));
  assert.equal(yuv[0], 16);
  assert.equal(yuv[2], 235);
  assert.ok(Math.abs(yuv[2 * w]! - 63) <= 1);
  assert.ok(Math.abs(yuv[2 * w + 2]! - 32) <= 1);
});

test("Segment topology planning and CRF-only constraint", () => {
  assert.equal(resolveRenderTopology("segments", { twoPass: true }), "single");
  assert.equal(resolveRenderTopology("segments", { bitrateKbps: 5000 }), "single");
  assert.equal(resolveRenderTopology("segments", {}), "segments");
  assert.equal(resolveRenderTopology(undefined, {}), "single");

  const segs = planSegments(10, 3);
  assert.deepEqual(segs, [
    { segmentIndex: 0, startFrame: 0, endFrame: 3 },
    { segmentIndex: 1, startFrame: 4, endFrame: 6 },
    { segmentIndex: 2, startFrame: 7, endFrame: 9 },
  ]);
  assert.equal(formatSegmentFilename(2), "segment_002.mp4");
  const manifest = buildConcatDemuxerManifest(["a.mp4", "b.mp4"]);
  assert.ok(manifest.includes("file 'a.mp4'"));
  const args = buildSegmentConcatArgs("list.txt", "out.mp4");
  assert.ok(args.includes("concat") && args.includes("copy"));
});
