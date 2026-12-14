import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  buildVirtualMediaDts,
  clearTrackedModuleState,
  consumePendingImportWaiters,
  getCachedVirtualMediaDts,
  getPendingImportTargetCount,
  isHookReadOnly,
  recordPendingImportWaiter,
  setHookProjectContext,
} from "../../../dist/esm/loader/index.js";

test("pendingImportWaiters resolves extensionless & index missing imports cleanly", () => {
  clearTrackedModuleState();
  const root = mkdtempSync(join(tmpdir(), "cinecode-pending-"));
  const sceneFile = join(root, "src", "scene.ts");
  try {
    recordPendingImportWaiter(sceneFile, "./helper");
    recordPendingImportWaiter(sceneFile, "./nested");
    recordPendingImportWaiter(sceneFile, "./legacy.js");
    assert.ok(getPendingImportTargetCount() >= 3);

    const waiters1 = consumePendingImportWaiters(join(root, "src", "helper.ts"));
    assert.equal(waiters1.length, 1);
    assert.ok(waiters1[0]!.toLowerCase().endsWith("scene.ts"));
    assert.equal(getPendingImportTargetCount(), 0);

    recordPendingImportWaiter(sceneFile, "./nested");
    const waiters2 = consumePendingImportWaiters(join(root, "src", "nested", "index.ts"));
    assert.equal(waiters2.length, 1);
  } finally {
    clearTrackedModuleState();
    rmSync(root, { recursive: true, force: true });
  }
});

test("virtual cinecode:media d.ts synthesis writes 0 bytes to disk in readOnly mode", () => {
  clearTrackedModuleState();
  const root = mkdtempSync(join(tmpdir(), "cinecode-ro-dts-"));
  const mediaDir = join(root, "media");
  mkdirSync(mediaDir, { recursive: true });
  writeFileSync(join(mediaDir, "hero.png"), "png");
  try {
    setHookProjectContext({ rootDir: root, mediaDir, readOnly: true });
    assert.equal(isHookReadOnly(), true);
    const dts = buildVirtualMediaDts(mediaDir);
    assert.ok(dts.includes('declare module "cinecode:media"'));
    assert.ok(dts.includes("readonly hero:"));
    assert.equal(getCachedVirtualMediaDts(), dts);
    assert.equal(existsSync(join(root, ".cinecode")), false);
  } finally {
    clearTrackedModuleState();
    rmSync(root, { recursive: true, force: true });
  }
});
