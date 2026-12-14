import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  UserModuleError,
  bumpModuleVersion,
  clearTrackedModuleState,
  ensureUnifiedModuleHook,
  getModuleHookStats,
  getTrackedReverseDeps,
  loadUserModule,
  resolveProjectRelativePath,
} from "../../../dist/esm/loader/index.js";

function makeTempProject(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), "cinecode-ts-hook-")));
}

test("ts-hook resolves extensionless, .ts, .js, and directory index relative TS imports", async () => {
  const dir = makeTempProject();
  try {
    mkdirSync(join(dir, "src", "sub"), { recursive: true });
    writeFileSync(join(dir, "src", "helper.ts"), "export const a: number = 10;\n");
    writeFileSync(join(dir, "src", "explicit.ts"), "export const b: number = 20;\n");
    writeFileSync(join(dir, "src", "mapped.ts"), "export const c: number = 30;\n");
    writeFileSync(join(dir, "src", "sub", "index.ts"), "export const d: number = 40;\n");
    writeFileSync(
      join(dir, "main.ts"),
      [
        'import { a } from "./src/helper";',
        'import { b } from "./src/explicit.ts";',
        'import { c } from "./src/mapped.js";',
        'import { d } from "./src/sub";',
        "export default { sum: a + b + c + d };",
      ].join("\n"),
    );

    clearTrackedModuleState();
    const mod = await loadUserModule<{ sum: number }>("main.ts", dir, { fresh: true });
    assert.equal(mod.sum, 100);

    const helperDeps = getTrackedReverseDeps(join(dir, "src", "helper.ts"));
    assert.ok(helperDeps.has(join(dir, "main.ts")));
    const stats = getModuleHookStats();
    assert.equal(stats.registered, true);
    assert.ok(stats.resolvedRelative >= 4);
  } finally {
    clearTrackedModuleState();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ts-hook resolves cinecode:media virtual import scoped to active mediaDir", async () => {
  const dir = makeTempProject();
  try {
    mkdirSync(join(dir, "media"), { recursive: true });
    writeFileSync(join(dir, "media", "intro-bg.png"), "png-bytes");
    writeFileSync(
      join(dir, "main.ts"),
      ['import media from "cinecode:media";', "export default { bg: media.introBg.path };"].join("\n"),
    );

    const loaded = await loadUserModule<{ bg: string }>("main.ts", dir, { fresh: true });
    assert.equal(loaded.bg, join(dir, "media", "intro-bg.png"));
  } finally {
    clearTrackedModuleState();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ts-hook leaves node_modules resolution untouched", async () => {
  const dir = makeTempProject();
  try {
    const pkgDir = join(dir, "node_modules", "ext-demo");
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(join(pkgDir, "dep.ts"), "export const dep = 'should-not-rewrite';\n");
    writeFileSync(join(pkgDir, "dep.js"), "export const dep = 'js-pkg-dep';\n");
    writeFileSync(
      join(pkgDir, "index.js"),
      ['import { dep } from "./dep.js";', "export default { dep };"].join("\n"),
    );
    writeFileSync(
      join(pkgDir, "bad-extless.js"),
      ['import { dep } from "./dep";', "export default { dep };"].join("\n"),
    );
    writeFileSync(
      join(dir, "main.ts"),
      ['import ext from "./node_modules/ext-demo/index.js";', "export default ext;"].join("\n"),
    );
    writeFileSync(
      join(dir, "main-bad.ts"),
      ['import ext from "./node_modules/ext-demo/bad-extless.js";', "export default ext;"].join("\n"),
    );

    const ok = await loadUserModule<{ dep: string }>("main.ts", dir, { fresh: true });
    assert.equal(ok.dep, "js-pkg-dep");

    await assert.rejects(loadUserModule("main-bad.ts", dir, { fresh: true }), (err: unknown) => {
      assert.ok(err instanceof UserModuleError);
      assert.equal(err.code, "USER_MODULE_IMPORT_NOT_FOUND");
      return true;
    });
  } finally {
    clearTrackedModuleState();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ts-hook preserves USER_MODULE_UNSUPPORTED_SYNTAX on non-erasable enum in transitive import", async () => {
  const dir = makeTempProject();
  try {
    writeFileSync(join(dir, "bad.ts"), "export enum Mode { A }\n");
    writeFileSync(
      join(dir, "main.ts"),
      ['import { Mode } from "./bad";', "export default { mode: Mode.A };"].join("\n"),
    );

    await assert.rejects(loadUserModule("main.ts", dir, { fresh: true }), (err: unknown) => {
      assert.ok(err instanceof UserModuleError);
      assert.equal(err.code, "USER_MODULE_UNSUPPORTED_SYNTAX");
      return true;
    });
  } finally {
    clearTrackedModuleState();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("resolveProjectRelativePath handles extensionless, .mjs/.mts, .cjs/.cts, and bumpModuleVersion", () => {
  const dir = makeTempProject();
  try {
    mkdirSync(join(dir, "sub"), { recursive: true });
    writeFileSync(join(dir, "entry.ts"), "");
    writeFileSync(join(dir, "alpha.mts"), "");
    writeFileSync(join(dir, "beta.cts"), "");
    writeFileSync(join(dir, "sub", "index.ts"), "");

    assert.equal(resolveProjectRelativePath(join(dir, "entry.ts"), "./alpha.mjs"), join(dir, "alpha.mts"));
    assert.equal(resolveProjectRelativePath(join(dir, "entry.ts"), "./beta.cjs"), join(dir, "beta.cts"));
    assert.equal(resolveProjectRelativePath(join(dir, "entry.ts"), "./sub"), join(dir, "sub", "index.ts"));

    ensureUnifiedModuleHook({ rootDir: dir });
    assert.equal(bumpModuleVersion(join(dir, "alpha.mts")), 1);
    assert.equal(bumpModuleVersion(join(dir, "alpha.mts")), 2);
  } finally {
    clearTrackedModuleState();
    rmSync(dir, { recursive: true, force: true });
  }
});
