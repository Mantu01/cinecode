import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { composition, canvasClip, solid, timeline, track } from "../../../dist/esm/core/index.js";
import { compositionConversion } from "../../../dist/esm/core/time/index.js";
import { resolveVideoEncoding } from "../../../dist/esm/core/quality.js";
import { takeDegradations } from "../../../dist/esm/errors/degradations.js";
import { MediaCache } from "../../../dist/esm/media/cache.js";
import { PluginRegistry } from "../../../dist/esm/plugin/registry.js";
import { RenderCache } from "../../../dist/esm/pipeline/cache.js";
import { computeCanonicalCacheIdentity } from "../../../dist/esm/pipeline/cache-identity.js";
import { collectFrameCacheGarbage } from "../../../dist/esm/pipeline/cache-gc.js";
import { collectTransitiveDependencies, clearDependencyDigestCache } from "../../../dist/esm/pipeline/dependency-fingerprint.js";
import { preparePipeline } from "../../../dist/esm/pipeline/pipeline-prep.js";
import { createRenderSession } from "../../../dist/esm/renderer/engine.js";
import { computeAssetHash, ensureStaticCacheAsset } from "../../../dist/esm/renderer/static-cache.js";
import {
  extractVideoFrameCanvas,
  getVideoMetadata,
  rememberVideoFrame,
} from "../../../dist/esm/renderer/video-cache.js";

async function collectFileMtimes(root: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const walk = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        const info = await stat(full);
        out.set(full, info.mtimeMs);
      }
    }
  };
  await walk(root);
  return out;
}

