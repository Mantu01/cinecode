import assert from "node:assert/strict";
import { test } from "node:test";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { createChunks } from "../../../dist/esm/pipeline/chunk-identity.js";
import { createInProcessFrameManager } from "../../../dist/esm/pipeline/in-process-manager.js";

const MIB = 1024 * 1024;

function changingScene(frames: number, width = 1920, height = 1080): Composition {
  const duration = frames / 30;
  return {
    name: "soak",
    width,
    height,
    fps: 30,
    duration,
    background: "#0f172a",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "visual",
          kind: "visual",
          clips: [
            {
              type: "shape",
              shapeType: "rounded-rectangle",
              width: 320,
              height: 180,
              radius: 20,
              fill: "#38bdf8",
              start: 0,
              duration,
              keyframes: {
                "transform.x": [
                  [0, -640],
                  [duration / 2, 640],
                  [duration, -640],
                ],
              },
            } as never,
          ],
        },
      ],
    },
  };
}

async function peakRetainedMb(frames: number, width: number, height: number, chunkSize: number): Promise<number> {
  const manager = createInProcessFrameManager({
    concurrency: 1,
    composition: changingScene(frames, width, height),
    seed: 1,
    cacheDir: ".",
  });
  let peak = 0;
  try {
    await manager.processChunks(createChunks(frames, chunkSize), () => {
      peak = Math.max(peak, process.memoryUsage().external / MIB);
    });
  } finally {
    await manager.terminate();
  }
  return peak;
}

test("300-frame 1080p changing scene retains under the 600 MB ceiling", async () => {
  const peak = await peakRetainedMb(300, 1920, 1080, 4);
  assert.ok(peak < 600, `peak retained bytes ${peak.toFixed(1)} MB exceeded 600 MB`);
});

test("retained frame bytes do not scale with frame count after the retention fix", async () => {
  const short = await peakRetainedMb(300, 320, 180, 4);
  const long = await peakRetainedMb(900, 320, 180, 4);
  assert.ok(long - short < 50, `retained bytes grew ${(long - short).toFixed(1)} MB between 300 and 900 frames`);
});
