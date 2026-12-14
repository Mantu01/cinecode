import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { composition, solid, timeline, track } from "../../../dist/esm/core/index.js";
import { computeCanonicalCacheIdentity } from "../../../dist/esm/pipeline/cache-identity.js";
import { objectPath, RenderCache } from "../../../dist/esm/pipeline/cache.js";
import { DEFAULT_CACHE_DIR_LIMIT_BYTES } from "../../../dist/esm/pipeline/cache-prune.js";
import { partitionChunksForRender } from "../../../dist/esm/pipeline/pipeline-chunk-partition.js";
import { createChunkIdentity } from "../../../dist/esm/pipeline/chunk-identity.js";

test("Cache identity misses whenever any key component changes", () => {
  const comp = composition({
    name: "cache-key-test",
    width: 64,
    height: 64,
    fps: 10,
    rootTimeline: timeline([track("bg", [solid("#112233", { duration: 0.4, width: 64, height: 64 })])]),
  });
  const base = {
    composition: comp,
    seed: 1,
    encoding: { codec: "h264", crf: 18 },
    ffmpegChecksum: "ff-1",
    canvasVersion: "1.2.1",
    textRendererMode: "portable",
    plannerFlags: { planner: "direct" },
    assetsHash: "assets-1",
    fonts: ["NotoSans"],
  };
  const hBase = computeCanonicalCacheIdentity(base).identityHash;
  const variants = [
    { ...base, seed: 2 },
    { ...base, encoding: { codec: "h264", crf: 20 } },
    { ...base, ffmpegChecksum: "ff-2" },
    { ...base, canvasVersion: "1.0.11" },
    { ...base, textRendererMode: "system" },
    { ...base, plannerFlags: { planner: "legacy" } },
    { ...base, assetsHash: "assets-2" },
    { ...base, fonts: ["NotoSans", "NotoEmoji"] },
  ];
  for (const variant of variants) {
    assert.notEqual(computeCanonicalCacheIdentity(variant).identityHash, hBase);
  }
});

test("RenderCache writev round-trip, integrity fallback, and GC pruning", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-cache-p17-"));
  try {
    assert.equal(DEFAULT_CACHE_DIR_LIMIT_BYTES, 2 * 1024 * 1024 * 1024);
    const cache = new RenderCache(dir);
    await cache.initialize();

    const f0 = Buffer.alloc(64 * 64 * 4, 11);
    const f1 = Buffer.alloc(64 * 64 * 4, 22);
    await cache.setChunk("comp-a", 0, [{ index: 0, buffer: f0 }, { index: 1, buffer: f1 }]);
    await cache.flushIndexes();

    const loaded = await cache.getChunk("comp-a", 0);
    assert.ok(loaded);
    assert.equal(loaded.length, 2);
    assert.equal(Buffer.compare(loaded[0]!.buffer, f0), 0);
    assert.equal(Buffer.compare(loaded[1]!.buffer, f1), 0);

    // Corrupt object file -> integrity check discards chunk and returns null
    const idxRaw = JSON.parse(await readFile(cache.indexFilePath("comp-a"), "utf8")) as {
      chunks: Record<string, { payloadHash: string }>;
    };
    const objFile = objectPath(dir, idxRaw.chunks["0"]!.payloadHash);
    await writeFile(objFile, Buffer.from("corrupted"));
    const corrupted = await cache.getChunk("comp-a", 0);
    assert.equal(corrupted, null);

    // GC pruning enforces maxSizeBytes
    await cache.setChunk("comp-b", 0, [{ index: 0, buffer: Buffer.alloc(4096, 33) }]);
    await cache.flushIndexes();
    const gc = await cache.garbageCollect({ maxSizeBytes: 1024 });
    assert.ok(gc.bytesReclaimed > 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Opt-in raw frame cache enables resume while default skips raw frame writes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-resume-p17-"));
  try {
    const cache = new RenderCache(dir);
    await cache.initialize();
    const chunks = [
      { identity: createChunkIdentity(0, 0, 0, 1), startFrame: 0, endFrame: 1, frames: [0, 1] },
      { identity: createChunkIdentity(1, 0, 2, 3), startFrame: 2, endFrame: 3, frames: [2, 3] },
    ];

    // Default (noCache: true when cacheFrames is false) renders all chunks without reading/writing disk
    const defaultPart = await partitionChunksForRender({
      chunks,
      renderCache: cache,
      compositionHash: "comp-r",
      noCache: true,
      fresh: false,
      canResume: false,
      resumedFrames: new Set(),
    });
    assert.equal(defaultPart.chunksToRender.length, 2);
    assert.equal((await cache.getStats()).sizeBytes, 0);

    // Opt-in cacheFrames: chunk 0 cached, crash before chunk 1, resume skips chunk 0
    await cache.setChunk("comp-r", 0, [
      { index: 0, buffer: Buffer.alloc(64, 7) },
      { index: 1, buffer: Buffer.alloc(64, 8) },
    ]);
    await cache.flushIndexes();
    const resumedPart = await partitionChunksForRender({
      chunks,
      renderCache: cache,
      compositionHash: "comp-r",
      noCache: false,
      fresh: false,
      canResume: true,
      resumedFrames: new Set([0, 1]),
    });
    assert.equal(resumedPart.reusedByChunk.size, 1);
    assert.equal(resumedPart.chunksToRender.length, 1);
    assert.equal(resumedPart.chunksToRender[0]!.chunkIndex, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
