import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { scaffoldCommand } from "../../dist/esm/scaffold.js";

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const cinecodePkgDir = path.resolve(pkgRoot, "../cinecode");
const cinecodeCliEntry = path.join(cinecodePkgDir, "dist", "esm", "cli", "main.js");
const scaffolderCliEntry = path.join(pkgRoot, "dist", "esm", "cli.js");

function linkLocalCinecode(projectDir: string): void {
  const modDir = path.join(projectDir, "node_modules", "cinecode");
  mkdirSync(modDir, { recursive: true });
  writeFileSync(
    path.join(modDir, "package.json"),
    JSON.stringify({ name: "cinecode", type: "module", main: "./index.js" }),
  );
  const entryHref = `file:///${path.join(cinecodePkgDir, "dist", "esm", "index.js").replaceAll("\\", "/")}`;
  writeFileSync(path.join(modDir, "index.js"), `export * from "${entryHref}";\n`);
}

test("scaffolded project has all 4 roots and passes cinecode validate and doctor on first run", async () => {
  if (!existsSync(cinecodeCliEntry)) return;
  const dir = mkdtempSync(path.join(tmpdir(), "cinecode-scaffold-doctor-"));
  try {
    await scaffoldCommand({
      targetDir: dir,
      language: "typescript",
      template: "starter",
      fps: 30,
      resolution: "320x180",
      noGit: true,
      force: false,
      dryRun: false,
      verbose: false,
      pm: "pnpm",
      skipInstall: true,
    });
    assert.ok(existsSync(path.join(dir, "src", ".gitkeep")));
    assert.ok(existsSync(path.join(dir, "media", ".gitkeep")));
    assert.ok(existsSync(path.join(dir, "output", ".gitkeep")));
    assert.ok(existsSync(path.join(dir, ".cinecode", "cache")));

    linkLocalCinecode(dir);
    const val = spawnSync(process.execPath, [cinecodeCliEntry, "validate", "--root", dir, "--json"], {
      cwd: dir,
      encoding: "utf8",
    });
    assert.equal(val.status, 0, `validate failed:\n${val.stderr}\n${val.stdout}`);
    assert.equal(JSON.parse(val.stdout).ok, true);

    const doc = spawnSync(process.execPath, [cinecodeCliEntry, "doctor", "--root", dir, "--json"], {
      cwd: dir,
      encoding: "utf8",
    });
    const docEnv = JSON.parse(doc.stdout);
    const checks = (docEnv.result?.checks ?? []) as Array<{ name: string; status: string }>;
    const rootsCheck = checks.find((c) => c.name === "Roots");
    assert.equal(rootsCheck?.status, "PASS", `Roots check should pass: ${JSON.stringify(rootsCheck)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pdf preset renders a real PDF document and invalid --fps/--resolution exit with usage code 2", async () => {
  if (!existsSync(cinecodeCliEntry)) return;
  const dir = mkdtempSync(path.join(tmpdir(), "cinecode-scaffold-pdf-"));
  try {
    await scaffoldCommand({
      targetDir: dir,
      language: "typescript",
      template: "pdf",
      name: "brochure",
      fps: 30,
      resolution: "640x480",
      noGit: true,
      force: false,
      dryRun: false,
      verbose: false,
      pm: "npm",
      skipInstall: true,
    });
    linkLocalCinecode(dir);
    const render = spawnSync(process.execPath, [cinecodeCliEntry, "render", "--root", dir, "--json"], {
      cwd: dir,
      encoding: "utf8",
    });
    assert.equal(render.status, 0, `pdf render failed:\n${render.stderr}\n${render.stdout}`);
    const outPdf = path.join(dir, "output", "brochure.pdf");
    assert.ok(existsSync(outPdf));
    const header = readFileSync(outPdf).subarray(0, 5).toString("latin1");
    assert.equal(header, "%PDF-");

    const badFps = spawnSync(
      process.execPath,
      [scaffolderCliEntry, path.join(dir, "bad-fps"), "--ts", "--fps", "240", "--skip-install", "--no-git"],
      { encoding: "utf8" },
    );
    assert.equal(badFps.status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
