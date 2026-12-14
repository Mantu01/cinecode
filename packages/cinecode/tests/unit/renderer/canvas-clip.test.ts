import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { canvas, compose, gradient } from "../../../dist/esm/authoring/index.js";
import { createProjectResolver } from "../../../dist/esm/cli/resolve/project-resolver.js";
import { canvasClip, composition, timeline, track } from "../../../dist/esm/core/index.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";
import { createChunkIdentity } from "../../../dist/esm/pipeline/chunk-identity.js";
import { ByteBudget } from "../../../dist/esm/pipeline/memory.js";
import { createWorkerManager } from "../../../dist/esm/pipeline/workers.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";

test("canvas() renders deterministically across frames for compose() and canvasClip()", async () => {
  const air = compose(
    { name: "canvas-air", size: [128, 72], fps: 10 },
    [
      canvas(
        ({ ctx, width, height, progress, seed }) => {
          ctx.fillStyle = "#111827";
          ctx.fillRect(0, 0, width, height);
          ctx.fillStyle = seed % 2 === 0 ? "#22d3ee" : "#f43f5e";
          ctx.fillRect(Math.round(progress * (width - 20)), 20, 20, 32);
        },
        { width: 128, height: 72, seed: 42 },
      ).for(1),
    ],
  );
  const compA = compileAir(air);
  const f0Run1 = await renderFrame(compA, 0, 42);
  const buf0a = f0Run1.canvas.toBuffer("image/png");
  const f0Run2 = await renderFrame(compA, 0, 42);
  const buf0b = f0Run2.canvas.toBuffer("image/png");
  const f5Run1 = await renderFrame(compA, 5, 42);
  const buf5 = f5Run1.canvas.toBuffer("image/png");
  assert.ok(buf0a.length > 0);
  assert.equal(Buffer.compare(buf0a, buf0b), 0, "identical frame + seed must be byte-identical");
  assert.notEqual(Buffer.compare(buf0a, buf5), 0, "animated progress must alter pixels across frames");

  const direct = composition({
    name: "direct-canvas",
    width: 64,
    height: 64,
    fps: 10,
    rootTimeline: timeline(
      track("draw", [
        canvasClip({
          start: 0,
          duration: 1,
          width: 64,
          height: 64,
          draw: ({ ctx }) => {
            ctx.fillStyle = "#10b981";
            ctx.fillRect(8, 8, 48, 48);
          },
        }),
      ]),
    ),
  });
  const directFrame = await renderFrame(direct, 0, 7);
  const px = directFrame.canvas.getContext("2d").getImageData(16, 16, 1, 1).data;
  assert.equal((px[1] ?? 0) > 150, true, "expected emerald green pixel inside drawn square");
});

test("canvasClip with module property executes inside WorkerManager via unified ts-hook", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cinecode-canvas-worker-")));
  const cacheDir = join(dir, ".cinecode", "cache");
  try {
    mkdirSync(join(dir, "src"), { recursive: true });
    mkdirSync(cacheDir, { recursive: true });
    const modPath = join(dir, "src", "proc-draw.ts");
    writeFileSync(
      modPath,
      [
        "export interface DrawArg { ctx: { fillStyle: string; fillRect: (x: number, y: number, w: number, h: number) => void }; width: number; height: number; frame: number }",
        "export function drawWave(arg: DrawArg): void {",
        '  arg.ctx.fillStyle = "#f59e0b";',
        "  arg.ctx.fillRect(arg.frame * 4, 4, 24, 24);",
        "}",
      ].join("\n"),
      "utf8",
    );

    const comp = composition({
      name: "worker-canvas",
      width: 64,
      height: 32,
      fps: 10,
      rootTimeline: timeline(
        track("proc", [
          canvasClip({
            start: 0,
            duration: 1,
            width: 64,
            height: 32,
            module: modPath,
            exportName: "drawWave",
          }),
        ]),
      ),
    });

    const mgr = createWorkerManager({
      concurrency: 1,
      composition: comp,
      seed: 11,
      cacheDir,
      budget: new ByteBudget(32 * 1024 * 1024),
      maxChunkBytes: 4 * 1024 * 1024,
      projectRoot: dir,
      mediaDir: join(dir, "media"),
    });
    try {
      const results = await mgr.processChunks([
        {
          identity: createChunkIdentity(0, 0, 0, 2),
          startFrame: 0,
          endFrame: 2,
          frames: [0, 2],
        },
      ]);
      const frames = results[0]?.frames ?? [];
      assert.equal(frames.length, 2);
      const bpp = frames[0]!.buffer.length / (64 * 32);
      const pxOffset = (8 * 64 + 8) * bpp;
      assert.equal(frames[0]!.buffer[pxOffset], 245);
      assert.equal(frames[0]!.buffer[pxOffset + 1], 158);
      assert.equal(frames[0]!.buffer[pxOffset + 2], 11);
      assert.notEqual(Buffer.compare(frames[0]!.buffer, frames[1]!.buffer), 0);
    } finally {
      await mgr.terminate();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("manifest defineScene with canvasClip and authoring.gradient() render deterministically across frames", async () => {
  const gradAir = compose(
    { name: "grad-check", size: [100, 40], fps: 10 },
    [gradient(["#ef4444", "#3b82f6"], { kind: "linear", angle: 0 }).for(1)],
  );
  const gradRes = await renderFrame(compileAir(gradAir), 0, 1);
  const gradCtx = gradRes.canvas.getContext("2d");
  const leftPx = gradCtx.getImageData(2, 20, 1, 1).data;
  const rightPx = gradCtx.getImageData(97, 20, 1, 1).data;
  assert.notDeepEqual([...leftPx], [...rightPx], "gradient() must produce smooth color variation across frame");

  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cinecode-scene-canvas-")));
  try {
    const pkgUrl = new URL("../../../dist/esm/index.js", import.meta.url).href;
    const coreUrl = new URL("../../../dist/esm/core/index.js", import.meta.url).href;
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "cinecode.config.ts"), `import { defineConfig } from "${pkgUrl}";\nexport default defineConfig({ schemaVersion: 2, video: { width: 80, height: 40, fps: 10 } });\n`);
    writeFileSync(
      join(dir, "src", "scene.ts"),
      [
        `import { defineScene } from "${pkgUrl}";`,
        `import { canvasClip, timeline, track } from "${coreUrl}";`,
        `export default defineScene("proc", () => timeline(track("draw", [`,
        `  canvasClip({`,
        `    start: 0, duration: 1, width: 80, height: 40,`,
        `    draw: ({ ctx, frame }) => { ctx.fillStyle = "#38bdf8"; ctx.fillRect(frame * 6, 8, 20, 20); },`,
        `  }),`,
        `])), { duration: 1 });`,
      ].join("\n"),
    );
    writeFileSync(
      join(dir, "main.ts"),
      `import { defineMain } from "${pkgUrl}";\nexport default defineMain({ scenes: [{ id: "proc", file: "./src/scene.ts", duration: 1 }], timelines: [{ id: "main", sceneRefs: ["proc"] }] });\n`,
    );
    const resolver = createProjectResolver({ root: dir, requireSelection: true });
    const [comp] = await resolver.selected();
    assert.ok(comp);
    const f0 = (await renderFrame(comp, 0, 1)).canvas.toBuffer("image/png");
    const f3 = (await renderFrame(comp, 3, 1)).canvas.toBuffer("image/png");
    assert.ok(f0.length > 0 && f3.length > 0);
    assert.notEqual(Buffer.compare(f0, f3), 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
