import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { chmodSync, existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  platformPackageName,
  repairExecutable,
  resetBinaryCache,
  resetBinaries,
  resolveBinary,
} from "../../../dist/esm/binary/resolver.js";

test("platformPackageName maps supported targets and rejects unsupported ones", () => {
  assert.equal(platformPackageName("win32", "x64"), "@cinecode/ffmpeg-win32-x64");
  assert.equal(platformPackageName("darwin", "arm64"), "@cinecode/ffmpeg-darwin-arm64");
  assert.equal(platformPackageName("darwin", "x64"), "@cinecode/ffmpeg-darwin-x64");
  assert.equal(platformPackageName("linux", "x64"), "@cinecode/ffmpeg-linux-x64");
  assert.equal(platformPackageName("linux", "arm64"), "@cinecode/ffmpeg-linux-arm64");
  assert.equal(platformPackageName("win32", "arm64"), "@cinecode/ffmpeg-win32-arm64");
  assert.equal(platformPackageName("freebsd", "riscv64"), null);
});

test("resolveBinary resolves fake @cinecode/ffmpeg-* package and verifies sha256", async (t) => {
  const pkgName = platformPackageName();
  if (!pkgName) {
    t.skip(`Unsupported test host ${process.platform}-${process.arch}`);
    return;
  }

  const root = await mkdtemp(join(tmpdir(), "cinecode-fake-pkg-"));
  const pkgDir = join(root, "pkg");
  const binDir = join(pkgDir, "bin");
  const cacheDir = join(root, "cache");
  const exeSuffix = process.platform === "win32" ? ".exe" : "";
  const binPath = join(binDir, `ffmpeg${exeSuffix}`);

  try {
    resetBinaryCache();
    resetBinaries();
    await mkdir(binDir, { recursive: true });
    const content = Buffer.from("#!/bin/sh\necho ffmpeg version 8.1.2\n");
    await writeFile(binPath, content);
    if (process.platform !== "win32") chmodSync(binPath, 0o755);

    const sha256 = createHash("sha256").update(content).digest("hex");
    await writeFile(join(pkgDir, "package.json"), JSON.stringify({ name: pkgName, version: "8.1.2" }));
    await writeFile(
      join(pkgDir, "BUILD_INFO.json"),
      JSON.stringify({
        version: "8.1.2",
        target: `${process.platform}-${process.arch}`,
        license: "GPL-3.0-or-later",
        configureLine: "--enable-gpl --enable-version3",
        dependencies: {},
        sourceUrls: {},
        sha256: { ffmpeg: sha256 },
      }),
    );

    const fakeResolve = (id: string) => {
      if (id === `${pkgName}/package.json`) return join(pkgDir, "package.json");
      throw new Error(`Unexpected module: ${id}`);
    };

    const resolved = resolveBinary("ffmpeg", {}, { cacheDir, packageResolve: fakeResolve });
    assert.equal(resolved.provenance, "package");
    assert.equal(resolved.packageName, pkgName);
    assert.equal(resolved.path, binPath);
    assert.equal(resolved.buildInfo?.version, "8.1.2");
    assert.equal(existsSync(join(cacheDir, "ffmpeg-integrity.json")), true);

    await writeFile(
      join(pkgDir, "BUILD_INFO.json"),
      JSON.stringify({
        version: "8.1.2",
        target: `${process.platform}-${process.arch}`,
        license: "GPL-3.0-or-later",
        configureLine: "--enable-gpl",
        dependencies: {},
        sourceUrls: {},
        sha256: { ffmpeg: "0".repeat(64) },
      }),
    );
    resetBinaryCache();
    assert.throws(
      () => resolveBinary("ffmpeg", {}, { cacheDir, packageResolve: fakeResolve }),
      /Checksum mismatch/,
    );
  } finally {
    resetBinaryCache();
    resetBinaries();
    await rm(root, { recursive: true, force: true });
  }
});

test("a non-executable POSIX binary is repaired in place", async (t) => {
  if (process.platform === "win32") {
    t.skip("POSIX execute bits do not exist on Windows");
    return;
  }
  const dir = await mkdtemp(join(tmpdir(), "cinecode-bin-"));
  const path = join(dir, "ffmpeg");
  try {
    await writeFile(path, "#!/bin/sh\nexit 0\n");
    chmodSync(path, 0o644);
    assert.equal(repairExecutable(path), true);
    assert.equal(repairExecutable(join(dir, "missing")), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
