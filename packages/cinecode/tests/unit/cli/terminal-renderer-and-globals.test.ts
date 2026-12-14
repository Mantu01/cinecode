import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { MACHINE_SCHEMA_VERSION } from "../../../dist/esm/contracts.js";
import { runCli } from "../../../dist/esm/cli/program.js";
import { supportsUnicode, TerminalRenderer } from "../../../dist/esm/cli/output/terminal-ui.js";
import { EXIT_CODES } from "../../../dist/esm/cli/shared/exit-codes.js";

function captureCli(
  argv: readonly string[],
  opts: { cwd?: string; stderrIsTTY?: boolean } = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  const out: string[] = [];
  const err: string[] = [];
  return runCli(argv, {
    cwd: opts.cwd,
    stderrIsTTY: opts.stderrIsTTY ?? false,
    stdout: (chunk) => void out.push(chunk),
    stderr: (chunk) => void err.push(chunk),
  }).then((code) => ({ code, stdout: out.join(""), stderr: err.join("") }));
}

function makeTempProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-p8-glob-"));
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });
  mkdirSync(join(dir, "output"), { recursive: true });
  mkdirSync(join(dir, ".cinecode", "cache"), { recursive: true });
  writeFileSync(
    join(dir, "cinecode.config.ts"),
    'export default { schemaVersion: 2, video: { width: 320, height: 180, fps: 24 } };\n',
  );
  writeFileSync(
    join(dir, "main.ts"),
    'export default { name: "demo", duration: 1, rootTimeline: { tracks: [{ clips: [{ type: "solid", color: "#112233" }] }] } };\n',
  );
  return dir;
}

test("TerminalRenderer omits CR and ANSI in non-TTY and emits clean milestones", () => {
  const stderrChunks: string[] = [];
  let fakeNow = 0;
  const renderer = new TerminalRenderer({
    stderrWrite: (s) => void stderrChunks.push(s),
    stderrIsTTY: false,
    now: () => fakeNow,
  });

  renderer.startSpinner("Loading assets...");
  renderer.updateProgress({ phase: "rendering", current: 1, total: 10, fps: 12 });
  fakeNow = 1000;
  renderer.updateProgress({ phase: "rendering", current: 2, total: 10, fps: 12 });
  renderer.printLine("warning: soft fallback");
  fakeNow = 7000;
  renderer.updateProgress({ phase: "rendering", current: 8, total: 10, fps: 12 });
  renderer.updateProgress({ phase: "rendering", current: 10, total: 10, fps: 12 });
  renderer.finishProgress();

  const text = stderrChunks.join("");
  assert.equal(text.includes("\r"), false, "CI/non-TTY must never emit CR");
  assert.equal(text.includes("\x1b["), false, "CI/non-TTY must never emit ANSI CSI");
  assert.match(text, /\[RENDERING\] 10%/);
  assert.match(text, /warning: soft fallback/);
  assert.match(text, /\[RENDERING\] 100%/);
});

test("TerminalRenderer clears live TTY viewport before warnings and supports ASCII fallback", () => {
  const legacySupport = supportsUnicode({ TERM: "xterm" } as NodeJS.ProcessEnv, "win32");
  const wtSupport = supportsUnicode({ WT_SESSION: "1" } as NodeJS.ProcessEnv, "win32");
  assert.equal(legacySupport, false);
  assert.equal(wtSupport, true);

  const stderrChunks: string[] = [];
  const renderer = new TerminalRenderer({
    stderrWrite: (s) => void stderrChunks.push(s),
    stderrIsTTY: true,
    platform: "win32",
    env: {} as NodeJS.ProcessEnv,
    refreshIntervalMs: 0,
    columns: 90,
  });

  renderer.updateProgress({ phase: "rendering", current: 5, total: 10, message: "halfway" });
  renderer.printLine("mid-render warning");
  renderer.finishProgress();

  const joined = stderrChunks.join("");
  assert.ok(joined.includes("#"), "Legacy Windows TTY should use ASCII progress bar");
  assert.ok(joined.includes("\x1b[K"), "Live TTY should clear viewport cleanly before printing lines");
  assert.ok(joined.includes("mid-render warning\n"));
});

