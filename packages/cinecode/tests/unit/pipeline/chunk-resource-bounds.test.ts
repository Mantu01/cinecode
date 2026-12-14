import assert from "node:assert/strict";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import type { MessagePort } from "node:worker_threads";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { createInProcessFrameManager } from "../../../dist/esm/pipeline/in-process-manager.js";
import { createChunks } from "../../../dist/esm/pipeline/chunk-identity.js";
import { createWorkerManager } from "../../../dist/esm/pipeline/workers.js";
import { CHUNK_BYTES_CAP, createResourcePlan } from "../../../dist/esm/pipeline/resource-planner.js";
import { getRemoteCacheClient, disposeRemoteCacheClient } from "../../../dist/esm/pipeline/worker-remote-frames.js";

function composition(width = 64, height = 36): Composition {
  return {
    name: "phase-04",
    width,
    height,
    fps: 30,
    duration: 1,
    background: "#101820",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "visual",
          kind: "visual",
          clips: [
            {
              type: "solid",
              color: "#3366ff",
              width,
              height,
              start: 0,
              duration: 1,
            },
          ],
        },
      ],
    },
  };
}

test("chunk size respects the 32 MB byte cap at every resolution", () => {
  const resolutions = [
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
    { width: 3840, height: 2160 },
    { width: 7680, height: 4320 },
  ];
  for (const budgetMb of [256, 512, 1024]) {
    for (const resolution of resolutions) {
      const plan = createResourcePlan({
        ...resolution,
        frameCount: 300,
        concurrency: 4,
        cpuCount: 4,
        memoryBudgetMb: budgetMb,
      });
      const rawFrameBytes = resolution.width * resolution.height * 4;
      const chunkBytes = plan.chunkSize * rawFrameBytes;
      assert.ok(
        chunkBytes <= Math.max(CHUNK_BYTES_CAP, rawFrameBytes),
        `${resolution.width}x${resolution.height} ${budgetMb}MB exceeded byte cap`,
      );
      assert.ok(
        plan.workerCount * plan.chunkSize * plan.frameBytes <= plan.totalBudget * 0.25 + plan.frameBytes,
        `${resolution.width}x${resolution.height} ${budgetMb}MB exceeded the budget share`,
      );
    }
  }
});

test("chunk size is four frames at 1080p, one at 4K and 8K", () => {
  const at = (width: number, height: number, memoryBudgetMb: number) =>
    createResourcePlan({ width, height, frameCount: 300, concurrency: 4, cpuCount: 4, memoryBudgetMb }).chunkSize;
  assert.equal(at(1280, 720, 1024), 9);
  assert.equal(at(1920, 1080, 1024), 4);
  assert.equal(at(1920, 1080, 512), 3);
  assert.equal(at(3840, 2160, 1024), 1);
  assert.equal(at(7680, 4320, 1024), 1);
});

test("frames are dropped from settled results after onChunk consumes them", async () => {
  const manager = createInProcessFrameManager({
    concurrency: 1,
    composition: composition(),
    seed: 1,
    cacheDir: ".",
  });
  try {
    const chunks = createChunks(20, 4);
    let consumed = 0;
    const results = await manager.processChunks(chunks, (result) => {
      consumed += result.frames.length;
    });
    assert.equal(consumed, 20);
    assert.equal(results.length, 5);
    for (const result of results) assert.deepEqual(result.frames, []);

    const recovery = await manager.processChunks(createChunks(4, 4));
    assert.equal(recovery[0]?.frames.length, 4, "recovery callers still receive frames");
  } finally {
    await manager.terminate();
  }
});

test("worker pool drops frames from resolved results after onChunk", async () => {
  const manager = createWorkerManager({
    concurrency: 1,
    composition: composition(),
    seed: 1,
    cacheDir: ".",
  });
  try {
    let consumed = 0;
    const results = await manager.processChunks(createChunks(4, 2), (result) => {
      consumed += result.frames.length;
    });
    assert.equal(consumed, 4);
    for (const result of results) assert.deepEqual(result.frames, []);
  } finally {
    await manager.terminate();
  }
});

test("one cache client per port and disposed on shutdown", () => {
  class FakePort extends EventEmitter {
    postMessage(): void {}
  }
  const port = new FakePort() as unknown as MessagePort;
  const first = getRemoteCacheClient(port);
  for (let i = 0; i < 100; i += 1) assert.equal(getRemoteCacheClient(port), first);
  assert.equal(port.listenerCount("message"), 1);
  disposeRemoteCacheClient(port);
  assert.equal(port.listenerCount("message"), 0);
});
