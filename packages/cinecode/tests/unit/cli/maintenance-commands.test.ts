import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runCli } from "../../../dist/esm/cli/program.js";
import { collectHealthReport } from "../../../dist/esm/cli/shared/health/index.js";
import { EXIT_CODES } from "../../../dist/esm/errors/exit-codes.js";

function captureCli(argv: readonly string[], cwd?: string): Promise<{ code: number; stdout: string; stderr: string }> {
  const out: string[] = [];
  const err: string[] = [];
  return runCli(argv, {
    cwd,
    stderrIsTTY: false,
    stdout: (chunk) => void out.push(chunk),
    stderr: (chunk) => void err.push(chunk),
  }).then((code) => ({ code, stdout: out.join(""), stderr: err.join("") }));
}

function makeProject(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-cmds-"));
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });
  mkdirSync(join(dir, "output"), { recursive: true });
  mkdirSync(join(dir, ".cinecode", "cache"), { recursive: true });
  writeFileSync(
    join(dir, "cinecode.config.ts"),
    'export default { schemaVersion: 2, video: { width: 120, height: 80, fps: 10 } };\n',
  );
  writeFileSync(
    join(dir, "main.ts"),
    'export default { ir: "1", name: "sample", size: "120x80", fps: 10, duration: "0.4s", tracks: [{ id: "main", clips: [{ type: "solid", color: "#2563eb" }] }] };\n',
  );
  for (const [rel, content] of Object.entries(files)) {
    writeFileSync(join(dir, rel), content);
  }
  return dir;
}