test("Entry routing: zero-arg cinecode prints help, -v/-V differ, license --json, health human mode, and --all gating", async () => {
  const bare = await captureCli(["node", "cinecode"]);
  assert.equal(bare.code, EXIT_CODES.success);
  assert.match(bare.stdout, /Cinecode v/);
  assert.match(bare.stdout, /Usage: cinecode/);

  const verShort = await captureCli(["node", "cinecode", "-V"]);
  assert.equal(verShort.code, EXIT_CODES.success);
  assert.match(verShort.stdout.trim(), /^\d+\.\d+\.\d+/);

  const licJson = await captureCli(["node", "cinecode", "--licence", "--json"]);
  assert.equal(licJson.code, EXIT_CODES.success);
  const licEnv = JSON.parse(licJson.stdout);
  assert.equal(licEnv.schemaVersion, MACHINE_SCHEMA_VERSION);
  assert.equal(licEnv.ok, true);
  assert.equal(licEnv.result.license, "MIT");

  const licCmdJson = await captureCli(["node", "cinecode", "license", "--json"]);
  assert.equal(licCmdJson.code, EXIT_CODES.success);
  assert.equal(JSON.parse(licCmdJson.stdout).result.spdx, "MIT");

  const licQuiet = await captureCli(["node", "cinecode", "--quiet", "license"]);
  assert.equal(licQuiet.code, EXIT_CODES.success);
  assert.equal(licQuiet.stderr, "");
  assert.equal(licQuiet.stdout, "");

  const healthHuman = await captureCli(["node", "cinecode", "health"]);
  assert.equal(healthHuman.stdout, "", "health alias must no longer force JSON onto stdout");
  assert.match(healthHuman.stderr, /Cinecode Doctor/);

  const badAll = await captureCli(["node", "cinecode", "--all", "still"]);
  assert.equal(badAll.code, EXIT_CODES.usage);
  assert.match(badAll.stderr, /--all/);
});

test("Global flags: --log-level, --events (stderr and file), and --set override precedence", async () => {
  const dir = makeTempProject();
  const eventsPath = join(dir, ".cinecode", "events.ndjson");
  try {
    const badLevel = await captureCli(["node", "cinecode", "--log-level", "bogus", "license"], { cwd: dir });
    assert.equal(badLevel.code, EXIT_CODES.usage);

    const silentJson = await captureCli(["node", "cinecode", "--log-level=silent", "--json", "license"], { cwd: dir });
    assert.equal(silentJson.code, EXIT_CODES.success);
    assert.equal(silentJson.stderr, "");
    assert.equal(JSON.parse(silentJson.stdout).ok, true);

    const evRes = await captureCli(
      ["node", "cinecode", "still", "--root", dir, "--events", eventsPath, "--json"],
      { cwd: dir },
    );
    assert.equal(evRes.code, EXIT_CODES.success, evRes.stderr);
    const outEnv = JSON.parse(evRes.stdout);
    assert.equal(outEnv.ok, true);
    assert.ok(existsSync(eventsPath));
    const lines = readFileSync(eventsPath, "utf8").trim().split(/\r?\n/).map((l) => JSON.parse(l) as { type: string });
    assert.ok(lines.some((e) => e.type === "start"));
    assert.ok(lines.some((e) => e.type === "done"));

    const setPlan = await captureCli(
      ["node", "cinecode", "render", "--root", dir, "--set", "render.fps=60", "--explain", "--json"],
      { cwd: dir },
    );
    assert.equal(setPlan.code, EXIT_CODES.success, setPlan.stderr);
    const setEnv = JSON.parse(setPlan.stdout);
    assert.equal(setEnv.ok, true);
    assert.equal(setEnv.result.explain.parameters.fps.value, 60);

    const flagWins = await captureCli(
      ["node", "cinecode", "render", "--root", dir, "--set", "render.fps=60", "--fps", "30", "--explain", "--json"],
      { cwd: dir },
    );
    assert.equal(flagWins.code, EXIT_CODES.success, flagWins.stderr);
    const flagEnv = JSON.parse(flagWins.stdout);
    assert.equal(flagEnv.result.explain.parameters.fps.value, 30);

    const badSet = await captureCli(["node", "cinecode", "--set", "not-valid-pair", "license"], { cwd: dir });
    assert.equal(badSet.code, EXIT_CODES.usage);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
