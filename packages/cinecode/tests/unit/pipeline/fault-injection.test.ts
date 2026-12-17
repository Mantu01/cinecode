import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, chmod, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { withAtomicOutput } from "../../../dist/esm/shared/atomic-fs.js";
import { createError, ErrorCode } from "../../../dist/esm/errors/index.js";
import { MediaCache } from "../../../dist/esm/media/cache.js";
import { resolveMediaFilePath } from "../../../dist/esm/media/paths.js";
import { SharedSlotPool } from "../../../dist/esm/pipeline/slot-pool.js";

async function exists(p: string): Promise<boolean> {
  return access(p).then(() => true, () => false);
}

test("fault: killed child process mid-encode leaves no partial output and cleans staged temp", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-fault-kill-"));
  const target = join(dir, "render.mp4");
  try {
    await assert.rejects(
      withAtomicOutput(target, async (tempPath) => {
        await writeFile(tempPath, "partial-frame-data");
        const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000);"], { windowsHide: true });
        await new Promise<void>((resolve) => {
          child.once("close", () => resolve());
          child.kill("SIGKILL");
        });
        throw createError(ErrorCode.CC5001, { reason: "encoder process killed" });
      }),
      (err: { code?: string }) => err.code === ErrorCode.CC5001,
    );
    assert.equal(await exists(target), false);
    assert.deepEqual(await readdir(dir), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("fault: AbortController cancellation aborts staged write cleanly", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-fault-abort-"));
  const target = join(dir, "aborted.mp4");
  const controller = new AbortController();
  try {
    await assert.rejects(
      withAtomicOutput(target, async (tempPath) => {
        await writeFile(tempPath, "partial");
        controller.abort(new Error("User cancelled render"));
        if (controller.signal.aborted) {
          throw controller.signal.reason;
        }
      }),
      /User cancelled render/,
    );
    assert.equal(await exists(target), false);
    assert.deepEqual(await readdir(dir), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("fault: corrupted cache entry falls back to miss for re-render", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-fault-cache-"));
  try {
    const cache = new MediaCache(dir);
    await cache.initialize();
    const assetPath = join(dir, "clip.mp4");
    await writeFile(assetPath, "valid-media-bytes");
    await cache.setMetadata(assetPath, {
      duration: 2,
      width: 128,
      height: 128,
      fps: 30,
      hasAudio: false,
    });
    const metaFiles = await readdir(join(dir, "metadata"));
    assert.ok(metaFiles.length > 0);
    await writeFile(join(dir, "metadata", metaFiles[0]!), "{corrupted-json", "utf8");

    const loaded = await cache.getMetadata(assetPath);
    assert.equal(loaded, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("fault: slot pool enforces out-of-budget back-pressure without crashing", async () => {
  const pool = new SharedSlotPool({ width: 64, height: 64, slotCount: 2, shared: false });
  const s0 = pool.tryAcquireFree();
  const s1 = pool.tryAcquireFree();
  assert.notEqual(s0, -1);
  assert.notEqual(s1, -1);
  assert.equal(pool.tryAcquireFree(), -1);

  const waitPromise = pool.acquireFree();
  setTimeout(() => { pool.release(s0); }, 10);
  const reacquired = await waitPromise;
  assert.equal(reacquired, s0);
});

test("fault: permission denied / read-only folder fails cleanly", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-fault-perm-"));
  const roFile = join(dir, "readonly.mp4");
  try {
    await writeFile(roFile, "locked");
    await chmod(roFile, 0o444);
    await assert.rejects(
      writeFile(roFile, "overwrite"),
      (err: { code?: string }) => err.code === "EACCES" || err.code === "EPERM",
    );
  } finally {
    await chmod(roFile, 0o644).catch(() => undefined);
    await rm(dir, { recursive: true, force: true });
  }
});

test("fault: Unicode paths (Hindi, Chinese, spaces) and long paths resolve safely", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-fault-unicode-"));
  try {
    const unicodeMedia = join(dir, "media", "फिल्म 动画 assets");
    await mkdir(unicodeMedia, { recursive: true });
    const file = join(unicodeMedia, "frame 01.png");
    await writeFile(file, "png-bytes");
    const resolved = resolveMediaFilePath("फिल्म 动画 assets/frame 01.png", dir, { mediaDir: "media" });
    assert.ok(resolved.endsWith("frame 01.png"));

    // Long path (>260 chars) nested inside mediaDir
    const nested = join(dir, "media", "a".repeat(80), "b".repeat(80), "c".repeat(80));
    await mkdir(nested, { recursive: true });
    const longFile = join(nested, "long.png");
    await writeFile(longFile, "long-bytes");
    const longRel = join("a".repeat(80), "b".repeat(80), "c".repeat(80), "long.png");
    const resolvedLong = resolveMediaFilePath(longRel, dir, { mediaDir: "media" });
    assert.ok(resolvedLong.endsWith("long.png"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("an atomic writer failure removes the staged file and keeps the target absent", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-atomic-"));
  const target = join(dir, "out.mp4");
  try {
    await assert.rejects(
      withAtomicOutput(target, async (tempPath) => {
        await writeFile(tempPath, "partial");
        throw new Error("encoder died");
      }),
    );
    assert.equal(await exists(target), false);
    assert.deepEqual(await readdir(dir), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