test("doctor surfaces config syntax failures and --fix creates missing roots", async () => {
  const dir = makeProject();
  try {
    rmSync(join(dir, "src"), { recursive: true, force: true });
    rmSync(join(dir, "media"), { recursive: true, force: true });
    const fixed = await captureCli(["node", "cinecode", "doctor", "--fix", "--root", dir, "--json"], dir);
    const fixEnv = JSON.parse(fixed.stdout);
    assert.ok(existsSync(join(dir, "src")));
    assert.ok(existsSync(join(dir, "media")));
    assert.ok(Array.isArray(fixEnv.result.fix.created) && fixEnv.result.fix.created.length >= 2);

    writeFileSync(join(dir, "cinecode.json"), "{ invalid json");
    const broken = await captureCli(["node", "cinecode", "doctor", "--config", join(dir, "cinecode.json"), "--json"], dir);
    assert.notEqual(broken.code, EXIT_CODES.success);
    const errEnv = JSON.parse(broken.stdout);
    assert.equal(errEnv.ok, false);
    const checks = (errEnv.result?.checks ?? []) as Array<{ name: string; status: string }>;
    assert.ok(checks.some((c) => c.name === "Project" && c.status === "FAIL"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("clean --prune-stale-days 0 succeeds while negative fails; media list --out writes filtered entries", async () => {
  const dir = makeProject();
  try {
    const cleanZero = await captureCli(["node", "cinecode", "clean", "--prune-stale-days", "0", "--dry-run", "--root", dir, "--json"], dir);
    assert.equal(cleanZero.code, EXIT_CODES.success, cleanZero.stderr);

    const cleanNeg = await captureCli(["node", "cinecode", "clean", "--prune-stale-days", "-1", "--root", dir, "--json"], dir);
    assert.equal(cleanNeg.code, EXIT_CODES.usage);

    writeFileSync(join(dir, "media", "logo.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>');
    writeFileSync(join(dir, "media", "keep.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>');
    const listOut = join(dir, "output", "filtered-media.json");
    const listRes = await captureCli(["node", "cinecode", "media", "list", "--only", "logo", "--out", listOut, "--root", dir, "--json"], dir);
    assert.equal(listRes.code, EXIT_CODES.success, listRes.stderr);
    const written = JSON.parse(readFileSync(listOut, "utf8")) as Array<{ name: string }>;
    assert.equal(written.length, 1);
    assert.equal(written[0]?.name, "logo.svg");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("inspect validates --frame/--time and missing --artifact; compare works without project and fails with exit 1", async () => {
  const dir = makeProject();
  const standaloneDir = mkdtempSync(join(tmpdir(), "cinecode-standalone-"));
  try {
    const conflict = await captureCli(["node", "cinecode", "inspect", "--frame", "0", "--time", "0.1s", "--root", dir, "--json"], dir);
    assert.equal(conflict.code, EXIT_CODES.usage);

    const missingArt = await captureCli(["node", "cinecode", "inspect", "--artifact", join(dir, "missing.mp4"), "--root", dir, "--json"], dir);
    assert.notEqual(missingArt.code, EXIT_CODES.success);

    const compA = join(standaloneDir, "a.ts");
    const compB = join(standaloneDir, "b.ts");
    const compC = join(standaloneDir, "c.ts");
    writeFileSync(compA, 'export default { name: "a", width: 64, height: 64, fps: 10, duration: 0.2, rootTimeline: { tracks: [{ clips: [{ type: "solid", color: "#ff0000" }] }] } };\n');
    writeFileSync(compB, 'export default { name: "b", width: 64, height: 64, fps: 10, duration: 0.2, rootTimeline: { tracks: [{ clips: [{ type: "solid", color: "#00ff00" }] }] } };\n');
    writeFileSync(compC, 'export default { name: "c", width: 128, height: 64, fps: 10, duration: 0.2, rootTimeline: { tracks: [{ clips: [{ type: "solid", color: "#ff0000" }] }] } };\n');

    const cmpDiff = await captureCli(["node", "cinecode", "compare", compA, compB, "--frames", "1", "--fail-on-difference", "--json"], standaloneDir);
    assert.equal(cmpDiff.code, EXIT_CODES.runtime, `expected exit 1, got ${cmpDiff.code}: ${cmpDiff.stderr}`);

    const cmpMismatch = await captureCli(["node", "cinecode", "compare", compA, compC, "--frames", "1", "--json"], standaloneDir);
    assert.notEqual(cmpMismatch.code, EXIT_CODES.success);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(standaloneDir, { recursive: true, force: true });
  }
});

test("export supports multi-page capped SVG, render --profile/--strict and conflict checks", async () => {
  const dir = makeProject();
  try {
    const svgOut = join(dir, "output", "frame.svg");
    const svgRes = await captureCli(
      ["node", "cinecode", "export", "--target", "svg", "--pages", "0-3", "--max-pages", "2", "--out", svgOut, "--root", dir, "--json"],
      dir,
    );
    assert.equal(svgRes.code, EXIT_CODES.success, svgRes.stderr);
    const svgEnv = JSON.parse(svgRes.stdout);
    assert.equal(svgEnv.result.assetStats.pages, 2);
    assert.ok(existsSync(svgOut));
    assert.ok(existsSync(join(dir, "output", "frame-page-2.svg")));

    const conflictRender = await captureCli(["node", "cinecode", "render", "--fresh", "--resume", "--root", dir, "--json"], dir);
    assert.equal(conflictRender.code, EXIT_CODES.usage);

    const profRes = await captureCli(
      ["node", "cinecode", "render", "--format", "png", "--frames", "0-0", "--profile", "--root", dir, "--json"],
      dir,
    );
    assert.equal(profRes.code, EXIT_CODES.success, profRes.stderr);
    const profEnv = JSON.parse(profRes.stdout);
    assert.ok(profEnv.result.profile?.targets?.length >= 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("cinecode test snapshots, verifies SSIM/PSNR/SHA-256, writes HTML diff report, and fails on visual change", async () => {
  const dir = makeProject();
  try {
    const update = await captureCli(
      ["node", "cinecode", "test", "--root", dir, "--frames", "2", "--update-snapshots", "--json"],
      dir,
    );
    assert.equal(update.code, EXIT_CODES.success, update.stderr);
    const updateEnv = JSON.parse(update.stdout);
    assert.equal(updateEnv.result.updated, 2);

    const reportHtml = join(dir, "output", "visual-diff.html");
    const pass = await captureCli(
      ["node", "cinecode", "test", "--root", dir, "--frames", "2", "--report-html", reportHtml, "--json"],
      dir,
    );
    assert.equal(pass.code, EXIT_CODES.success, pass.stderr);
    const passEnv = JSON.parse(pass.stdout);
    assert.equal(passEnv.result.passed, 2);
    assert.equal(passEnv.result.failed, 0);
    assert.equal(passEnv.result.cases[0].sha256Match, true);
    assert.equal(passEnv.result.cases[0].ssim, 1);
    assert.ok(existsSync(reportHtml));
    assert.match(readFileSync(reportHtml, "utf8"), /Cinecode Test Report/);

    writeFileSync(
      join(dir, "main.ts"),
      'export default { ir: "1", name: "sample", size: "120x80", fps: 10, duration: "0.4s", tracks: [{ id: "main", clips: [{ type: "solid", color: "#ef4444" }] }] };\n',
    );
    const fail = await captureCli(
      ["node", "cinecode", "test", "--root", dir, "--frames", "2", "--json"],
      dir,
    );
    assert.notEqual(fail.code, EXIT_CODES.success);
    const failEnv = JSON.parse(fail.stdout);
    assert.equal(failEnv.ok, false);
    assert.equal(failEnv.result.failed, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("health probe reports real facts offline without network", async () => {
  const report = await collectHealthReport(null);
  assert.ok(report.ffmpeg);
  assert.ok(typeof report.ffmpeg.version === "string");
  assert.ok(report.node);
  assert.ok(report.node.compatible);
  assert.ok(report.workers.available > 0);
  assert.ok(report.diskSpace);
  assert.ok(report.gpu.available);
});
