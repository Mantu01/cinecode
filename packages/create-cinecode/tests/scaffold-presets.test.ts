import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { availableTemplates, scaffoldCommand, TEMPLATE_PRESETS } from "../dist/esm/scaffold.js";

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cinecodePkgDir = path.resolve(pkgRoot, "../cinecode");
const tscPath = createRequire(path.join(pkgRoot, "package.json")).resolve("typescript/bin/tsc");

test("availableTemplates exposes all presets and language variants", () => {
  const list = availableTemplates();
  for (const name of [...TEMPLATE_PRESETS, "typescript", "javascript"]) {
    assert.ok(list.includes(name), `missing template '${name}'`);
  }
  assert.ok(!list.includes("canonical"));
});

test("presets 3d, graphic, audio, pdf, video, starter, and anime scaffold valid TS projects passing tsc --noEmit and validate/still", async () => {
  const hasBuiltCinecode = existsSync(path.join(cinecodePkgDir, "dist", "esm", "index.d.ts"));
  const cinecodeCli = path.join(cinecodePkgDir, "dist", "esm", "cli", "main.js");
  for (const preset of ["3d", "graphic", "audio", "pdf", "video", "starter", "anime"] as const) {
    const dir = mkdtempSync(path.join(tmpdir(), `cinecode-preset-${preset}-`));
    try {
      await scaffoldCommand({
        targetDir: dir,
        language: "typescript",
        template: preset,
        fps: 30,
        resolution: "320x180",
        noGit: true,
        force: false,
        dryRun: false,
        verbose: false,
        pm: "pnpm",
        skipInstall: true,
      });

      assert.ok(existsSync(path.join(dir, "main.ts")));
      assert.ok(existsSync(path.join(dir, "cinecode.config.ts")));
      assert.ok(existsSync(path.join(dir, "tsconfig.json")));
      assert.ok(existsSync(path.join(dir, "package.json")));
      const configTs = readFileSync(path.join(dir, "cinecode.config.ts"), "utf8");
      assert.match(configTs, /defineConfig\(/);
      assert.match(configTs, /entry:\s*"\.\/main\.ts"/);
      assert.match(configTs, /sourceDir:\s*"\.\/src"/);
      assert.match(configTs, /mediaDir:\s*"\.\/media"/);
      assert.match(configTs, /outputDir:\s*"\.\/output"/);
      assert.match(configTs, /cacheDir:\s*"\.\/\.cinecode\/cache"/);
      const tsconfig = JSON.parse(readFileSync(path.join(dir, "tsconfig.json"), "utf8")) as {
        compilerOptions: Record<string, unknown>;
        include: string[];
      };
      assert.equal(tsconfig.compilerOptions.allowImportingTsExtensions, true);
      assert.equal(tsconfig.compilerOptions.erasableSyntaxOnly, true);
      assert.equal(tsconfig.compilerOptions.verbatimModuleSyntax, true);
      assert.equal(tsconfig.compilerOptions.noEmit, true);
      assert.ok(tsconfig.include.includes("main.ts"));
      assert.ok(tsconfig.include.includes("cinecode.config.ts"));

      if (hasBuiltCinecode && existsSync(cinecodeCli)) {
        const modDir = path.join(dir, "node_modules", "cinecode");
        mkdirSync(modDir, { recursive: true });
        const dtsEntry = path.join(cinecodePkgDir, "dist", "esm", "index.d.ts").replaceAll("\\", "/");
        const jsEntry = `file:///${path.join(cinecodePkgDir, "dist", "esm", "index.js").replaceAll("\\", "/")}`;
        const themeDts = path.join(cinecodePkgDir, "dist", "esm", "theme", "index.d.ts").replaceAll("\\", "/");
        const themeJs = `file:///${path.join(cinecodePkgDir, "dist", "esm", "theme", "index.js").replaceAll("\\", "/")}`;
        writeFileSync(
          path.join(modDir, "package.json"),
          JSON.stringify({
            name: "cinecode",
            type: "module",
            main: "./index.js",
            types: "./index.d.ts",
            exports: {
              ".": { types: "./index.d.ts", import: "./index.js" },
              "./theme": { types: "./theme.d.ts", import: "./theme.js" },
            },
          }),
          "utf8",
        );
        writeFileSync(path.join(modDir, "index.js"), `export * from "${jsEntry}";\n`, "utf8");
        writeFileSync(path.join(modDir, "index.d.ts"), `export * from "${dtsEntry}";\n`, "utf8");
        writeFileSync(path.join(modDir, "theme.js"), `export * from "${themeJs}";\n`, "utf8");
        writeFileSync(path.join(modDir, "theme.d.ts"), `export * from "${themeDts}";\n`, "utf8");
        const res = spawnSync(process.execPath, [tscPath, "--noEmit", "-p", "tsconfig.json"], {
          cwd: dir,
          encoding: "utf8",
        });
        assert.equal(res.status, 0, `tsc --noEmit failed for preset '${preset}':\n${res.stdout}\n${res.stderr}`);

        const val = spawnSync(process.execPath, [cinecodeCli, "validate", "--root", dir, "--json"], {
          cwd: dir,
          encoding: "utf8",
        });
        assert.equal(val.status, 0, `cinecode validate failed for preset '${preset}':\n${val.stderr}\n${val.stdout}`);
        assert.equal(JSON.parse(val.stdout).ok, true);

        const stillOut = path.join(dir, "output", "still-0.png");
        const still = spawnSync(
          process.execPath,
          [cinecodeCli, "still", "--root", dir, "--frame", "0", "--out", stillOut, "--json"],
          { cwd: dir, encoding: "utf8" },
        );
        assert.equal(still.status, 0, `cinecode still failed for preset '${preset}':\n${still.stderr}\n${still.stdout}`);
        assert.ok(existsSync(stillOut), `still output missing for preset '${preset}'`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("preset templates also scaffold clean JavaScript variants, cinecode.config.js, and --pm flags", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cinecode-preset-js-"));
  try {
    await scaffoldCommand({
      targetDir: dir,
      language: "javascript",
      template: "anime",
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
    assert.ok(existsSync(path.join(dir, "cinecode.config.js")));
    assert.ok(existsSync(path.join(dir, "jsconfig.json")));
    const mainJs = readFileSync(path.join(dir, "main.js"), "utf8");
    assert.match(mainJs, /cel\(/);
    assert.match(mainJs, /fps: 24/);
    const configJs = readFileSync(path.join(dir, "cinecode.config.js"), "utf8");
    assert.match(configJs, /entry:\s*"\.\/main\.js"/);

    for (const file of ["main.js", "cinecode.config.js"]) {
      const syntax = spawnSync(process.execPath, ["--check", path.join(dir, file)], { encoding: "utf8" });
      assert.equal(syntax.status, 0, `node --check failed for ${file}:\n${syntax.stderr}`);
    }

    const cinecodeCli = path.join(cinecodePkgDir, "dist", "esm", "cli", "main.js");
    if (existsSync(cinecodeCli)) {
      const modDir = path.join(dir, "node_modules", "cinecode");
      mkdirSync(modDir, { recursive: true });
      const jsEntry = `file:///${path.join(cinecodePkgDir, "dist", "esm", "index.js").replaceAll("\\", "/")}`;
      writeFileSync(path.join(modDir, "package.json"), JSON.stringify({ name: "cinecode", type: "module", main: "./index.js" }), "utf8");
      writeFileSync(path.join(modDir, "index.js"), `export * from "${jsEntry}";\n`, "utf8");
      const val = spawnSync(process.execPath, [cinecodeCli, "validate", "--root", dir, "--json"], { cwd: dir, encoding: "utf8" });
      assert.equal(val.status, 0, `cinecode validate failed for JS anime:\n${val.stderr}\n${val.stdout}`);
      assert.equal(JSON.parse(val.stdout).ok, true);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("create-cinecode CLI supports yarn and rejects unknown --pm with all 4 PM names", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cinecode-cli-pm-"));
  const cliPath = path.join(pkgRoot, "dist", "esm", "cli.js");
  try {
    const yarnOk = spawnSync(
      process.execPath,
      [cliPath, dir, "--template", "anime", "--pm", "yarn", "--skip-install", "--no-git", "--dry-run"],
      { encoding: "utf8" },
    );
    assert.equal(yarnOk.status, 0, yarnOk.stderr);
    assert.match(yarnOk.stdout, /cinecode\.config\.ts/);

    const badPm = spawnSync(
      process.execPath,
      [cliPath, dir, "--pm", "pipenv", "--skip-install", "--no-git", "--dry-run"],
      { encoding: "utf8" },
    );
    assert.equal(badPm.status, 2);
    assert.match(badPm.stderr, /Expected: pnpm, npm, yarn, bun\./);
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
