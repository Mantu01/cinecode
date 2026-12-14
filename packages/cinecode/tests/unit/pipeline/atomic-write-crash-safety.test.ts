import assert from "node:assert/strict";
import { test } from "node:test";
import { access, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withAtomicOutput } from "../../../dist/esm/encoder/output.js";

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

test("an atomic writer failure removes the staged file and keeps the target absent", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-atomic-"));
  const target = join(dir, "out.mp4");
  try {
    await assert.rejects(
      withAtomicOutput(target, async (tempPath) => {
        const { writeFile } = await import("node:fs/promises");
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
