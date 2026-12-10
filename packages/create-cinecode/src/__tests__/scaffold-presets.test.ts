import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { availableTemplates, scaffoldCommand, TEMPLATE_PRESETS } from "../../dist/esm/scaffold.js";

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const cinecodePkgDir = path.resolve(pkgRoot, "../cinecode");
const tscPath = createRequire(path.join(pkgRoot, "package.json")).resolve("typescript/bin/tsc");

test("availableTemplates exposes all presets and language variants", () => {
  const list = availableTemplates();
  for (const name of [...TEMPLATE_PRESETS, "typescript", "javascript"]) {
    assert.ok(list.includes(name), `missing template '${name}'`);
  }
  assert.ok(!list.includes("canonical"));
});

test("presets 3d, graphic, audio, pdf, video, and starter scaffold valid TS projects passing tsc --noEmit", async () => {
  const hasBuiltCinecode = existsSync(path.join(cinecodePkgDir, "dist", "esm", "index.d.ts"));
  for (const preset of ["3d", "graphic", "audio", "pdf", "video", "starter"] as const) {
    const dir = mkdtempSync(path.join(tmpdir(), `cinecode-preset-${preset}-`));
    try {
      await scaffoldCommand({
        targetDir: dir,
        language: "typescript",
        template: preset,
        fps: 30,
        resolution: "1920x1080",
        noGit: true,
        force: false,
        dryRun: false,
        verbose: false,
        pm: "pnpm",
        skipInstall: true,
      });

      assert.ok(existsSync(path.join(dir, "main.ts")));
      assert.ok(existsSync(path.join(dir, "tsconfig.json")));
      assert.ok(existsSync(path.join(dir, "package.json")));
      const tsconfig = JSON.parse(readFileSync(path.join(dir, "tsconfig.json"), "utf8")) as {
        compilerOptions: Record<string, unknown>;
        include: string[];
      };
      assert.equal(tsconfig.compilerOptions.allowImportingTsExtensions, true);
      assert.equal(tsconfig.compilerOptions.erasableSyntaxOnly, true);
      assert.equal(tsconfig.compilerOptions.verbatimModuleSyntax, true);
      assert.equal(tsconfig.compilerOptions.noEmit, true);
      assert.ok(tsconfig.include.includes("main.ts"));

      if (hasBuiltCinecode) {
        const modDir = path.join(dir, "node_modules", "cinecode");
        mkdirSync(modDir, { recursive: true });
        const dtsEntry = path.join(cinecodePkgDir, "dist", "esm", "index.d.ts").replaceAll("\\", "/");
        writeFileSync(path.join(modDir, "package.json"), JSON.stringify({ name: "cinecode", type: "module", types: "./index.d.ts" }), "utf8");
        writeFileSync(path.join(modDir, "index.d.ts"), `export * from "${dtsEntry}";\n`, "utf8");
        const res = spawnSync(process.execPath, [tscPath, "--noEmit", "-p", "tsconfig.json"], {
          cwd: dir,
          encoding: "utf8",
        });
        assert.equal(res.status, 0, `tsc --noEmit failed for preset '${preset}':\n${res.stdout}\n${res.stderr}`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("preset templates also scaffold clean JavaScript variants and --pm flag", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cinecode-preset-js-"));
  try {
    await scaffoldCommand({
      targetDir: dir,
      language: "javascript",
      template: "3d",
      fps: 24,
      resolution: "1280x720",
      noGit: true,
      force: false,
      dryRun: false,
      verbose: false,
      pm: "bun",
      skipInstall: true,
    });
    assert.ok(existsSync(path.join(dir, "main.js")));
    assert.ok(existsSync(path.join(dir, "jsconfig.json")));
    const mainJs = readFileSync(path.join(dir, "main.js"), "utf8");
    assert.match(mainJs, /text3d/);
    assert.match(mainJs, /fps: 24/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("create-cinecode CLI supports --pm, --template, --install-binaries, and --dry-run", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cinecode-cli-preset-"));
  const cliPath = path.join(pkgRoot, "dist", "esm", "cli.js");
  try {
    const res = spawnSync(
      process.execPath,
      [cliPath, dir, "--template", "3d", "--pm", "pnpm", "--install-binaries", "--skip-install", "--no-git", "--dry-run"],
      { encoding: "utf8" },
    );
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /main\.ts/);
    assert.match(res.stdout, /doctor --install-binaries/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("create-cinecode --force preserves custom AGENTS.md rules while updating managed bootloader", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cinecode-force-agents-"));
  try {
    writeFileSync(path.join(dir, "AGENTS.md"), "# User Team Rules\nKeep custom fonts.\n", "utf8");
    await scaffoldCommand({
      targetDir: dir,
      language: "typescript",
      fps: 30,
      resolution: "1920x1080",
      noGit: true,
      force: true,
      dryRun: false,
      verbose: false,
      pm: "pnpm",
      skipInstall: true,
    });
    const updated = readFileSync(path.join(dir, "AGENTS.md"), "utf8");
    assert.match(updated, /<!-- BEGIN:cinecode-agent-rules -->/);
    assert.match(updated, /# User Team Rules/);
    assert.match(updated, /Keep custom fonts\./);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
