import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { MessagePort } from "node:worker_threads";
import { Canvas } from "@napi-rs/canvas";
import type { Composition, VisualClip } from "../../../dist/esm/core/types/index.js";
import { createMediaCache } from "../../../dist/esm/media/cache.js";
import {
  createSession,
  hasVideoFrameCached,
} from "../../../dist/esm/renderer/engine.js";
import { ByteBoundedCache } from "../../../dist/esm/renderer/pool.js";
import { CATEGORY_QUOTA_RATIOS, ProcessCacheRegistry } from "../../../dist/esm/renderer/cache-registry.js";
import { GlobalCacheService } from "../../../dist/esm/pipeline/global-cache.js";
import {
  disableWorkerLocalDecode,
  disposeRemoteCacheClient,
  fetchRemoteFrames,
  resetWorkerLocalDecode,
} from "../../../dist/esm/pipeline/worker-remote-frames.js";
import { PreviewEngine } from "../../../dist/esm/renderer/preview-engine.js";
import { drawSolidOrShapeClip } from "../../../dist/esm/renderer/clip-shapes.js";
import { resolveSkyboxTexture } from "../../../dist/esm/renderer/clip-3d.js";
import { clearMultiCameraCache } from "../../../dist/esm/renderer/multi-camera.js";
import { createDefaultTransform } from "../../../dist/esm/renderer/shapes/index.js";
import { getAnalysisBuffer } from "../../../dist/esm/audio/visualizer.js";

class FakeWorkerPort extends EventEmitter {
  private readonly responder: (msg: unknown) => unknown;
  constructor(responder: (msg: unknown) => unknown) {
    super();
    this.responder = responder;
  }
  postMessage(msg: unknown): void {
    queueMicrotask(() => {
      const reply = this.responder(msg);
      if (reply !== undefined) this.emit("message", reply);
    });
  }
}

