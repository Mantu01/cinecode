import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { createChunkIdentity, createWorkerManager } from "../../../dist/esm/pipeline/workers.js";

test("WorkerManager loads .ts plugin with extensionless and .ts relative imports inside worker thread", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-worker-ts-"));
  try {
    const pluginsDir = join(dir, "plugins");
    await mkdir(pluginsDir, { recursive: true });

    await writeFile(
      join(pluginsDir, "color-a.ts"),
      "export const RED_CHANNEL: number = 12;\nexport const GREEN_CHANNEL: number = 220;\n",
      "utf8",
    );
    await writeFile(
      join(pluginsDir, "color-b.ts"),
      "export const BLUE_CHANNEL: number = 99;\n",
      "utf8",
    );
    await writeFile(
      join(pluginsDir, "ts-tint.ts"),
      [
        'import { RED_CHANNEL, GREEN_CHANNEL } from "./color-a";',
        'import { BLUE_CHANNEL } from "./color-b.ts";',
        "export default {",
        '  manifest: { name: "ts-tint-plugin", version: "1.0.0", kind: "effect" },',
        "  effects: [",
        "    {",
        '      name: "tsTintEffect",',
        "      apply: (input: { ctx: CanvasRenderingContext2D; width: number; height: number }) => {",
        "        input.ctx.fillStyle = `rgb(${RED_CHANNEL}, ${GREEN_CHANNEL}, ${BLUE_CHANNEL})`;",
        "        input.ctx.fillRect(0, 0, input.width, input.height);",
        "      },",
        "    },",
        "  ],",
        "};",
      ].join("\n"),
      "utf8",
    );

    const composition: Composition = {
      name: "WorkerTsPluginComp",
      width: 16,
      height: 16,
      fps: 30,
      duration: 1 / 30,
      background: "#000000",
      audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
      rootTimeline: {
        tracks: [
          {
            name: "visual",
            kind: "visual",
            clips: [
              {
                type: "solid",
                color: "#000000",
                width: 16,
                height: 16,
                start: 0,
                duration: 1 / 30,
                effects: [{ name: "tsTintEffect" }],
              },
            ],
          },
        ],
      },
    };

    const manager = createWorkerManager({
      concurrency: 1,
      composition,
      seed: 1,
      cacheDir: join(dir, ".cinecode", "cache"),
      projectRoot: dir,
      mediaDir: "media",
      plugins: [{ name: "ts-tint-plugin", source: "./plugins/ts-tint.ts" }],
    });

    try {
      const results = await manager.processChunks([
        { identity: createChunkIdentity(0, 0, 0, 1), startFrame: 0, endFrame: 0, frames: [0] },
      ]);
      assert.equal(results.length, 1);
      assert.equal(results[0]!.frames.length, 1);
      const buf = results[0]!.frames[0]!.buffer;
      assert.equal(buf[0], 12);
      assert.equal(buf[1], 220);
      assert.equal(buf[2], 99);
      assert.equal(buf[3], 255);
    } finally {
      await manager.terminate();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
