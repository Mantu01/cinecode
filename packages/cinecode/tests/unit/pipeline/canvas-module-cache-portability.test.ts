import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { canvasClip, celClip, composition, group, solid, svgClip, timeline, track } from "../../../dist/esm/core/index.js";
import { resolveVideoEncoding } from "../../../dist/esm/core/quality.js";
import { PluginRegistry } from "../../../dist/esm/plugin/registry.js";
import { createRenderSession, renderFrame } from "../../../dist/esm/renderer/engine.js";
import { probeGpuAdapters, resetGpuProbeCache } from "../../../dist/esm/renderer/gpu-probe.js";
import { getCachedColorLut, clearColorLutCache } from "../../../dist/esm/renderer/color/lut-cache.js";
import { VoiceCache } from "../../../dist/esm/tts/voice-cache.js";
import { containsPath, isPathInside, normalizeSeparators, toNormalizedFileUrl } from "../../../dist/esm/shared/path-guard.js";
import { RenderCache, SHARD_BUCKET_SIZE, objectPath } from "../../../dist/esm/pipeline/cache.js";
import { computeCanonicalCacheIdentity } from "../../../dist/esm/pipeline/cache-identity.js";
import { collectFrameCacheGarbage } from "../../../dist/esm/pipeline/cache-gc.js";
import { GlobalCacheService, getGlobalCacheService, setGlobalCacheService } from "../../../dist/esm/pipeline/global-cache.js";
import { preparePipeline } from "../../../dist/esm/pipeline/pipeline-prep.js";
import { createResourcePlan } from "../../../dist/esm/pipeline/resource-planner.js";
import { scheduleResources } from "../../../dist/esm/pipeline/scheduler.js";

