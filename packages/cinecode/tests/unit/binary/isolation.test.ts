import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runCli } from "../../../dist/esm/cli/program.js";
import { createSafeConcatManifest } from "../../../dist/esm/encoder/concat-safe.js";
import { encodeAnimatedGif, encodeAnimatedPng } from "../../../dist/esm/encoder/outputs.js";
import { ErrorCode } from "../../../dist/esm/errors/index.js";
import { installProjectBinaries } from "../../../dist/esm/binary/installer.js";
import { resetBinaryCache, resetBinaryConfig, resolveBinary } from "../../../dist/esm/binary/resolver.js";

function makeTempProject(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), "cinecode-bin-iso-")));
}

const FFMPEG_ENV_KEY = "CINECODE_FFMPEG_PATH";

test("project .cinecode/bin takes priority, verifies checksums, and blocks PATH when allowSystemBinaries is false", async () => {
  const dir = makeTempProject();
  const prevEnv = process.env[FFMPEG_ENV_KEY];
  try {
    resetBinaryCache();
    resetBinaryConfig();

    const suffix = process.platform === "win32" ? ".exe" : "";
    const srcBinDir = join(dir, "seed-bins");
    mkdirSync(srcBinDir, { recursive: true });
    const fakeFfmpeg = join(srcBinDir, `ffmpeg${suffix}`);
    const fakeFfprobe = join(srcBinDir, `ffprobe${suffix}`);
    const contentA = Buffer.from("#!/bin/sh\necho ffmpeg version 8.1.2\n");
    const contentB = Buffer.from("#!/bin/sh\necho ffprobe version 8.1.2\n");
    writeFileSync(fakeFfmpeg, contentA);
    writeFileSync(fakeFfprobe, contentB);
    if (process.platform !== "win32") {
      chmodSync(fakeFfmpeg, 0o755);
      chmodSync(fakeFfprobe, 0o755);
    }

    const expectedA = createHash("sha256").update(contentA).digest("hex");
    const expectedB = createHash("sha256").update(contentB).digest("hex");
    const installed = await installProjectBinaries({
      projectRoot: dir,
      cacheDir: join(dir, ".cinecode", "cache"),
      sources: { ffmpeg: fakeFfmpeg, ffprobe: fakeFfprobe },
      expectedSha256: { ffmpeg: expectedA, ffprobe: expectedB },
    });

    assert.equal(installed.ok, true);
    assert.equal(existsSync(installed.checksumsPath), true);

    process.env[FFMPEG_ENV_KEY] = fakeFfmpeg;
    const resolved = resolveBinary("ffmpeg", { root: dir, strictIsolation: true }, { cacheDir: join(dir, ".cinecode", "cache") });
    assert.equal(resolved.provenance, "project-bin");
    assert.equal(resolved.path, join(dir, ".cinecode", "bin", `ffmpeg${suffix}`));

    // Corrupt checksum in manifest and verify failure
    const manifest = JSON.parse(readFileSync(installed.checksumsPath, "utf8")) as { checksums: { ffmpeg: string } };
    manifest.checksums.ffmpeg = "0".repeat(64);
    writeFileSync(installed.checksumsPath, JSON.stringify(manifest), "utf8");
    resetBinaryCache();
    assert.throws(
      () => resolveBinary("ffmpeg", { root: dir }, { cacheDir: join(dir, ".cinecode", "cache") }),
      /Checksum mismatch/,
    );

    // Empty project with allowSystemBinaries: false fails with CC7004 instead of falling back to PATH
    const emptyProj = join(dir, "empty-proj");
    mkdirSync(emptyProj, { recursive: true });
    delete process.env[FFMPEG_ENV_KEY];
    resetBinaryCache();
    assert.throws(
      () => resolveBinary("ffmpeg", { root: emptyProj, binaries: { allowSystemBinaries: false } }),
      (err: { code?: string }) => err.code === ErrorCode.CC7004,
    );

    // External configured binary escaping projectRoot fails with CC1003
    assert.throws(
      () => resolveBinary("ffmpeg", { root: emptyProj, binaries: { ffmpegPath: "../outside-ffmpeg" } }),
      (err: { code?: string }) => err.code === ErrorCode.CC1003,
    );
  } finally {
    if (prevEnv === undefined) delete process.env[FFMPEG_ENV_KEY];
    else process.env[FFMPEG_ENV_KEY] = prevEnv;
    resetBinaryCache();
    resetBinaryConfig();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scoped temp dirs, concat manifests, gif/apng encoders, and clean --tmp avoid os.tmpdir()", async () => {
  const dir = makeTempProject();
  try {
    const cacheDir = join(dir, ".cinecode", "cache");
    const mediaDir = join(dir, "media");
    mkdirSync(cacheDir, { recursive: true });
    mkdirSync(mediaDir, { recursive: true });
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "cinecode.config.ts"), "export default { schemaVersion: 2 };\n", "utf8");
    writeFileSync(join(dir, "main.ts"), "export default { timelines: [{ id: 't1', file: './src/timeline.ts' }] };\n", "utf8");
    writeFileSync(join(dir, "src", "timeline.ts"), "export default { tracks: [] };\n", "utf8");
    const segA = join(mediaDir, "a.mp4");
    const segB = join(mediaDir, "b.mp4");
    writeFileSync(segA, "a");
    writeFileSync(segB, "b");

    const beforeTmp = new Set(readdirSync(tmpdir()).filter((n) => n.startsWith("cinecode-gif-") || n.startsWith("cinecode-apng-")));
    const gifRes = await encodeAnimatedGif([], join(dir, "output", "out.gif"), { cacheDir });
    const apngRes = await encodeAnimatedPng([], join(dir, "output", "out.png"), { cacheDir });
    assert.equal(gifRes.success, false);
    assert.equal(apngRes.success, false);
    const afterTmp = new Set(readdirSync(tmpdir()).filter((n) => n.startsWith("cinecode-gif-") || n.startsWith("cinecode-apng-")));
    assert.deepEqual([...afterTmp], [...beforeTmp]);

    const manifestPath = await createSafeConcatManifest([segA, segB], { cacheDir });
    assert.ok(manifestPath.startsWith(join(cacheDir, "tmp")), `expected manifest under cacheDir/tmp, got ${manifestPath}`);
    assert.equal(readdirSync(mediaDir).filter((n) => n.includes("concat")).length, 0);

    // Verify clean --tmp removes cacheDir/tmp cleanly
    writeFileSync(join(cacheDir, "keep.txt"), "keep", "utf8");
    const out: string[] = [];
    const code = await runCli(["node", "cinecode", "clean", "--root", dir, "--tmp", "--yes", "--json"], {
      stdout: (s) => out.push(s),
      stderr: () => {},
    });
    assert.equal(code, 0);
    assert.equal(existsSync(join(cacheDir, "tmp")), false);
    assert.equal(existsSync(join(cacheDir, "keep.txt")), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

