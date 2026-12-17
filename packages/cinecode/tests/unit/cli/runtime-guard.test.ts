import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { test } from "node:test";
import { pathToFileURL } from "node:url";

const pkgRoot = path.resolve(import.meta.dirname, "../../..");
const cliUsed = path.join(pkgRoot, "dist/esm/cli/main.js");
if (!(await import("node:fs")).existsSync(cliUsed)) {
  throw new Error(`runtime-guard test CLI missing: ${path.relative(pkgRoot, cliUsed)}; run build first`);
}
{
  const prevNodeEnv = process.env.NODE_ENV;
  const prevOverride = process.env.CINECODE_TEST_NODE_VERSION;
  process.env.NODE_ENV = "test";
  process.env.CINECODE_TEST_NODE_VERSION = "v20.11.0";
  try {
    const runtimeModule = await import(pathToFileURL(path.join(pkgRoot, "dist/esm/loader/runtime.js")).href);
    if (typeof runtimeModule.runtimeVersion !== "function") {
      throw new Error(`runtime-guard test cannot find runtimeVersion in dist/esm/loader/runtime.js`);
    }
    const version = runtimeModule.runtimeVersion();
    if (version !== "v20.11.0") {
      throw new Error(`runtime-guard test cannot override runtimeVersion via CINECODE_TEST_NODE_VERSION on this build; got ${version}`);
    }
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevOverride === undefined) delete process.env.CINECODE_TEST_NODE_VERSION;
    else process.env.CINECODE_TEST_NODE_VERSION = prevOverride;
  }
}

function run(env: Record<string, string>) {
  const work = mkdtempSync(path.join(tmpdir(), "cinecode-guard-"));
  try {
    const result = spawnSync(process.execPath, [cliUsed, "--version"], {
      cwd: work,
      encoding: "utf8",
      env: { ...process.env, NODE_ENV: "test", ...env },
    });
    return { ...result, created: readdirSync(work) };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

test("unsupported runtime exits 78 with only the documented message", () => {
  const result = run({ CINECODE_TEST_NODE_VERSION: "v20.11.0" });
  assert.equal(result.status, 78);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /\[CINECODE_RUNTIME_UNSUPPORTED\]/);
  assert.match(result.stderr, /required: >=22\.18\.0/);
  assert.doesNotMatch(result.stderr, /CC\d{4}/);
  assert.deepEqual(result.created, []);
  assert.equal(result.signal, null);
});

test("the declared minimum version is accepted", () => {
  const result = run({ CINECODE_TEST_NODE_VERSION: "v22.18.0" });
  assert.equal(result.status, 0);
  assert.notEqual(result.stdout.trim(), "");
});

test("the version override is ignored outside a test run", () => {
  const result = run({ NODE_ENV: "production", CINECODE_TEST_NODE_VERSION: "v20.11.0" });
  assert.equal(result.status, 0);
});
