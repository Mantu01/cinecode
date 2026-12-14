import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Canvas } from "@napi-rs/canvas";
import { preparePipeline } from "../../../dist/esm/pipeline/pipeline-prep.js";
import { renderVideo } from "../../../dist/esm/pipeline/index.js";
import { RenderCache, objectPath } from "../../../dist/esm/pipeline/cache.js";
import { computeCanonicalCacheIdentity } from "../../../dist/esm/pipeline/cache-identity.js";
import { collectTransitiveDependencies } from "../../../dist/esm/pipeline/dependency-fingerprint.js";
import { compressChunkPayload, decompressChunkPayload } from "../../../dist/esm/pipeline/chunk-compression.js";
import { applySharedAssetResponse, createCoordinatorAssetProvider } from "../../../dist/esm/pipeline/shared-assets.js";
import { clearLutCache, getPreloadedLut } from "../../../dist/esm/effects/lut.js";
import { clearSvgSourceCache, hasSvgCached } from "../../../dist/esm/renderer/clip-visual.js";
import { createRenderSession } from "../../../dist/esm/renderer/engine.js";
import { hasImageCached } from "../../../dist/esm/renderer/video-cache.js";
import { PluginRegistry } from "../../../dist/esm/plugin/registry.js";
import { resolveVideoEncoding } from "../../../dist/esm/core/quality.js";
import type { Composition, VisualClip } from "../../../dist/esm/core/types/index.js";
import type { SharedDecodeService } from "../../../dist/esm/media/decode-service.js";

function simpleComp(name = "p4-comp", width = 64, height = 64, duration = 0.6, fps = 10): Composition {
  return {
    name,
    width,
    height,
    fps,
    duration,
    background: "#0f172a",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "v",
          kind: "visual",
          clips: [
            {
              type: "solid",
              color: "#38bdf8",
              width,
              height,
              start: 0,
              duration,
              keyframes: { opacity: [[0, 0.2], [duration, 1]] },
            } as unknown as VisualClip,
          ],
        },
      ],
    },
  };
}

