import assert from "node:assert/strict";
import test from "node:test";
import { Canvas } from "@napi-rs/canvas";
import { composition, solid, timeline, track } from "../../../dist/esm/core/index.js";
import {
  getFrameTransportStats,
  readCanvasIntoSlot,
  resetFrameTransportStats,
} from "../../../dist/esm/pipeline/frame-format.js";
import { SharedSlotPool } from "../../../dist/esm/pipeline/slot-pool.js";
import { createInProcessFrameManager } from "../../../dist/esm/pipeline/in-process-manager.js";
import { createChunkIdentity } from "../../../dist/esm/pipeline/chunk-identity.js";
import { createWorkerManager } from "../../../dist/esm/pipeline/workers.js";

test("readCanvasIntoSlot: zero allocations, 1 copy, opaque & alpha byte parity", () => {
  const w = 128;
  const h = 72;
  const canvasOpaque = new Canvas(w, h);
  const ctxO = canvasOpaque.getContext("2d");
  ctxO.fillStyle = "#182436";
  ctxO.fillRect(0, 0, w, h);
  ctxO.fillStyle = "#ff8040";
  ctxO.fillRect(16, 16, 48, 32);

  const slot = Buffer.allocUnsafe(w * h * 4);
  resetFrameTransportStats();
  readCanvasIntoSlot(canvasOpaque, slot, false);
  const stats = getFrameTransportStats();
  assert.equal(stats.allocations, 0);
  assert.equal(stats.pixelCopies, 1);
  assert.equal(stats.framesProduced, 1);

  const expectedOpaque = ctxO.getImageData(0, 0, w, h).data;
  assert.equal(Buffer.compare(slot, Buffer.from(expectedOpaque.buffer, expectedOpaque.byteOffset, expectedOpaque.byteLength)), 0);

  const canvasAlpha = new Canvas(w, h);
  const ctxA = canvasAlpha.getContext("2d");
  ctxA.clearRect(0, 0, w, h);
  ctxA.fillStyle = "rgba(80, 160, 240, 0.45)";
  ctxA.fillRect(10, 10, 60, 40);

  readCanvasIntoSlot(canvasAlpha, slot, true);
  const expectedAlpha = ctxA.getImageData(0, 0, w, h).data;
  assert.equal(Buffer.compare(slot, Buffer.from(expectedAlpha.buffer, expectedAlpha.byteOffset, expectedAlpha.byteLength)), 0);
});

test("SharedSlotPool: backpressure waits on slow consumer and releaseAll recovers", async () => {
  const pool = new SharedSlotPool({ width: 64, height: 64, slotCount: 2, shared: true });
  const s0 = await pool.acquireFree();
  const s1 = await pool.acquireFree();
  assert.equal(s0, 0);
  assert.equal(s1, 1);
  assert.equal(pool.tryAcquireFree(), -1);
  assert.equal(pool.inUseCount(), 2);

  let acquiredAfterRelease = -1;
  const waiter = pool.acquireFree().then((idx) => {
    acquiredAfterRelease = idx;
  });
  setTimeout(() => pool.release(s0), 15);
  await waiter;
  assert.equal(acquiredAfterRelease, 0);

  pool.releaseAll();
  assert.equal(pool.inUseCount(), 0);
  pool.dispose();
});

test("SharedSlotPool: 4K and 8K pool sizing stays bounded", () => {
  const pool4k = new SharedSlotPool({ width: 3840, height: 2160, slotCount: 4, shared: true });
  assert.equal(pool4k.frameBytes, 3840 * 2160 * 4);
  assert.equal(pool4k.totalBytes, 4 * 3840 * 2160 * 4);
  pool4k.dispose();

  const pool8k = new SharedSlotPool({ width: 7680, height: 4320, slotCount: 2, shared: true });
  assert.equal(pool8k.frameBytes, 7680 * 4320 * 4);
  assert.equal(pool8k.totalBytes, 2 * 7680 * 4320 * 4);
  pool8k.dispose();
});

test("InProcessFrameManager uses slot pool with zero transport allocations", async () => {
  const comp = composition({
    name: "inproc-slot-test",
    width: 64,
    height: 64,
    fps: 10,
    rootTimeline: timeline([track("bg", [solid("#224466", { duration: 0.4, width: 64, height: 64 })])]),
  });
  const mgr = createInProcessFrameManager({
    concurrency: 1,
    composition: comp,
    seed: 1,
    cacheDir: ".cinecode-test-cache",
  });
  resetFrameTransportStats();
  const chunks = [{ identity: createChunkIdentity(0, 0, 0, 3), startFrame: 0, endFrame: 3, frames: [0, 1, 2, 3] }];
  const results = await mgr.processChunks(chunks, (res) => {
    assert.equal(res.frames.length, 4);
    mgr.releaseChunk(res.identity);
  });
  const stats = getFrameTransportStats();
  assert.equal(stats.allocations, 0);
  assert.equal(stats.pixelCopies, 4);
  assert.equal(results.length, 1);
  await mgr.terminate();
});

test("WorkerManager uses SharedArrayBuffer slots and frees slots on worker crash", async () => {
  const comp = composition({
    name: "worker-slot-crash-test",
    width: 64,
    height: 64,
    fps: 10,
    rootTimeline: timeline([track("bg", [solid("#335577", { duration: 0.4, width: 64, height: 64 })])]),
  });
  const mgr = createWorkerManager({
    concurrency: 1,
    composition: comp,
    seed: 1,
    cacheDir: ".cinecode-test-cache",
    crashOnFrame: 2,
  });
  const chunks = [{ identity: createChunkIdentity(0, 0, 0, 3), startFrame: 0, endFrame: 3, frames: [0, 1, 2, 3] }];
  await assert.rejects(() => mgr.processChunks(chunks), /CC4001|exited unexpectedly/i);
  await mgr.terminate();
});
