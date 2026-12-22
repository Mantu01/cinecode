import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Canvas } from "@napi-rs/canvas";
import { createConversion } from "../../../dist/esm/core/time/index.js";
import { Path2D, PathOp } from "../../../dist/esm/render/index.js";
import { drawCanvasClip } from "../../../dist/esm/renderer/clip-canvas.js";
import { createChunks, createWorkerManager } from "../../../dist/esm/pipeline/workers.js";
import type { CanvasClip, CanvasDrawContext, Composition } from "../../../dist/esm/core/types/index.js";
import type { RenderContext } from "../../../dist/esm/renderer/engine-types.js";

test("Path2D and PathOp are exported from cinecode/render", () => {
  assert.equal(typeof Path2D, "function");
  assert.equal(PathOp.Union, 2);
  assert.equal(PathOp.Difference, 0);
});

test("drawCanvasClip supplies exact rational time, resolves params keyframes, and wraps errors with CC3105", async () => {
  let seen: CanvasDrawContext | undefined;
  const clip = {
    type: "canvas",
    id: "hero-canvas",
    start: 0,
    duration: 2,
    params: { radius: 10, label: "idle" },
    keyframes: { "params.radius": [{ atFrames: 0, value: 10 }, { atFrames: 10, value: 50 }] },
    draw(c: CanvasDrawContext) { seen = c; },
  } as unknown as CanvasClip;

  const canvas = new Canvas(64, 64);
  const ctx = canvas.getContext("2d");
  const conversion = createConversion(29.97);
  const renderCtx = {
    width: 64,
    height: 64,
    frame: 5.5,
    time: 0,
    conversion,
  } as unknown as RenderContext;

  await drawCanvasClip(ctx, clip, { x: 0, y: 0, width: 64, height: 64 }, {}, renderCtx, 7);
  assert.ok(seen);
  assert.equal(seen!.frameIndex, 5);
  assert.equal(seen!.fpsNum, 30000);
  assert.equal(seen!.fpsDen, 1001);
  assert.ok(Math.abs(seen!.time - (5.5 * 1001) / 30000) < 1e-12);
  assert.equal((seen!.params as { radius: number }).radius, 32);

  const failing = {
    type: "canvas",
    id: "bad-clip",
    start: 0,
    duration: 1,
    draw() { throw new Error("boom"); },
  } as unknown as CanvasClip;
  await assert.rejects(
    () => drawCanvasClip(ctx, failing, { x: 0, y: 0, width: 64, height: 64 }, {}, renderCtx, 0),
    (err: unknown) => (err as { code?: string; message?: string }).code === "CC3105" && (err as Error).message.includes("bad-clip"),
  );
});

test("serializable canvas clip module renders byte-identically across worker concurrency 1 and 2", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-canvas-worker-"));
  const modPath = join(dir, "draw-box.mjs");
  await writeFile(
    modPath,
    `export function drawBox({ ctx, width, height, frameIndex, params }) {
      const shade = Math.min(255, (frameIndex * 30 + (params?.offset ?? 0)) | 0);
      ctx.fillStyle = "rgb(" + shade + ", 80, 160)";
      ctx.fillRect(0, 0, width, height);
    }\n`,
    "utf8",
  );
  const comp: Composition = {
    name: "canvas-worker-comp",
    width: 32,
    height: 32,
    fps: 30,
    duration: 4 / 30,
    background: "#000000",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [{
        name: "visual",
        kind: "visual",
        clips: [{
          type: "canvas",
          id: "worker-box",
          start: 0,
          duration: 4 / 30,
          width: 32,
          height: 32,
          module: modPath,
          exportName: "drawBox",
          params: { offset: 15 },
        } as unknown as CanvasClip],
      }],
    },
  };
  const m1 = createWorkerManager({ concurrency: 1, composition: comp, seed: 7, cacheDir: join(dir, "c1") });
  const m2 = createWorkerManager({ concurrency: 2, composition: comp, seed: 7, cacheDir: join(dir, "c2") });
  try {
    const r1 = await m1.processChunks(createChunks(4, 2));
    const r2 = await m2.processChunks(createChunks(4, 2));
    assert.equal(m1.getStats().failures, 0);
    assert.equal(m2.getStats().failures, 0);
    const f1 = r1.flatMap((c) => c.frames).sort((a, b) => a.index - b.index);
    const f2 = r2.flatMap((c) => c.frames).sort((a, b) => a.index - b.index);
    assert.equal(f1.length, 4);
    assert.equal(f2.length, 4);
    for (let i = 0; i < 4; i += 1) {
      assert.ok(f1[i]!.buffer.length > 0);
      assert.deepEqual(f1[i]!.buffer, f2[i]!.buffer);
    }
  } finally {
    await m1.terminate();
    await m2.terminate();
    await rm(dir, { recursive: true, force: true });
  }
});