test("transitive dependency changes and inline closures produce deterministic structural hashes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-p4-deps-"));
  try {
    const helperPath = join(dir, "palette-helper.ts");
    const entryPath = join(dir, "main.ts");
    const modClipPath = join(dir, "canvas-effect.ts");
    await writeFile(helperPath, 'export const BG = "#111111";\n');
    await writeFile(modClipPath, "export function draw() {}\n");
    await writeFile(entryPath, 'import { BG } from "./palette-helper.js";\nexport const bg = BG;\n');

    const comp = {
      ...simpleComp(),
      rootTimeline: {
        tracks: [
          {
            name: "v",
            kind: "visual" as const,
            clips: [{ type: "canvas", module: "./canvas-effect.ts", start: 0, duration: 1 } as unknown as VisualClip],
          },
        ],
      },
    };

    const dep1 = await collectTransitiveDependencies({ entryPaths: [entryPath], composition: comp, projectRoot: dir });
    assert.equal(dep1.files.length, 3);

    await writeFile(helperPath, 'export const BG = "#ff0055";\n');
    const dep2 = await collectTransitiveDependencies({ entryPaths: [entryPath], composition: comp, projectRoot: dir });
    assert.notEqual(dep1.dependencyHash, dep2.dependencyHash);

    const prep1 = await preparePipeline(
      {
        composition: simpleComp(),
        outputPath: join(dir, "out.mp4"),
        cacheDir: join(dir, "cache"),
        seed: 1,
        concurrency: 1,
        chunkSize: 2,
        encoding: resolveVideoEncoding({ quality: "preview" }),
        overwrite: true,
        fresh: false,
        noCache: false,
        entryPath,
        projectRoot: dir,
      },
      new PluginRegistry(),
    );
    await writeFile(helperPath, 'export const BG = "#22c55e";\n');
    const prep2 = await preparePipeline(
      {
        composition: simpleComp(),
        outputPath: join(dir, "out.mp4"),
        cacheDir: join(dir, "cache"),
        seed: 1,
        concurrency: 1,
        chunkSize: 2,
        encoding: resolveVideoEncoding({ quality: "preview" }),
        overwrite: true,
        fresh: false,
        noCache: false,
        entryPath,
        projectRoot: dir,
      },
      new PluginRegistry(),
    );
    assert.notEqual(prep1.compositionHash, prep2.compositionHash);

    const fnComp = { width: 64, height: 64, draw: () => 42 };
    const idA = computeCanonicalCacheIdentity({ composition: fnComp, seed: 5 });
    const idB = computeCanonicalCacheIdentity({ composition: fnComp, seed: 5 });
    assert.equal(idA.bypassCache, true);
    assert.equal(idA.diskChunkCacheAllowed, false);
    assert.equal(idA.identityHash, idB.identityHash, "inline closures keep deterministic structural hash for resume");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("compressed chunk payloads shrink repetitive frame bytes and round-trip losslessly", () => {
  const frame0 = Buffer.alloc(64 * 64 * 4, 0x2a);
  const frame1 = Buffer.alloc(64 * 64 * 4, 0x7f);
  const compressed = compressChunkPayload([
    { index: 0, buffer: frame0 },
    { index: 1, buffer: frame1 },
  ]);
  assert.ok(compressed.length < frame0.length + frame1.length, `expected compression (<32KB), got ${compressed.length}`);
  const restored = decompressChunkPayload(compressed);
  assert.equal(restored.length, 2);
  assert.equal(restored[0]!.index, 0);
  assert.equal(restored[1]!.index, 1);
  assert.equal(Buffer.compare(restored[0]!.buffer, frame0), 0);
  assert.equal(Buffer.compare(restored[1]!.buffer, frame1), 0);
});

test("abort mid-render then --resume hits completed chunks and matches clean render output", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-p4-resume-e2e-"));
  try {
    const comp = simpleComp("resume-seq", 32, 32, 0.6, 10);
    const cacheDir = join(dir, "cache");
    const abortCtrl = new AbortController();

    await assert.rejects(
      () =>
        renderVideo({
          composition: comp,
          outputPath: join(dir, "resumed-seq"),
          cacheDir,
          seed: 7,
          concurrency: 1,
          chunkSize: 2,
          format: "png-sequence",
          overwrite: true,
          fresh: false,
          noCache: false,
          cacheFrames: true,
          silent: true,
          signal: abortCtrl.signal,
          onProgress: (ev) => {
            if (ev.type === "chunk" && (ev.completed ?? ev.frame ?? 0) >= 2) {
              abortCtrl.abort();
            }
          },
        }),
      (err: Error & { code?: string }) => err.code === "CC4003",
    );

    const resumed = await renderVideo({
      composition: comp,
      outputPath: join(dir, "resumed-seq"),
      cacheDir,
      seed: 7,
      concurrency: 1,
      chunkSize: 2,
      format: "png-sequence",
      overwrite: true,
      fresh: false,
      noCache: false,
      resume: true,
      silent: true,
    });
    assert.ok(resumed.cacheReuse > 0, `expected resumed chunk reuse > 0, got ${resumed.cacheReuse}`);

    await renderVideo({
      composition: comp,
      outputPath: join(dir, "fresh-seq"),
      cacheDir: join(dir, "cache-fresh"),
      seed: 7,
      concurrency: 1,
      chunkSize: 2,
      format: "png-sequence",
      overwrite: true,
      fresh: true,
      noCache: true,
      silent: true,
    });

    const resumedFiles = (await readdir(join(dir, "resumed-seq"))).sort();
    const freshFiles = (await readdir(join(dir, "fresh-seq"))).sort();
    assert.deepEqual(resumedFiles, freshFiles);
    for (const file of freshFiles) {
      const a = await readFile(join(dir, "resumed-seq", file));
      const b = await readFile(join(dir, "fresh-seq", file));
      assert.equal(Buffer.compare(a, b), 0, `frame ${file} differed after resume`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("RenderCache.invalidate removes unreferenced blobs and LRU touch spares hotter entries", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-p4-invalidate-"));
  try {
    const cache = new RenderCache(dir);
    await cache.initialize();

    const bufA = Buffer.alloc(4096, 1);
    const bufB = Buffer.alloc(4096, 2);
    await cache.setChunk("comp-old", 0, [{ index: 0, buffer: bufA }]);
    await cache.flushIndexes();
    await new Promise((r) => setTimeout(r, 20));
    await cache.setChunk("comp-new", 0, [{ index: 0, buffer: bufB }]);
    await cache.flushIndexes();

    const idxA = JSON.parse(await readFile(cache.indexFilePath("comp-old"), "utf8")) as { chunks: Record<string, { payloadHash: string }> };
    const hashA = idxA.chunks["0"]!.payloadHash;
    assert.equal(existsSync(objectPath(dir, hashA)), true);

    await cache.invalidate("comp-old");
    assert.equal(existsSync(objectPath(dir, hashA)), false, "invalidated composition blob must be unlinked");

    await cache.setChunk("comp-hot", 0, [{ index: 0, buffer: Buffer.alloc(4096, 3) }]);
    await new Promise((r) => setTimeout(r, 20));
    await cache.setChunk("comp-cold", 0, [{ index: 0, buffer: Buffer.alloc(4096, 4) }]);
    await new Promise((r) => setTimeout(r, 20));
    await cache.getChunk("comp-hot", 0);
    await cache.flushIndexes();

    const gc = await cache.garbageCollect({ maxSizeBytes: 5000 });
    assert.ok(gc.bytesReclaimed > 0);
    assert.ok(await cache.getChunk("comp-hot", 0), "recently read comp-hot must survive LRU GC");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("shared coordinator asset channel serves image, svg, and lut keys once to workers", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-p4-shared-"));
  clearLutCache();
  clearSvgSourceCache();
  try {
    const imgPath = join(dir, "tex.png");
    const svgPath = join(dir, "icon.svg");
    const lutPath = join(dir, "grade.cube");
    const c = new Canvas(4, 4);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(0, 0, 4, 4);
    await writeFile(imgPath, await c.encode("png"));
    await writeFile(svgPath, '<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#22c55e"/></svg>');
    await mkdir(dir, { recursive: true });
    await writeFile(
      lutPath,
      [
        "LUT_3D_SIZE 2",
        "0 0 0", "1 0 0", "0 1 0", "1 1 0",
        "0 0 1", "1 0 1", "0 1 1", "1 1 1",
      ].join("\n"),
    );

    const provider = createCoordinatorAssetProvider({} as SharedDecodeService);
    const items = await provider.batch([`image:${imgPath}`, `svg:${svgPath}`, `lut:${lutPath}`]);
    assert.equal(items.size, 3);

    const workerSession = createRenderSession("worker-shared-test");
    try {
      for (const [key, item] of items) {
        const applied = applySharedAssetResponse(
          key,
          { type: "cache-response", key, hit: true, data: item.data, width: item.width, height: item.height, format: item.format, meta: item.meta },
          workerSession,
        );
        assert.equal(applied, true, key);
      }
      assert.equal(hasImageCached(imgPath, workerSession), true);
      assert.equal(hasSvgCached(svgPath), true);
      assert.ok(getPreloadedLut(lutPath));
    } finally {
      workerSession.dispose();
    }
  } finally {
    clearLutCache();
    clearSvgSourceCache();
    await rm(dir, { recursive: true, force: true });
  }
});
