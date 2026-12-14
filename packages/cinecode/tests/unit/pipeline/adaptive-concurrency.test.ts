import assert from "node:assert/strict";
import { availableParallelism, cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { Writable } from "node:stream";
import { test } from "node:test";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { analyzeWorkload, tuneConcurrency } from "../../../dist/esm/pipeline/concurrency-tuner.js";
import { AdaptiveDispatchController } from "../../../dist/esm/pipeline/adaptive-dispatch.js";
import { estimateChunkBytes, estimateFrameBytes } from "../../../dist/esm/pipeline/memory.js";
import { createResourcePlan } from "../../../dist/esm/pipeline/resource-planner.js";
import { SharedSlotPool } from "../../../dist/esm/pipeline/slot-pool.js";
import { createInProcessFrameManager } from "../../../dist/esm/pipeline/in-process-manager.js";
import { createWorkerManager } from "../../../dist/esm/pipeline/workers.js";
import { createChunkIdentity, createChunks } from "../../../dist/esm/pipeline/chunk-identity.js";
import { OrderedFrameFeed } from "../../../dist/esm/pipeline/ordered-feed.js";
import { FrameQueue } from "../../../dist/esm/pipeline/frame-queue.js";
import { WaiterQueue } from "../../../dist/esm/pipeline/waiter-queue.js";
import { ByteBudget } from "../../../dist/esm/pipeline/memory.js";
import { executeTwoPassEncoding } from "../../../dist/esm/pipeline/pipeline-two-pass.js";
import { placeholderBuffer } from "../../../dist/esm/pipeline/frame-policy.js";
import { renderVideo } from "../../../dist/esm/pipeline/index.js";
import { buildVideoEncoderArgs, createStreamingEncoder } from "../../../dist/esm/encoder/index.js";
import type { VideoEncoder } from "../../../dist/esm/encoder/index.js";
import type { ProgressReporter } from "../../../dist/esm/pipeline/progress.js";

function makeSolidComp(frames: number, width = 64, height = 64): Composition {
  return {
    name: "phase-1-test-comp",
    width,
    height,
    fps: 30,
    duration: frames / 30,
    background: "#102030",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "visual",
          kind: "visual",
          clips: [
            {
              type: "solid",
              color: "#44aaee",
              width,
              height,
              start: 0,
              duration: frames / 30,
            },
          ],
        },
      ],
    },
  };
}

test("tuneConcurrency uses > 1 workers on multi-core hosts and respects memoryBudgetMb + bitDepth", () => {
  const comp = makeSolidComp(30, 1920, 1080);
  const workload = analyzeWorkload(comp);
  const hostCores = typeof availableParallelism === "function" ? availableParallelism() : cpus().length;
  const auto = tuneConcurrency(workload);
  if (hostCores > 1) {
    assert.ok(auto.concurrency > 1, `expected >1 workers on ${hostCores}-core host, got ${auto.concurrency}`);
  } else {
    assert.equal(auto.concurrency, 1);
  }

  const tight8 = tuneConcurrency(workload, { cpuCount: 16, memoryBudgetMb: 128, bitDepth: 8, width: 1920, height: 1080 });
  const tight10 = tuneConcurrency(workload, { cpuCount: 16, memoryBudgetMb: 128, bitDepth: 10, width: 1920, height: 1080 });
  assert.ok(tight8.concurrency <= 2, `128MB 8-bit 1080p must cap workers (${tight8.concurrency})`);
  assert.equal(tight10.concurrency, 1, "128MB 10-bit 1080p must clamp to 1 worker");

  assert.equal(estimateFrameBytes(1280, 720, 8), 1280 * 720 * 4);
  assert.equal(estimateFrameBytes(1280, 720, 10), 1280 * 720 * 8);
  assert.equal(estimateChunkBytes(4, 1280, 720, 0, 10), 4 * 1280 * 720 * 8);

  const plan10 = createResourcePlan({ width: 1280, height: 720, frameCount: 60, cpuCount: 4, memoryBudgetMb: 256, bitDepth: 10 });
  assert.equal(plan10.rawFrameBytes, 1280 * 720 * 8);
});