test("RenderCache read hits perform zero disk writes even when flushIndexes runs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-p3-zerowrite-"));
  try {
    const cache = new RenderCache(dir);
    await cache.initialize();
    const frameBuf = Buffer.alloc(64 * 64 * 4, 0x3a);
    await cache.setChunk("comp-hit", 0, [{ index: 0, buffer: frameBuf }]);
    await cache.setFrame("comp-hit", 1, "frame-1-hash", frameBuf);
    await cache.flushIndexes();

    const beforeMtimes = await collectFileMtimes(dir);
    await new Promise((r) => setTimeout(r, 30));

    const chunkHit = await cache.getChunk("comp-hit", 0);
    const frameHit = await cache.getFrame("comp-hit", 1);
    assert.ok(chunkHit && chunkHit.length === 1);
    assert.ok(frameHit && frameHit.length === frameBuf.length);

    await cache.flushIndexes();
    const afterReadMtimes = await collectFileMtimes(dir);
    assert.equal(afterReadMtimes.size, beforeMtimes.size, "cache read hits must not create index/shard files");
    for (const [path, mtime] of beforeMtimes) {
      assert.equal(afterReadMtimes.get(path), mtime, `file mutated on pure read hit: ${path}`);
    }

    await cache.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ensureStaticCacheAsset and computeAssetHash fingerprint multi-MB assets asynchronously without readFileSync stall", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-p3-stat-hash-"));
  try {
    const bigFile = join(dir, "big.bin");
    writeFileSync(bigFile, Buffer.alloc(4 * 1024 * 1024, 0x55));
    const session = createRenderSession("p3-asset-hash");
    const clip = { type: "image", src: bigFile, start: 0, duration: 1 } as never;

    const [h1, h2] = await Promise.all([
      ensureStaticCacheAsset(clip, { session } as never),
      ensureStaticCacheAsset(clip, { session } as never),
    ]);
    assert.equal(h1, h2);
    assert.ok(h1.startsWith("stat:4194304:"), `expected fast stat fingerprint, got ${h1}`);
    assert.equal(computeAssetHash(clip, { session } as never), h1);

    const strictSha = await ensureStaticCacheAsset(clip, { session } as never, true);
    assert.equal(strictSha.length, 64);
    assert.equal(computeAssetHash(clip, { session } as never), strictSha);
    session.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("video-cache handles null MediaCache safely and records CC5101 degradation without stale timestamp fallback", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-p3-vidcache-"));
  takeDegradations();
  const session = createRenderSession("p3-video-null");
  try {
    const vidPath = join(dir, "sample.mp4");
    writeFileSync(vidPath, Buffer.from("not-a-real-video-but-nonempty"));

    const nullMeta = await getVideoMetadata(vidPath, null, dir);
    assert.equal(nullMeta, null);

    session.mediaCache = null;
    await assert.rejects(
      () =>
        extractVideoFrameCanvas(
          vidPath,
          {
            composition: composition({
              name: "v",
              width: 32,
              height: 32,
              fps: 30,
              rootTimeline: timeline([track("v", [solid("#000", { duration: 1 })])]),
            }),
            conversion: compositionConversion({ name: "v", width: 32, height: 32, fps: 30, duration: 1, background: "#000000", audio: {}, rootTimeline: timeline([track("v", [])]) }),
            frame: 10,
            time: 10 / 30,
            seed: 0,
            width: 32,
            height: 32,
            background: "#000000",
            flatten: true,
            session,
          },
          { start: 0 },
        ),
      (err: { code?: string }) => err?.code === "CC2003",
    );

    const mcache = new MediaCache(join(dir, "mcache"));
    await mcache.initialize();
    await mcache.setMetadata(vidPath, { duration: 2, width: 16, height: 16, fps: 30, hasAudio: false });
    session.mediaCache = mcache;
    rememberVideoFrame(vidPath, 0, { buffer: Buffer.alloc(16 * 16 * 4, 255), width: 16, height: 16, format: "rgba" }, session);

    await assert.rejects(
      () =>
        extractVideoFrameCanvas(
          vidPath,
          {
            composition: composition({
              name: "v",
              width: 16,
              height: 16,
              fps: 30,
              rootTimeline: timeline([track("v", [solid("#000", { duration: 2 })])]),
            }),
            conversion: compositionConversion({ name: "v", width: 16, height: 16, fps: 30, duration: 2, background: "#000000", audio: {}, rootTimeline: timeline([track("v", [])]) }),
            frame: 15,
            time: 0.5,
            seed: 0,
            width: 16,
            height: 16,
            background: "#000000",
            flatten: true,
            session,
          },
          { start: 0 },
        ),
      (err: { code?: string }) => err?.code === "CC4001",
    );

    const degs = takeDegradations();
    assert.ok(degs.some((d) => d.code === "CC5101"), "seek/decode miss must emit CC5101 instead of stale fallback");
  } finally {
    session.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("MediaCache compresses frames inside sharded dirs and cacheGc prunes cacheDir/media", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-p3-mediacache-"));
  try {
    const cacheDir = join(dir, ".cinecode", "cache");
    const mediaCacheDir = join(cacheDir, "media");
    const src = join(dir, "synthetic.mp4");
    writeFileSync(src, Buffer.from("synthetic-src-v1"));

    const mcache = new MediaCache(mediaCacheDir, 64, 512 * 1024 * 1024);
    await mcache.initialize();

    const rawBytes = 256 * 256 * 4;
    const syntheticFrame = Buffer.alloc(rawBytes, 0x22);
    await mcache.setFrame(src, 0, syntheticFrame, { width: 256, height: 256, pixFmt: "rgba" });

    assert.ok(mcache.getStats().frameBytes < rawBytes * 0.5, `expected >50% compression, got ${mcache.getStats().frameBytes}/${rawBytes}`);
    const decoded = await mcache.getFrame(src, 0, { width: 256, height: 256, pixFmt: "rgba" });
    assert.ok(decoded && Buffer.compare(decoded, syntheticFrame) === 0);

    const shardSubdirs = (await readdir(join(mediaCacheDir, "frames"), { withFileTypes: true })).filter((d) => d.isDirectory());
    assert.ok(shardSubdirs.length >= 1 && shardSubdirs[0]!.name.length === 2, "expected 2-hex-char frame shard subdir");

    await mcache.setFrame(src, 1, Buffer.alloc(rawBytes, 0x44), { width: 256, height: 256, pixFmt: "rgba" });
    const gcRes = await collectFrameCacheGarbage({ cacheDir, maxSizeBytes: 512 });
    assert.ok(gcRes.removedObjects >= 1, "cacheGc must prune sibling cacheDir/media files under quota");
    assert.equal(statSync(dir).isDirectory(), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("comment edits and ffmpegChecksum changes retain frameIdentityHash while programmatic compositions allow caching", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-p3-keys-"));
  clearDependencyDigestCache();
  try {
    mkdirSync(join(dir, "src"), { recursive: true });
    const mainFile = join(dir, "src", "main.ts");
    writeFileSync(mainFile, "export const color = '#112233';\n");
    const dep1 = await collectTransitiveDependencies({ entryPaths: [mainFile], projectRoot: dir });

    writeFileSync(mainFile, "// header comment added\n/* multi-line\n * block comment */\nexport const color = '#112233';\n");
    const dep2 = await collectTransitiveDependencies({ entryPaths: [mainFile], projectRoot: dir });
    assert.equal(dep1.dependencyHash, dep2.dependencyHash, "comments must not invalidate TS/JS dependency digest");

    const progComp = composition({
      name: "programmatic-draw",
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
            draw: ({ ctx }) => {
              ctx.fillStyle = "#38bdf8";
              ctx.fillRect(0, 0, 64, 64);
            },
          }),
        ]),
      ]),
    });

    const id1 = computeCanonicalCacheIdentity({
      composition: progComp,
      seed: 1,
      ffmpegChecksum: "ffmpeg-6.0",
      dependencyHash: dep1.dependencyHash,
      encoding: resolveVideoEncoding({ quality: "preview" }),
    });
    const id2 = computeCanonicalCacheIdentity({
      composition: progComp,
      seed: 1,
      ffmpegChecksum: "ffmpeg-7.1",
      dependencyHash: dep2.dependencyHash,
      encoding: resolveVideoEncoding({ quality: "final" }),
    });
    assert.equal(id1.bypassCache, false, "programmatic composition() must allow disk caching without CC4008");
    assert.equal(id1.frameIdentityHash, id2.frameIdentityHash, "ffmpeg/encoding upgrade must preserve frame cache key");
    assert.notEqual(id1.identityHash, id2.identityHash, "encoded container identity still tracks ffmpegChecksum/encoding");

    const prep = await preparePipeline(
      {
        composition: progComp,
        outputPath: join(dir, "out.mp4"),
        cacheDir: join(dir, "cache"),
        seed: 1,
        concurrency: 1,
        chunkSize: 2,
        encoding: resolveVideoEncoding({ quality: "preview" }),
        overwrite: true,
        fresh: false,
        noCache: false,
        entryPath: mainFile,
        projectRoot: dir,
      },
      new PluginRegistry(),
    );
    assert.equal(prep.compositionHash, prep.canonicalCache.frameIdentityHash);
  } finally {
    clearDependencyDigestCache();
    rmSync(dir, { recursive: true, force: true });
  }
});