test("module-backed canvas compositions enable disk caching across runs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-p9-proc-"));
  try {
    await mkdir(join(dir, "src"), { recursive: true });
    const entryPath = join(dir, "src", "main.ts");
    const modPath = join(dir, "src", "wave.ts");
    await writeFile(modPath, "export function drawWave({ ctx }: { ctx: { fillRect: (x: number, y: number, w: number, h: number) => void } }) { ctx.fillRect(0, 0, 10, 10); }\n");
    await writeFile(entryPath, 'import { drawWave } from "./wave.js";\nexport default drawWave;\n');

    const comp = composition({
      name: "proc-comp",
      width: 64,
      height: 64,
      fps: 24,
      rootTimeline: timeline([
        track("v", [
          canvasClip({
            start: 0,
            duration: 1,
            width: 64,
            height: 64,
            module: modPath,
            draw: ({ ctx }) => {
              ctx.fillStyle = "#38bdf8";
              ctx.fillRect(0, 0, 64, 64);
            },
          }),
        ]),
      ]),
    });

    const prep = await preparePipeline(
      {
        composition: comp,
        outputPath: join(dir, "out.mp4"),
        cacheDir: join(dir, "cache"),
        seed: 7,
        concurrency: 2,
        chunkSize: 4,
        encoding: resolveVideoEncoding({ quality: "preview" }),
        overwrite: true,
        fresh: false,
        noCache: false,
        entryPath,
        projectRoot: dir,
      },
      new PluginRegistry(),
    );

    assert.equal(prep.canonicalCache.bypassCache, false);
    assert.equal(prep.diskChunkCacheAllowed, true);
    assert.equal(prep.noCache, false);

    // Ephemeral non-module raw closure still opts out of disk cache.
    const rawId = computeCanonicalCacheIdentity({ composition: { width: 32, height: 32, draw: () => 1 }, seed: 1 });
    assert.equal(rawId.bypassCache, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("held frames (on 2s/3s), cel holds, svg, and static groups reuse cached tiles cleanly", async () => {
  let canvasDrawCalls = 0;
  const heldCanvas = canvasClip({
    id: "held-canvas",
    start: 0,
    duration: 1,
    width: 64,
    height: 64,
    holdFrames: 3,
    draw: ({ ctx, frame }) => {
      canvasDrawCalls += 1;
      ctx.fillStyle = frame % 2 === 0 ? "#f43f5e" : "#22c55e";
      ctx.fillRect(0, 0, 64, 64);
    },
  });
  const heldCel = celClip({
    id: "held-cel",
    start: 0,
    duration: 1,
    width: 32,
    height: 32,
    holdFrames: 2,
    frames: [
      solid("#111111", { start: 0, duration: 1, width: 32, height: 32 }),
      solid("#eeeeee", { start: 0, duration: 1, width: 32, height: 32 }),
    ],
  });
  const staticSvg = svgClip({
    id: "badge-svg",
    start: 0,
    duration: 1,
    width: 24,
    height: 24,
    content: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="#3b82f6"/></svg>',
  });
  const staticGrp = group([solid("#0ea5e9", { start: 0, duration: 1, width: 16, height: 16 })], {
    id: "static-group",
    start: 0,
    duration: 1,
  });

  const comp = composition({
    name: "held-cache",
    width: 64,
    height: 64,
    fps: 12,
    duration: 1,
    rootTimeline: timeline([
      track("v-canvas", [heldCanvas]),
      track("v-cel", [heldCel]),
      track("v-svg", [staticSvg]),
      track("v-grp", [staticGrp]),
    ]),
  });

  const session = createRenderSession();
  try {
    let surfaceReusedCount = 0;
    for (let f = 0; f < 6; f += 1) {
      const res = await renderFrame(comp, f, 1, { session });
      if (res.reused) surfaceReusedCount += 1;
    }
    assert.ok(canvasDrawCalls <= 2, `expected held frames 0..5 (holdFrames=3) to rasterize <=2 times, got ${canvasDrawCalls}`);
    assert.ok(surfaceReusedCount >= 2, `expected consecutive held frames to reuse frame surface, got ${surfaceReusedCount}`);
  } finally {
    session.dispose();
  }
});

test("sharded RenderCache stores compressed blobs across bucket files and enforces GlobalCacheService budget", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-p9-shards-"));
  const prevService = getGlobalCacheService();
  try {
    const cacheDir = join(dir, "cache");
    const globalSvc = new GlobalCacheService(128 * 1024, {}, 256 * 1024);
    setGlobalCacheService(globalSvc);

    const cache = new RenderCache(cacheDir);
    await cache.initialize();

    const framePayload = Buffer.alloc(4096, 0x33);
    for (const f of [0, 1, SHARD_BUCKET_SIZE, SHARD_BUCKET_SIZE + 5]) {
      const key = cache.frameKey("comp-sharded", f, 1);
      await cache.setFrame("comp-sharded", f, key, framePayload);
    }
    await cache.flushIndexes();

    const shardDir = join(cacheDir, "shards", "comp-sharded");
    const shardFiles = (await readdir(shardDir)).sort();
    assert.deepEqual(shardFiles, ["0.json", "1.json"]);

    const loaded = await cache.getFrame("comp-sharded", SHARD_BUCKET_SIZE + 5);
    assert.ok(loaded);
    assert.equal(Buffer.compare(loaded, framePayload), 0);

    // Raw blob should be smaller than 4KB uncompressed due to deflate level 1.
    const shardData = JSON.parse(await readFile(join(shardDir, "1.json"), "utf8")) as {
      frames: Record<string, { hash: string }>;
    };
    const objFile = objectPath(cacheDir, shardData.frames[String(SHARD_BUCKET_SIZE + 5)]!.hash);
    const compressedDisk = await readFile(objFile);
    assert.ok(compressedDisk.length < framePayload.length, `expected compressed frame blob <4KB, got ${compressedDisk.length}`);

    // GC scans shard buckets and retains valid referenced blobs.
    const gcRes = await collectFrameCacheGarbage({ cacheDir, maxSizeBytes: 1024 * 1024, deleteOrphans: true });
    assert.equal(gcRes.removedOrphans, 0, "GC must recognize blobs referenced from shard files");

    // Register VoiceCache & LUT cache under GlobalCacheService budgets.
    const voices = new VoiceCache(join(cacheDir, "tts"));
    await voices.set("v-test", Buffer.alloc(16 * 1024, 9));
    getCachedColorLut("srgb", "rec709", "srgb", "bt709", true);
    assert.ok((await globalSvc.diskStats()).totalDiskBytes > 0);
    assert.ok(globalSvc.stats().totalBytes > 0);

    const enforced = await globalSvc.enforceDiskBudget(1024);
    assert.ok(enforced.afterBytes <= 1024, `expected disk cache <=1024B after eviction, got ${enforced.afterBytes}`);
    clearColorLutCache();
  } finally {
    setGlobalCacheService(prevService);
    await rm(dir, { recursive: true, force: true });
  }
});

test("GPU probe memoizes per session, CPU/Skia scheduler respects core limits, and path-guard normalizes cross-platform paths", async () => {
  resetGpuProbeCache();
  const first = await probeGpuAdapters();
  const second = await probeGpuAdapters();
  assert.equal(second.cached, true);
  assert.equal(second.driverIdentity, first.driverIdentity);

  const lowPowerSchedule = scheduleResources({ cores: 2, memoryBudgetBytes: 512 * 1024 * 1024, perWorkerPeakBytes: 16 * 1024 * 1024 });
  assert.ok(
    lowPowerSchedule.workers * lowPowerSchedule.skiaThreads + lowPowerSchedule.encoderThreads <= 2,
    "workers*skia + encoder must stay within 2-core budget",
  );
  const plan = createResourcePlan({ width: 320, height: 180, frameCount: 40, cpuCount: 4, memoryBudgetMb: 256 });
  assert.ok(plan.skiaThreads >= 1);
  assert.ok(plan.workerCount * plan.skiaThreads + plan.encoderThreads <= 4);

  assert.equal(normalizeSeparators("C:\\proj\\src\\main.ts"), "C:/proj/src/main.ts");
  assert.ok(toNormalizedFileUrl(join(tmpdir(), "a.ts")).startsWith("file:///"));
  assert.equal(isPathInside(tmpdir(), join(tmpdir(), "sub", "f.ts")), true);
  assert.equal(containsPath(tmpdir(), tmpdir()), false);
  assert.equal(existsSync(join(tmpdir())), true);
});
