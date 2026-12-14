import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AudioBuffer } from "../../../dist/esm/audio/types.js";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { renderVideo } from "../../../dist/esm/pipeline/index.js";
import { requireFfmpeg } from "../../helpers/helpers.ts";

function sineAudioBuffer(hz: number, seconds: number, sampleRate = 48000): AudioBuffer {
  const length = Math.round(seconds * sampleRate);
  const data = new Float32Array(length * 2);
  for (let i = 0; i < length; i += 1) {
    const sample = Math.sin((2 * Math.PI * hz * i) / sampleRate) * 0.4;
    data[i * 2] = sample;
    data[i * 2 + 1] = sample;
  }
  return { sampleRate, channels: 2, length, data };
}

function audioComposition(duration = 0.5): Composition {
  const tone = sineAudioBuffer(440, duration, 48000);
  return {
    name: "audio-export-test",
    width: 64,
    height: 64,
    fps: 10,
    duration,
    background: "#000000",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "visual",
          kind: "visual",
          clips: [{ type: "solid", color: "#0f172a", start: 0, duration }],
        },
        {
          name: "tone",
          kind: "audio",
          clips: [{ type: "sound", ref: "tone", buffer: tone, start: 0, duration } as never],
        },
      ],
    },
  };
}

test("standalone wav render skips video pipeline and writes valid non-silent RIFF/WAVE PCM", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-audio-wav-"));
  try {
    const outPath = join(dir, "mix.wav");
    const result = await renderVideo({
      composition: audioComposition(0.4),
      outputPath: outPath,
      cacheDir: join(dir, "cache"),
      seed: 1,
      concurrency: 1,
      chunkSize: 2,
      format: "wav",
      overwrite: true,
      fresh: true,
      noCache: true,
      silent: true,
    });
    assert.equal(result.frames, 0);
    const wav = await readFile(outPath);
    assert.equal(wav.subarray(0, 4).toString("ascii"), "RIFF");
    assert.equal(wav.subarray(8, 12).toString("ascii"), "WAVE");
    assert.ok(wav.byteLength > 44);
    let peak = 0;
    for (let off = 44; off + 1 < wav.byteLength; off += 2) {
      peak = Math.max(peak, Math.abs(wav.readInt16LE(off)));
    }
    assert.ok(peak > 1000, `Expected non-silent PCM peak > 1000, got ${peak}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("standalone mp3 and flac encode cleanly via pipeline audio strategy", async (t) => {
  if (!requireFfmpeg(t)) return;
  const dir = await mkdtemp(join(tmpdir(), "cc-audio-enc-"));
  try {
    for (const fmt of ["mp3", "flac"] as const) {
      const outPath = join(dir, `mix.${fmt}`);
      const res = await renderVideo({
        composition: audioComposition(0.3),
        outputPath: outPath,
        cacheDir: join(dir, "cache"),
        seed: 1,
        concurrency: 1,
        chunkSize: 2,
        format: fmt,
        overwrite: true,
        fresh: true,
        noCache: true,
        silent: true,
      });
      const bytes = await readFile(outPath);
      assert.ok(res.fileSize > 100 && bytes.byteLength > 100, fmt);
      if (fmt === "flac") {
        assert.equal(bytes.subarray(0, 4).toString("ascii"), "fLaC");
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
