import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, after } from "node:test";
import { fileURLToPath } from "node:url";
import { EXIT_CODES, exitCodeForError } from "../../../dist/esm/errors/exit-codes.js";
import { runReport, validateMachineReport, type MachineReport } from "../../../dist/esm/cli/output/run-report.js";
import { recordDegradation } from "../../../dist/esm/errors/degradations.js";
import { createError, ErrorCode } from "../../../dist/esm/errors/index.js";
import { createMediaCache } from "../../../dist/esm/media/cache.js";
import { createMediaResolver } from "../../../dist/esm/media/resolver.js";
import { muxError } from "../../../dist/esm/pipeline/index.js";

const trackedTempDirs: string[] = [];
function trackTempDir(dir: string): string {
  trackedTempDirs.push(dir);
  return dir;
}
after(() => {
  while (trackedTempDirs.length > 0) rmSync(trackedTempDirs.pop()!, { recursive: true, force: true });
});

const cliEntry = fileURLToPath(new URL("../../../dist/esm/cli/main.js", import.meta.url));
const checker = fileURLToPath(new URL("../../../../../scripts/gate/silent-catches.mjs", import.meta.url));

function project(files: Record<string, string>): string {
  const dir = trackTempDir(mkdtempSync(join(tmpdir(), "cinecode-errors-")));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

function run(dir: string, args: string[]) {
  const result = spawnSync(process.execPath, [cliEntry, ...args], { cwd: dir, encoding: "utf8" });
  return { status: result.status ?? -1, out: result.stdout, err: result.stderr };
}

function parseMachine(out: string): MachineReport {
  const report = JSON.parse(out) as MachineReport;
  assert.deepEqual(validateMachineReport(report), []);
  return report;
}

const CONFIG = JSON.stringify({
  schemaVersion: 2,
  project: { entry: "./main.ts", sourceDir: "./src", outputDir: "./output", cacheDir: "./cache" },
});

const COMPOSITION = JSON.stringify({
  name: "probe",
  width: 32,
  height: 32,
  fps: 1,
  duration: 1,
  background: "#000000",
  audio: {},
  rootTimeline: { tracks: [] },
});

test("malformed config is a coded error naming the resolved path", () => {
  const dir = project({ "cinecode.config.json": "{ not json" });
  const configPath = join(dir, "cinecode.config.json");
  const result = run(dir, ["check", "--config", configPath]);
  assert.equal(result.status, EXIT_CODES.validation);
  assert.match(result.err, /\[CC1006\]/);
  assert.ok(result.err.includes(configPath), result.err);
});

test("missing entry, missing media and unsupported format are coded", async () => {
  const missingEntry = run(project({}), ["still", "--file", "missing.ts"]);
  assert.equal(missingEntry.status, EXIT_CODES.validation);
  assert.match(missingEntry.err, /\[CC1009\]/);
  assert.match(missingEntry.err, /missing\.ts/);

  const dir = project({});
  const cache = createMediaCache(join(dir, "cache"));
  await cache.initialize();
  const resolver = createMediaResolver({ sourceDir: dir, cache });
  await resolver.initialize();
  const mediaError = await resolver.resolve("absent.png").catch((error: unknown) => error);
  assert.equal((mediaError as { code: string }).code, "CC2001");
  assert.equal((mediaError as { location: { file: string } }).location.file, resolve(dir, "absent.png"));

  const format = run(project({ "composition.json": COMPOSITION }), [
    "still",
    "--file",
    "composition.json",
    "--format",
    "bogus",
  ]);
  assert.equal(format.status, EXIT_CODES.validation);
  assert.match(format.err, /\[CC1008\]/);
});

test("failed mux maps to a coded runtime error", () => {
  const error = muxError("ffmpeg exited 1", "out.mp4");
  assert.equal(error.code, ErrorCode.CC4005);
  assert.equal(error.location?.file, "out.mp4");
  assert.equal(exitCodeForError(error.code), EXIT_CODES.runtime);
});

test("a degradation is recorded in human summary and machine output", () => {
  runReport.start("probe", true);
  recordDegradation({
    code: "CC4007",
    what: "cached frame discarded",
    reason: "object file was truncated",
    input: "cache/objects/aa/bb/hash.raw",
    instead: "the frame is re-rendered",
  });
  const report = runReport.finish();
  assert.equal(report.degraded, true);
  assert.equal(report.degradations.length, 1);
  assert.match(runReport.summary(report), /Run degraded/);
  assert.deepEqual(validateMachineReport(report), []);
});

test("informational commands print text and emit no machine envelope", () => {
  const dir = project({});
  for (const args of [["--version"], ["--licence"]]) {
    const result = run(dir, args);
    assert.equal(result.status, EXIT_CODES.success, result.err);
    assert.equal(result.err, "");
    assert.doesNotMatch(result.out, /"schemaVersion"/);
    assert.ok(result.out.trim().length > 0);
  }
  const explainRes = run(dir, ["explain", "CC4012", "--json"]);
  assert.equal(explainRes.status, EXIT_CODES.success, explainRes.err);
  const report = parseMachine(explainRes.out);
  assert.equal(report.ok, true);
  assert.equal(report.command, "explain");
});

test("a degraded run appears in machine output and its error record", () => {
  const dir = project({ "cinecode.config.json": CONFIG, "main.ts": 'throw new Error("manifest boom");\n' });
  const result = run(dir, ["check", "--json", "--config", "cinecode.config.json"]);
  assert.equal(result.status, EXIT_CODES.validation, result.err);
  const report = parseMachine(result.out);
  assert.equal(report.ok, false);
  assert.equal(report.degraded, true);
  assert.ok(report.degradations.length > 0);
  assert.ok(report.error?.code);
  assert.match(result.err, /Run degraded/);
});

test("a command that requests an artifact cannot finish without one", () => {
  runReport.start("probe", true);
  runReport.expectArtifact("video");
  assert.throws(
    () => runReport.finish(),
    (error: unknown) => (error as { code?: string }).code === ErrorCode.CC4004,
  );

  runReport.start("probe", true);
  runReport.expectArtifact("image");
  assert.throws(
    () => runReport.finish(),
    (error: unknown) => (error as { code?: string }).code === ErrorCode.CC4004,
  );
});

test("the silent-catch check rejects a discarded error", () => {
  const dir = project({ "probe.ts": "try {\n  run();\n} catch {}\n" });
  const result = spawnSync(process.execPath, [checker, join(dir, "probe.ts")], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /discarded without a code/);
});

test("every coded failure carries a location, a hint and an optional cause", () => {
  const cause = new Error("root cause");
  const error = createError(
    ErrorCode.CC4005,
    { reason: "ffmpeg exited 1" },
    { location: { file: "out.mp4" }, cause },
  );
  assert.equal(error.code, ErrorCode.CC4005);
  assert.equal(error.location?.file, "out.mp4");
  assert.equal(error.cause, cause);
  assert.ok(error.fixHint);
  assert.equal(error.severity, "error");
});

test("CLI UserModuleError renders CC1006/CC1009/CC1010, 5-line code frame, verbose stack, and JSON envelope", async () => {
  const { runCli } = await import("../../../dist/esm/cli/program.js");

  const enumDir = project({
    "cinecode.config.json": CONFIG,
    "main.ts": [
      "const header = 'cinecode';",
      "enum NonErasable { A = 1 }",
      "export default { header, NonErasable };",
    ].join("\n"),
  });
  const enumErr: string[] = [];
  const enumOut: string[] = [];
  const enumCode = await runCli(["node", "cinecode", "validate", "--root", enumDir, "--config", join(enumDir, "cinecode.config.json")], {
    cwd: enumDir,
    stderrIsTTY: false,
    stdout: (s) => enumOut.push(s),
    stderr: (s) => enumErr.push(s),
  });
  assert.equal(enumCode, EXIT_CODES.validation);
  const enumStderr = enumErr.join("\n");
  assert.match(enumStderr, /\[CC1006\]/);
  assert.equal(enumStderr.includes("\x1b["), false, "non-TTY stderr must omit ANSI codes");

  const runtimeDir = project({
    "cinecode.config.json": CONFIG,
    "main.ts": [
      "const a = 1;",
      "const b = 2;",
      'throw new Error("manifest runtime boom");',
      "const c = 3;",
      "export default { a, b, c };",
    ].join("\n"),
  });
  const errBuf: string[] = [];
  const runtimeCode = await runCli(["node", "cinecode", "validate", "--root", runtimeDir, "--config", join(runtimeDir, "cinecode.config.json"), "--verbose"], {
    cwd: runtimeDir,
    stderrIsTTY: false,
    stdout: () => {},
    stderr: (s) => errBuf.push(s),
  });
  assert.equal(runtimeCode, EXIT_CODES.validation);
  const human = errBuf.join("\n");
  assert.match(human, /\[CC1010\]/);
  assert.match(human, /main\.ts:3:/);
  assert.match(human, /3 \| throw new Error\("manifest runtime boom"\);/);
  assert.match(human, /\^~~~/);
  assert.match(human, /manifest runtime boom/);
  assert.equal(human.includes("\x1b["), false);

  const jsonRes = run(runtimeDir, ["check", "--json", "--config", "cinecode.config.json"]);
  assert.equal(jsonRes.status, EXIT_CODES.validation);
  const env = parseMachine(jsonRes.out);
  assert.equal(env.error?.code, "CC1010");
  assert.ok(env.error?.codeFrame?.includes('throw new Error("manifest runtime boom")'));
  assert.equal((env.error?.location as { line?: number } | undefined)?.line, 3);

  const importDir = project({
    "cinecode.config.json": CONFIG,
    "main.ts": 'import { missingThing } from "./nonexistent.js";\nexport default missingThing;\n',
  });
  const importRes = run(importDir, ["check", "--json", "--config", "cinecode.config.json"]);
  assert.equal(importRes.status, EXIT_CODES.validation);
  const importEnv = parseMachine(importRes.out);
  assert.equal(importEnv.error?.code, "CC1009");

  const fileDir = project({
    "comp.ts": 'const ok = 1;\nenum Bad { X = 1 }\nexport default { ok, Bad };\n',
  });
  const fileErr: string[] = [];
  const fileCode = await runCli(["node", "cinecode", "still", "--file", join(fileDir, "comp.ts")], {
    cwd: fileDir,
    stderrIsTTY: false,
    stdout: () => {},
    stderr: (s) => fileErr.push(s),
  });
  assert.equal(fileCode, EXIT_CODES.validation);
  assert.match(fileErr.join("\n"), /\[CC1006\]/);
  assert.match(fileErr.join("\n"), /enum Bad/);
});
