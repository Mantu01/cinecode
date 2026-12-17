import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runCli } from "../../../dist/esm/cli/program.js";

const V1_CONFIG = `import { defineConfig } from "cinecode";

export default defineConfig({
  schemaVersion: 1,
  fps: 24,
  width: 1280,
  height: 720,
  entry: "./main.ts",
  render: {
    quality: "high",
    background: "#111827",
  },
});
`;

test("upgrade --dry-run computes v1 -> v2 migration offline without modifying file", async () => {
  const root = mkdtempSync(join(tmpdir(), "cinecode-upgrade-dry-"));
  const configPath = join(root, "cinecode.config.ts");
  try {
    writeFileSync(configPath, V1_CONFIG, "utf8");
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(["node", "cinecode", "upgrade", "--root", root, "--dry-run", "--json"], {
      stdout: (s) => out.push(s),
      stderr: (s) => err.push(s),
    });
    assert.equal(code, 0, err.join(""));
    const env = JSON.parse(out.join(""));
    assert.equal(env.ok, true);
    assert.equal(env.result.originalVersion, 1);
    assert.equal(env.result.targetVersion, 2);
    assert.equal(env.result.dryRun, true);
    assert.equal(env.result.write, false);
    assert.deepEqual(env.result.changedFiles, []);
    assert.ok(Array.isArray(env.result.migrationsApplied) && env.result.migrationsApplied.length > 0);
    assert.ok(Array.isArray(env.result.diff) && env.result.diff.length > 0);
    assert.equal(readFileSync(configPath, "utf8"), V1_CONFIG);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("upgrade --write migrates v1 cinecode.config.ts to v2 atomically and stays idempotent", async () => {
  const root = mkdtempSync(join(tmpdir(), "cinecode-upgrade-write-"));
  const configPath = join(root, "cinecode.config.ts");
  try {
    writeFileSync(configPath, V1_CONFIG, "utf8");
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(["node", "cinecode", "upgrade", "--config", configPath, "--write", "--json"], {
      stdout: (s) => out.push(s),
      stderr: (s) => err.push(s),
    });
    assert.equal(code, 0, err.join(""));
    const env = JSON.parse(out.join(""));
    assert.equal(env.ok, true);
    assert.equal(env.result.originalVersion, 1);
    assert.equal(env.result.targetVersion, 2);
    assert.equal(env.result.modified, true);
    assert.equal(env.result.changedFiles.length, 1);

    const updated = readFileSync(configPath, "utf8");
    assert.match(updated, /"schemaVersion": 2/);
    assert.match(updated, /"video":/);
    assert.match(updated, /"quality": "final"/);

    const out2: string[] = [];
    const code2 = await runCli(["node", "cinecode", "upgrade", "--config", configPath, "--write", "--json"], {
      stdout: (s) => out2.push(s),
      stderr: () => {},
    });
    assert.equal(code2, 0);
    const env2 = JSON.parse(out2.join(""));
    assert.equal(env2.result.modified, false);
    assert.deepEqual(env2.result.changedFiles, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
