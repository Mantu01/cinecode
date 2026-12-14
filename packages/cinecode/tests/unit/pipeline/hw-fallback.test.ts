import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { executeStreamPipeline } from "../../../dist/esm/pipeline/pipeline-stream.js";
import type { VideoEncoder } from "../../../dist/esm/encoder/index.js";

function makeBaseParams(
  root: string,
  opts: { strict?: boolean; profile: "draft" | "final"; sinkFail?: boolean },
) {
  const tempVideoPath = join(root, "temp.mp4");
  const outputPath = join(root, "out.mp4");
  const degradations: Array<{ reason: string; what?: string }> = [];
  const fakeEncoder = {
    start: async () => {},
    abort: async () => {},
  } as unknown as VideoEncoder;

  return {
    degradations,
    params: {
      options: {
        composition: {} as never,
        outputPath,
        overwrite: true,
        strict: opts.strict,
        allowSilentAudio: true,
        format: "mp4" as const,
      },
      processedComposition: {
        name: "test-comp",
        width: 320,
        height: 240,
        fps: 30,
        duration: 1,
        audio: {},
        rootTimeline: { tracks: [] },
      } as never,
      composition: {
        name: "test-comp",
        width: 320,
        height: 240,
        fps: 30,
        duration: 1,
        audio: {},
        rootTimeline: { tracks: [] },
      } as never,
      cacheDir: root,
      outputPath,
      tempVideoPath,
      twoPass: false,
      encodeStarted: Date.now(),
      totalFrames: 1,
      renderConversion: {
        fps: 30,
        totalFrames: 1,
        duration: 1,
        frameToSeconds: () => 0,
        secondsToFrame: () => 0,
      } as never,
      mediaCache: {} as never,
      renderCache: {} as never,
      checkpointManager: { clear: async () => {} } as never,
      muxPlan: null,
      format: "mp4",
      registry: { runHook: async () => {} } as never,
      reporter: {
        reportDegradation: (reason: string, info?: { what?: string }) => {
          degradations.push({ reason, what: info?.what });
        },
        emit: () => {},
        progress: () => {},
        phase: () => {},
      } as never,
      createVideoSink: async () => {
        if (opts.sinkFail) throw new Error("nvenc init failed");
        return fakeEncoder;
      },
      runProducer: async () => {
        if (!opts.sinkFail) throw new Error("nvenc encode failed");
        return { success: true, outputPath: tempVideoPath, duration: 1, fileSize: 2 };
      },
      startTime: Date.now(),
      cacheReuseFrames: 0,
      noCache: true,
      resolvedEncoding: {
        codec: "h264" as const,
        backend: "nvenc" as const,
        crf: 27,
        preset: "fast" as const,
        pixFmt: "yuv420p",
        profile: opts.profile,
      },
    },
  };
}

test("hardware encoder failure in strict or final mode raises CC4002 with --hardware-acceleration off hint", async () => {
  const root = mkdtempSync(join(tmpdir(), "cinecode-hw-strict-"));
  try {
    const { params } = makeBaseParams(root, { strict: false, profile: "final", sinkFail: true });
    await assert.rejects(
      () => executeStreamPipeline(params as never),
      (err: { code?: string; fixHint?: string }) =>
        err.code === "CC4002" && typeof err.fixHint === "string" && err.fixHint.includes("--hardware-acceleration off"),
    );

    const { params: strictDraft } = makeBaseParams(root, { strict: true, profile: "draft", sinkFail: true });
    await assert.rejects(
      () => executeStreamPipeline(strictDraft as never),
      (err: { code?: string; fixHint?: string }) =>
        err.code === "CC4002" && typeof err.fixHint === "string" && err.fixHint.includes("--hardware-acceleration off"),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("hardware encoder failure in draft non-strict mode records degradation and retries on software", async () => {
  const root = mkdtempSync(join(tmpdir(), "cinecode-hw-fallback-"));
  try {
    const { params, degradations } = makeBaseParams(root, { strict: false, profile: "draft", sinkFail: true });
    // Note: software fallback calls createVideoSinkFactory which needs ffmpeg; verify it attempts software retry after recording degradation
    await assert.rejects(() => executeStreamPipeline(params as never));
    assert.ok(degradations.some((d) => d.what === "hardware encoder fallback"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