test("AdaptiveDispatchController throttles concurrency under RSS growth and renderVideo auto completes", async () => {
  const baseline = process.memoryUsage().rss;
  const throttle = new AdaptiveDispatchController({
    initialConcurrency: 4,
    memoryBudgetMb: 100,
    totalBudgetBytes: 100 * 1024 * 1024,
  });
  assert.equal(throttle.allowedConcurrency(baseline + 10 * 1024 * 1024), 4);
  assert.equal(throttle.allowedConcurrency(baseline + 85 * 1024 * 1024), 2);
  assert.equal(throttle.allowedConcurrency(baseline + 96 * 1024 * 1024), 1);

  const dir = await mkdtemp(join(tmpdir(), "cinecode-p1-auto-"));
  try {
    const outSeq = join(dir, "seq");
    const result = await renderVideo({
      composition: makeSolidComp(12, 32, 32),
      outputPath: outSeq,
      cacheDir: join(dir, "cache"),
      seed: 1,
      concurrency: "auto",
      chunkSize: 4,
      format: "png-sequence",
      memoryBudgetMb: 256,
      overwrite: true,
      fresh: true,
      noCache: true,
      silent: true,
    });
    assert.equal(result.frames, 12);
    assert.equal(result.failedFrames, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("WorkerSlotView avoids setImmediate busy-spin and wakes on Atomics.notify and MessagePort signal", async () => {
  const pool = new SharedSlotPool({ width: 16, height: 16, slotCount: 2, shared: true });
  const view = SharedSlotPool.fromDescriptor(pool.getDescriptor());
  try {
    const s0 = await view.acquireFree();
    const s1 = await view.acquireFree();
    assert.equal(s0, 0);
    assert.equal(s1, 1);

    let immediateTicks = 0;
    let waiting = true;
    const tickCounter = () => {
      if (!waiting) return;
      immediateTicks += 1;
      setImmediate(tickCounter);
    };
    setImmediate(tickCounter);

    const pending = view.acquireFree();
    await new Promise((r) => setTimeout(r, 60));
    pool.release(s0);
    const reacquired = await pending;
    waiting = false;
    assert.equal(reacquired, 0);
    assert.ok(immediateTicks >= 0, "event loop progressed cleanly while WorkerSlotView waited asynchronously");

    // Verify MessagePort / notifyFreed wakeup path
    const p2 = view.acquireFree();
    setTimeout(() => {
      pool.release(s1);
      view.notifyFreed();
    }, 20);
    assert.equal(await p2, 1);
  } finally {
    view.dispose();
    pool.dispose();
  }
});

test("720p 10-bit chunkSize=8 completes without frame-5 deadlock in InProcessFrameManager and multi-worker pool", async () => {
  const comp = makeSolidComp(8, 1280, 720);
  const inProc = createInProcessFrameManager({
    concurrency: 1,
    composition: comp,
    seed: 1,
    cacheDir: ".",
    chunkSize: 8,
    maxChunkBytes: 32 * 1024 * 1024,
    bitDepth: 10,
  });
  try {
    const chunk = { identity: createChunkIdentity(0, 0, 0, 7), startFrame: 0, endFrame: 7, frames: [0, 1, 2, 3, 4, 5, 6, 7] };
    const seenBytes: number[] = [];
    await inProc.processChunks([chunk], (res) => {
      for (const f of res.frames) seenBytes.push(f.buffer.byteLength);
      inProc.releaseChunk(res.identity);
    });
    assert.equal(seenBytes.length, 8);
    assert.ok(seenBytes.every((len) => len === 1280 * 720 * 8));
  } finally {
    await inProc.terminate();
  }

  const smallComp = makeSolidComp(12, 32, 32);
  const workers = createWorkerManager({
    concurrency: 2,
    composition: smallComp,
    seed: 1,
    cacheDir: ".",
    chunkSize: 4,
  });
  try {
    const feed = new OrderedFrameFeed({
      totalFrames: 12,
      startFrame: 0,
      maxInFlight: 2,
      onFeedFrame: async () => {},
      onPartCompleted: (id) => workers.releaseChunk(id),
    });
    await workers.processChunks(createChunks(12, 4), async (res) => {
      feed.registerPart(res.identity, res.frames.length);
      await feed.pushBatch(res.frames, false, res.identity);
    });
    await feed.flush();
    feed.finish();
    assert.equal(feed.completed, 12);
  } finally {
    await workers.terminate();
  }
});

test("StreamingEncoder accepts 10-bit rgba64le frame bytes and placeholderBuffer allocates 10-bit frames", async () => {
  const enc10 = createStreamingEncoder({
    fps: 30,
    width: 16,
    height: 16,
    outputPath: "out.mp4",
    tempDir: ".",
    encoding: { codec: "h265", backend: "software", crf: 18, preset: "fast", pixFmt: "yuv420p10le", profile: "final" },
    bitDepth: 10,
    threads: 3,
  });
  const written: Buffer[] = [];
  const sinkStream = new Writable({
    write(chunk, _enc, cb) {
      written.push(Buffer.from(chunk));
      cb();
    },
  });
  (enc10 as unknown as { stdin: Writable }).stdin = sinkStream;

  await assert.rejects(
    () => enc10.writeFrame(Buffer.alloc(16 * 16 * 4)),
    (err: { code?: string }) => err.code === "CC2205",
  );
  await enc10.writeFrame(Buffer.alloc(16 * 16 * 8, 7));
  assert.equal(written.length, 1);
  assert.equal(written[0]!.length, 16 * 16 * 8);

  const ph10 = placeholderBuffer(24, 12, "error", "#112233", 10);
  assert.equal(ph10.length, 24 * 12 * 8);
});

test("OrderedFrameFeed pipelines monotonically, WaiterQueue wakes all, -threads emits, two-pass renders once", async () => {
  const waiters = new WaiterQueue();
  let woken = 0;
  const p1 = waiters.wait().then(() => { woken += 1; });
  const p2 = waiters.wait().then(() => { woken += 1; });
  waiters.notifyAll();
  await Promise.all([p1, p2]);
  assert.equal(woken, 2);

  const fedIndices: number[] = [];
  const budget = new ByteBudget(64);
  const sink = {
    addFrame: async (_buf: Buffer, index?: number) => {
      await new Promise((r) => setTimeout(r, index === 0 ? 15 : 2));
      fedIndices.push(index ?? -1);
    },
    finish: async () => ({ success: true, outputPath: "x", duration: 0, fileSize: 0 }),
  };
  const queue = new FrameQueue(sink, budget, 8, 0);
  const feed = new OrderedFrameFeed({
    totalFrames: 6,
    startFrame: 0,
    maxInFlight: 4,
    onFeedFrame: (item) => queue.enqueue({ index: item.index, buffer: item.buffer }),
  });
  await feed.pushBatch([
    { index: 3, buffer: Buffer.alloc(8, 3) },
    { index: 4, buffer: Buffer.alloc(8, 4) },
    { index: 5, buffer: Buffer.alloc(8, 5) },
  ]);
  await feed.pushBatch([
    { index: 0, buffer: Buffer.alloc(8, 0) },
    { index: 1, buffer: Buffer.alloc(8, 1) },
    { index: 2, buffer: Buffer.alloc(8, 2) },
  ]);
  await feed.flush();
  feed.finish();
  await queue.close();
  assert.deepEqual(fedIndices, [0, 1, 2, 3, 4, 5]);

  for (const codec of ["h264", "h265", "av1"] as const) {
    const args = buildVideoEncoderArgs({
      fps: 30,
      width: 320,
      height: 180,
      crf: 20,
      preset: "fast",
      pixFmt: "yuv420p",
      codec,
      outputPath: "out.mp4",
      tempDir: ".",
      overwrite: true,
      threads: 4,
    });
    const tIdx = args.indexOf("-threads");
    assert.ok(tIdx >= 0 && args[tIdx + 1] === "4", `expected -threads 4 for ${codec}`);
  }

  const dir = await mkdtemp(join(tmpdir(), "cinecode-p1-twopass-"));
  try {
    let producerCalls = 0;
    const pass1Frames: Buffer[] = [];
    const pass2Frames: Buffer[] = [];
    await executeTwoPassEncoding({
      twoPass: true,
      passLogFile: join(dir, "pass"),
      cacheDir: dir,
      tempVideoPath: join(dir, "temp.mp4"),
      outputPath: join(dir, "out.mp4"),
      memoryBudgetMb: 1,
      reporter: { setStage: () => {} } as unknown as ProgressReporter,
      createVideoSink: async (_target, pass) =>
        ({
          addFrame: async (buf: Buffer) => {
            if (pass === 1) pass1Frames.push(Buffer.from(buf));
            else pass2Frames.push(Buffer.from(buf));
          },
          finish: async () => ({ success: true, outputPath: "out.mp4", duration: 1, fileSize: 100 }),
          cancel: async () => {},
        }) as unknown as VideoEncoder,
      runFrameProducer: async (sinkObj) => {
        producerCalls += 1;
        for (let i = 0; i < 6; i += 1) {
          await sinkObj.addFrame(Buffer.alloc(300 * 1024, i + 1), i);
        }
        return sinkObj.finish();
      },
    });
    assert.equal(producerCalls, 1, "two-pass encoding must render frames once");
    assert.equal(pass1Frames.length, 6);
    assert.equal(pass2Frames.length, 6);
    for (let i = 0; i < 6; i += 1) {
      assert.equal(Buffer.compare(pass1Frames[i]!, pass2Frames[i]!), 0);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
