import assert from "node:assert/strict";
import { test } from "node:test";
import { chmodSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repairExecutable } from "../../../dist/esm/binary/resolver.js";

test("a non-executable POSIX binary is repaired in place", async (t) => {
  if (process.platform === "win32") {
    t.skip("POSIX execute bits do not exist on Windows");
    return;
  }
  const dir = await mkdtemp(join(tmpdir(), "cinecode-bin-"));
  const path = join(dir, "ffmpeg");
  try {
    await writeFile(path, "#!/bin/sh\nexit 0\n");
    await chmodSync(path, 0o644);
    assert.equal(repairExecutable(path), true);
    assert.equal(repairExecutable(join(dir, "missing")), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
