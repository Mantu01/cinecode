import assert from "node:assert/strict";
import test from "node:test";
import {
  AdaptiveConcurrencyTuner,
  resolveEncoderThreads,
  scheduleResources,
} from "../../../dist/esm/pipeline/scheduler.js";
import { createResourcePlan } from "../../../dist/esm/pipeline/resource-planner.js";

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