test("worker-remote-frames populates workerSession.mediaCache and caches decoded frames on workerSession", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-remote-"));
  try {
    const videoFile = join(dir, "sample.mp4");
    await writeFile(videoFile, "stub-video");
    const mediaCache = createMediaCache(join(dir, "media"));
    await mediaCache.initialize();
    await mediaCache.setMetadata(videoFile, {
      duration: 1,
      width: 4,
      height: 4,
      fps: 30,
      hasAudio: false,
    });

    const workerSession = createSession({ id: "worker-test", mediaCache });
    await disableWorkerLocalDecode(workerSession);
    assert.equal(workerSession.disableLocalVideoDecode, true);
    assert.equal(hasVideoFrameCached(videoFile, 0, workerSession), false);

    const frameBytes = Buffer.alloc(4 * 4 * 4, 200);
    const port = new FakeWorkerPort((msg) => {
      const req = msg as { type: string; id: number; keys: string[] };
      if (req.type !== "cache-batch-request") return undefined;
      return {
        type: "cache-batch-response",
        id: req.id,
        items: req.keys.map((key) => ({
          type: "cache-response",
          key,
          hit: true,
          data: frameBytes,
          width: 4,
          height: 4,
          format: "rgba",
        })),
      };
    });

    const comp: Composition = {
      name: "remote-frame-comp",
      width: 4,
      height: 4,
      fps: 30,
      duration: 1,
      background: "#000000",
      audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
      rootTimeline: {
        tracks: [
          {
            name: "v",
            kind: "visual",
            clips: [{ type: "video", src: videoFile, start: 0, duration: 1 } as VisualClip],
          },
        ],
      },
    };

    const hits = await fetchRemoteFrames(port as unknown as MessagePort, comp, [0], workerSession);
    assert.equal(hits, 0);
    assert.equal(hasVideoFrameCached(videoFile, 0, workerSession), true);
    assert.equal(hasVideoFrameCached(videoFile, 0), false, "fallbackSession must remain isolated");

    disposeRemoteCacheClient(port as unknown as MessagePort);
    resetWorkerLocalDecode(workerSession);
    workerSession.dispose();

    const previewSession = createSession({ id: "preview-explicit", mediaCache });
    const preview = new PreviewEngine(comp, { session: previewSession, scale: 0.5 });
    preview.dispose();
    assert.equal(previewSession.isDisposed, false, "caller-owned session must not be disposed by PreviewEngine");
    previewSession.dispose();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("missing session or mediaCache throws explicit errors instead of falling back silently", async () => {
  await assert.rejects(
    () =>
      drawSolidOrShapeClip(
        new Canvas(4, 4).getContext("2d"),
        { type: "solid", color: { type: "image", src: "a.png" }, start: 0, duration: 1 } as unknown as VisualClip,
        { x: 0, y: 0, width: 4, height: 4 },
        { opacity: 1, blendMode: "source-over", transform: createDefaultTransform() },
      ),
    /RenderSession is required/i,
  );
  assert.throws(
    () =>
      resolveSkyboxTexture({
        name: "sky",
        width: 8,
        height: 8,
        fps: 30,
        skybox: { type: "procedural" },
        audio: {},
        rootTimeline: { tracks: [] },
      } as unknown as Composition),
    /RenderSession is required/i,
  );
  await assert.rejects(() => getAnalysisBuffer("clip.wav", null), /explicit MediaCache/i);
});

test("ByteBoundedCache overwrite preserves new value and ProcessCacheRegistry enforces normalized quotas", () => {
  const globalSvc = new GlobalCacheService(1024);
  const evicted: string[] = [];
  const cache = new ByteBoundedCache<string, Buffer>(
    "test:images",
    512,
    (b) => b.byteLength,
    (key, val) => evicted.push(`${key}:${val.byteLength}`),
    globalSvc,
  );

  const first = Buffer.alloc(100, 1);
  const second = Buffer.alloc(180, 2);
  cache.set("hero", first);
  assert.equal(cache.has("hero"), true);
  assert.equal(cache.byteSize, 100);
  assert.equal(globalSvc.totalBytes, 100);

  cache.set("hero", second);
  assert.equal(cache.has("hero"), true, "overwriting existing key must preserve replacement");
  assert.equal(cache.get("hero"), second);
  assert.equal(cache.byteSize, 180);
  assert.equal(globalSvc.totalBytes, 180);
  assert.deepEqual(evicted, ["hero:100"]);

  const ratioSum = Object.values(CATEGORY_QUOTA_RATIOS).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(ratioSum - 1) < 1e-9, `quota ratios must sum to 1.00, got ${ratioSum}`);

  const registry = new ProcessCacheRegistry(100_000);
  const svc = registry.getService();
  for (let i = 0; i < 6; i += 1) {
    svc.set("video-frames", `f${i}`, Buffer.alloc(10_000), 10_000);
  }
  const stats = registry.getStats();
  assert.ok((stats.partitions["video-frames"]?.bytes ?? 0) <= 30_000, "video-frames capped at 30% quota");

  registry.registerSessionEntry("active-job", "general", "g1");
  svc.set("general", "g1", Buffer.alloc(100), 100);
  registry.configureBudget(500_000);
  assert.equal(registry.getService(), svc, "must not swap GlobalCacheService while active session holds entries");
  registry.releaseSession("active-job");
});

test("RenderSession disposal isolates model3dRendererCache across concurrent sessions", () => {
  const sessionA = createSession("job-a");
  const sessionB = createSession("job-b");
  let disposedA = 0;
  let disposedB = 0;
  let disposedBModel = 0;
  sessionA.model3dRendererCache.set("multicamera:m1", { dispose: () => { disposedA += 1; } } as never);
  sessionB.model3dRendererCache.set("multicamera:m1", { dispose: () => { disposedB += 1; } } as never);
  sessionB.model3dRendererCache.set("model3d:m1", { dispose: () => { disposedBModel += 1; } } as never);

  sessionA.dispose();
  assert.equal(disposedA, 1);
  assert.equal(disposedB, 0);
  assert.equal(sessionB.model3dRendererCache.size, 2);

  clearMultiCameraCache(sessionB);
  assert.equal(disposedB, 1);
  assert.equal(disposedBModel, 0);
  sessionB.dispose();
  assert.equal(disposedBModel, 1);
});
