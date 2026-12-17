import assert from "node:assert/strict";
import { test } from "node:test";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { exitCodeForError } from "../../../dist/esm/errors/exit-codes.js";
import { frameAbortError, resolveFrameErrorPolicy } from "../../../dist/esm/pipeline/frame-policy.js";
import { createFallbackFrameBuffer } from "../../../dist/esm/pipeline/recovery.js";
import { renderFrameBatch } from "../../../dist/esm/pipeline/frame-batch.js";
import { createSession } from "../../../dist/esm/renderer/engine.js";
import { activeRuntime } from "../../../dist/esm/renderer/runtime.js";

function composition(): Composition {
  return {
    name: "frame-failure",
    width: 32,
    height: 18,
    fps: 30,
    duration: 1,
    background: "#000000",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "visual",
          kind: "visual",
          clips: [{ type: "not-a-real-clip", start: 0, duration: 1 } as never],
        },
      ],
    },
  };
}

test("auto policy aborts final, lossless and strict renders only", () => {
  assert.equal(resolveFrameErrorPolicy("auto", { quality: "final" }), "abort");
  assert.equal(resolveFrameErrorPolicy(undefined, { quality: "lossless" }), "abort");
  assert.equal(resolveFrameErrorPolicy("auto", { quality: "medium", strict: true }), "abort");
  assert.equal(resolveFrameErrorPolicy("auto", { quality: "draft" }), "placeholder");
  assert.equal(resolveFrameErrorPolicy("auto", { quality: "preview" }), "placeholder");
  assert.equal(resolveFrameErrorPolicy("repeat-previous", { quality: "final" }), "repeat-previous");
});

test("frame failure abort carries CC4013, the frame index and exit code 1", () => {
  const error = frameAbortError(
    {
      error: "render aborted on failed frame 7",
      failures: [{ frame: 7, timecode: 0.23, message: "clip failed" }],
      diagnostics: "failed frames: 1/3",
    },
    "abort",
  );
  assert.equal(error.code, "CC4013");
  assert.match(error.message, /frame 7/);
  assert.equal(exitCodeForError(error.code), 1);
  assert.ok(error.fixHint && error.fixHint.length > 0);
});

test("abort policy stops the batch with the failed frame index", async () => {
  const session = createSession();
  try {
    const result = await renderFrameBatch({
      composition: composition(),
      seed: 1,
      frames: [0, 1, 2],
      policy: "abort",
      maxConsecutiveFailures: 5,
      frameWidth: 32,
      frameHeight: 18,
      runtime: activeRuntime(),
      session,
    });
    assert.equal(result.aborted, true);
    assert.equal(result.failures?.[0]?.frame, 0);
    assert.match(result.error ?? "", /failed frame 0/);
  } finally {
    session.dispose();
  }
});

test("createFallbackFrameBuffer returns non-empty opaque black 8-bit and 10-bit RGBA buffers", () => {
  const b8 = createFallbackFrameBuffer({ width: 4, height: 3, bitDepth: 8 });
  assert.equal(b8.length, 4 * 3 * 4);
  assert.deepEqual([...b8.subarray(0, 4)], [0, 0, 0, 255]);

  const b10 = createFallbackFrameBuffer({ width: 4, height: 3, bitDepth: 10 });
  assert.equal(b10.length, 4 * 3 * 8);
  assert.equal(b10.readUInt16LE(6), 65535);
});
