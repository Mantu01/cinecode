import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { probeGpuAdapters } from "../../../dist/esm/renderer/gpu-probe.js";

test("probeGpuAdapters never throws and caches report by driver identity", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-gpu-probe-"));
  try {
    const first = await probeGpuAdapters({ cacheDir: dir });
    assert.equal(first.cached, false);
    assert.ok(first.driverIdentity.length > 0);
    assert.ok(Array.isArray(first.adapters));
    assert.ok(first.adapters.length >= 1);

    const second = await probeGpuAdapters({ cacheDir: dir });
    assert.equal(second.cached, true);
    assert.equal(second.driverIdentity, first.driverIdentity);
    assert.deepEqual(second.adapters, first.adapters);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
