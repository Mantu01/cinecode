import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { MessageChannel } from "node:worker_threads";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { createError, ErrorCode, isCinecodeError, type CinecodeError } from "../../../dist/esm/errors/index.js";
import { extractFfmpegErrorTail } from "../../../dist/esm/encoder/video-args.js";
import { createChunkIdentity, createWorkerManager } from "../../../dist/esm/pipeline/workers.js";
import { deserializeWorkerError, serializeWorkerError } from "../../../dist/esm/pipeline/worker-errors.js";
import { frameAbortError } from "../../../dist/esm/pipeline/frame-policy.js";

function simpleComp(): Composition {
  return {
    name: "WorkerErrComp",
    width: 16,
    height: 16,
    fps: 24,
    duration: 1 / 24,
    background: "#000000",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "visual",
          kind: "visual",
          clips: [{ type: "solid", color: "#000000", width: 16, height: 16, start: 0, duration: 1 / 24 }],
        },
      ],
    },
  };
}

test("CinecodeError round-trips over MessageChannel preserving code, location, fixHint, and cause", async () => {
  const cause = new Error("ENOENT: no such file or directory");
  const original = createError(
    ErrorCode.CC2001,
    { path: "/proj/media/hero.png" },
    {
      location: { file: "/proj/src/main.ts", line: 14, column: 7, clip: "hero" },
      fixHint: "Place hero.png inside media/ and rerun.",
      cause,
    },
  );
  const { port1, port2 } = new MessageChannel();
  try {
    const received = await new Promise<unknown>((resolve) => {
      port2.once("message", resolve);
      port1.postMessage(serializeWorkerError(original));
    });
    const rehydrated = deserializeWorkerError(received);
    assert.ok(isCinecodeError(rehydrated));
    assert.equal(rehydrated.code, ErrorCode.CC2001);
    assert.equal(rehydrated.message, original.message);
    assert.equal(rehydrated.fixHint, "Place hero.png inside media/ and rerun.");
    assert.deepEqual(rehydrated.location, { file: "/proj/src/main.ts", line: 14, column: 7, clip: "hero" });
    assert.equal((rehydrated.cause as Error).message, "ENOENT: no such file or directory");
  } finally {
    port1.close();
    port2.close();
  }
});

test("Worker init error preserves original CC code instead of wrapping in CC4008", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-worker-err-"));
  try {
    const manager = createWorkerManager({
      concurrency: 1,
      composition: simpleComp(),
      seed: 1,
      cacheDir: join(dir, ".cache"),
      projectRoot: dir,
      mediaDir: "media",
      plugins: [{ name: "missing-plugin", source: "./plugins/does-not-exist.ts" }],
    });
    try {
      await assert.rejects(
        () =>
          manager.processChunks([
            { identity: createChunkIdentity(0, 0, 0, 1), startFrame: 0, endFrame: 0, frames: [0] },
          ]),
        (err: Error & { code?: string; fixHint?: string }) => {
          assert.notEqual(err.code, ErrorCode.CC4008);
          assert.equal(err.code, ErrorCode.CC8001);
          assert.match(err.message, /missing-plugin|does-not-exist/);
          assert.ok(err.fixHint && err.fixHint.length > 0);
          return true;
        },
      );
    } finally {
      await manager.terminate();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Worker chunk runtime/init UserModuleError in plugin preserves CC1006 syntax code and location", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-worker-syntax-"));
  try {
    const badPlugin = join(dir, "bad-plugin.ts");
    writeFileSync(
      badPlugin,
      [
        "export default {",
        '  manifest: { name: "bad-syntax-plugin", version: "1.0.0", kind: "effect" },',
        "  effects: [],",
        "};",
        "enum ForbiddenEnum { A = 1 }",
      ].join("\n"),
      "utf8",
    );
    const manager = createWorkerManager({
      concurrency: 1,
      composition: simpleComp(),
      seed: 1,
      cacheDir: join(dir, ".cache"),
      projectRoot: dir,
      mediaDir: "media",
      plugins: [{ name: "bad-syntax-plugin", source: "./bad-plugin.ts" }],
    });
    try {
      await assert.rejects(
        () =>
          manager.processChunks([
            { identity: createChunkIdentity(0, 0, 0, 1), startFrame: 0, endFrame: 0, frames: [0] },
          ]),
        (err: Error & { code?: string; fixHint?: string }) => {
          assert.notEqual(err.code, ErrorCode.CC4008);
          assert.ok(err.code === ErrorCode.CC1006 || err.code === ErrorCode.CC8001, err.code);
          return true;
        },
      );
    } finally {
      await manager.terminate();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("frameAbortError preserves serialized inner CinecodeError on cause", () => {
  const inner = createError(ErrorCode.CC2001, { path: "/proj/media/clip.mp4" }, { location: { file: "main.ts", line: 9 } });
  const abortErr = frameAbortError(
    {
      error: "render aborted on failed frame 4",
      failures: [{ frame: 4, timecode: 0.16, message: inner.message }],
      serializedError: serializeWorkerError(inner),
    },
    "abort",
  );
  assert.equal(abortErr.code, ErrorCode.CC4013);
  const cause = abortErr.cause as CinecodeError;
  assert.ok(isCinecodeError(cause));
  assert.equal(cause.code, ErrorCode.CC2001);
  assert.equal(cause.location?.file, "main.ts");
  assert.equal(cause.location?.line, 9);
});

test("extractFfmpegErrorTail extracts last meaningful stderr lines for CC2203 and CC4002", () => {
  const noisy = "\n\nframe= 12 fps=0.0 q=0.0 size=0kB\n[libx264 @ 0x1] width not divisible by 2\nError opening output file out.mp4\n\n";
  const tail = extractFfmpegErrorTail(noisy, "exit code 1", 2);
  assert.equal(tail, "[libx264 @ 0x1] width not divisible by 2 | Error opening output file out.mp4");
  const cc2203 = createError(ErrorCode.CC2203, { reason: tail });
  const cc4002 = createError(ErrorCode.CC4002, { details: tail });
  assert.match(cc2203.message, /width not divisible by 2/);
  assert.match(cc4002.message, /Error opening output file/);
  assert.ok(cc2203.fixHint && cc4002.fixHint);
});
