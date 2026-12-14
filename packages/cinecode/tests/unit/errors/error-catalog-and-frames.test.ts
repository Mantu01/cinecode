import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createError,
  ErrorCode,
  ErrorMessages,
  extractCodeFrame,
  FIX_HINTS,
  formatError,
  mapUserModuleError,
  stripAnsi,
} from "../../../dist/esm/errors/index.js";
import { assertWriteBoundary } from "../../../dist/esm/cli/gate/preflight.js";
import { resolveProjectLocation } from "../../../dist/esm/config/project.js";
import { cleanCommand } from "../../../dist/esm/cli/commands/clean.js";
import { completionCommand } from "../../../dist/esm/cli/commands/completion.js";
import { stillCommand } from "../../../dist/esm/cli/commands/still.js";
import { runReport } from "../../../dist/esm/cli/output/run-report.js";
import { ByteBudget, FrameQueue } from "../../../dist/esm/pipeline/index.js";
import type { FrameSink } from "../../../dist/esm/pipeline/strategy-sinks.js";
import { toErrorOverlay } from "../../../dist/esm/dev/hmr/overlay.js";
import { UserModuleError } from "../../../dist/esm/loader/index.js";

const UNREPLACED_PLACEHOLDER = /\{[a-zA-Z0-9_]+\}/;

test("FIX_HINTS and REMOVED_CONFIG_KEYS contain zero phantom commands or unreplaced placeholders", async () => {
  const phantom = [
    "validate --schema",
    "cinecode presets",
    "check --sort-keyframes",
    "cinecode migrate",
    "media:list",
    "cinecode health",
  ];
  for (const [code, hint] of Object.entries(FIX_HINTS)) {
    for (const bad of phantom) {
      assert.equal(hint.includes(bad), false, `${code} FIX_HINTS contains phantom command "${bad}": ${hint}`);
    }
    assert.equal(UNREPLACED_PLACEHOLDER.test(hint), false, `${code} FIX_HINTS contains raw placeholder: ${hint}`);
  }
  const { REMOVED_CONFIG_KEYS } = await import("../../../dist/esm/config/validator.js");
  for (const [key, hint] of Object.entries(REMOVED_CONFIG_KEYS)) {
    for (const bad of phantom) {
      assert.equal(hint.includes(bad), false, `${key} REMOVED_CONFIG_KEYS contains phantom "${bad}": ${hint}`);
    }
  }
  assert.ok(ErrorMessages[ErrorCode.CC1003].includes("{reason}"));
});

test("CC1008, CC1013, and CC4003 preserve detail messages without leaving unreplaced braces", () => {
  const err1008 = createError(ErrorCode.CC1008, {
    format: "mp4",
    supported: "webm-alpha",
    reason: "mp4 cannot carry alpha",
  });
  assert.match(err1008.message, /mp4 cannot carry alpha/);
  assert.equal(UNREPLACED_PLACEHOLDER.test(err1008.message), false);

  const err1013 = createError(ErrorCode.CC1013, {
    count: 2,
    reason: "Strict mode failed",
  });
  assert.match(err1013.message, /2 error\(s\)/);
  assert.match(err1013.message, /Strict mode failed/);
  assert.equal(UNREPLACED_PLACEHOLDER.test(err1013.message), false);

  const err4003Detailed = createError(ErrorCode.CC4003, { details: "worker pool terminated" });
  assert.match(err4003Detailed.message, /worker pool terminated/);
  assert.equal(UNREPLACED_PLACEHOLDER.test(err4003Detailed.message), false);

  const err4003Bare = createError(ErrorCode.CC4003);
  assert.equal(err4003Bare.message, "Render cancelled");
});

test("triggers in still, frame-queue, completion, config/project, clean, and preflight emit zero unreplaced braces", async () => {
  const root = mkdtempSync(join(tmpdir(), "cinecode-t21-"));
  try {
    const compFile = join(root, "intro.composition.ts");
    writeFileSync(compFile, "export default {};\n", "utf8");
    assert.throws(
      () => resolveProjectLocation({ cwd: root, config: compFile }),
      (err: Error & { code?: string }) => {
        assert.equal(err.code, ErrorCode.CC1002);
        assert.equal(UNREPLACED_PLACEHOLDER.test(err.message), false, err.message);
        return true;
      },
    );

    await assert.rejects(
      () => completionCommand("tcsh"),
      (err: Error & { code?: string }) => {
        assert.equal(err.code, ErrorCode.CC1014);
        assert.match(err.message, /shell/i);
        assert.match(err.message, /powershell/);
        assert.equal(UNREPLACED_PLACEHOLDER.test(err.message), false, err.message);
        return true;
      },
    );

    assert.throws(
      () =>
        assertWriteBoundary(
          join(root, "src", "out.mp4"),
          join(root, "output"),
          join(root, ".cache"),
          [],
          join(root, "src"),
        ),
      (err: Error & { code?: string }) => {
        assert.equal(err.code, ErrorCode.CC1003);
        assert.equal(UNREPLACED_PLACEHOLDER.test(err.message), false, err.message);
        return true;
      },
    );

    assert.throws(
      () =>
        assertWriteBoundary(
          join(root, "external", "out.mp4"),
          join(root, "output"),
          join(root, ".cache"),
        ),
      (err: Error & { code?: string }) => {
        assert.equal(err.code, ErrorCode.CC1003);
        assert.equal(UNREPLACED_PLACEHOLDER.test(err.message), false, err.message);
        return true;
      },
    );

    const queue = new FrameQueue(
      {
        addFrame: async () => undefined,
        finish: async () => ({ success: true, outputPath: "out.mp4", duration: 0, fileSize: 0 }),
        cancel: async () => undefined,
      } as unknown as FrameSink,
      new ByteBudget(64),
      128,
    );
    await assert.rejects(
      () => queue.enqueue({ index: 0, buffer: Buffer.alloc(128) }),
      (err: Error & { code?: string }) => {
        assert.equal(err.code, ErrorCode.CC2206);
        assert.match(err.message, /budget exceeded/i);
        assert.equal(UNREPLACED_PLACEHOLDER.test(err.message), false, err.message);
        return true;
      },
    );

    mkdirSync(join(root, "src"), { recursive: true });
    mkdirSync(join(root, "media"), { recursive: true });
    writeFileSync(
      join(root, "cinecode.config.json"),
      JSON.stringify({
        schemaVersion: 2,
        project: { entry: "./main.ts", sourceDir: "./src", mediaDir: "./media", outputDir: "./output", cacheDir: "./cache" },
        fonts: [{ family: "MissingFont", src: "missing-font.ttf" }],
      }),
      "utf8",
    );
    writeFileSync(
      join(root, "comp.json"),
      JSON.stringify({
        name: "still-probe",
        width: 32,
        height: 32,
        fps: 24,
        duration: 1,
        background: "#000000",
        audio: {},
        rootTimeline: { tracks: [] },
      }),
      "utf8",
    );
    runReport.start("still", true);
    await assert.rejects(
      () => stillCommand({ root, config: join(root, "cinecode.config.json"), file: join(root, "comp.json"), frame: 0 }),
      (err: Error & { code?: string }) => {
        assert.equal(err.code, ErrorCode.CC3006);
        assert.match(err.message, /MissingFont/);
        assert.equal(UNREPLACED_PLACEHOLDER.test(err.message), false, err.message);
        return true;
      },
    );

    runReport.start("clean", true);
    await assert.doesNotReject(() => cleanCommand({ root, config: join(root, "cinecode.config.json"), cache: true, dryRun: true }));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("extractCodeFrame renders +-2 line snippet with caret and respects color flag", () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-frame-"));
  try {
    const file = join(dir, "scene.ts");
    writeFileSync(
      file,
      [
        "const a = 1;",
        "const b = 2;",
        "const c = missingCall(a, b);",
        "const d = c + 1;",
        "export default d;",
      ].join("\n"),
      "utf8",
    );
    const plain = extractCodeFrame(file, 3, 11, { color: false });
    assert.ok(plain);
    assert.equal(plain.includes("\x1b["), false);
    const lines = plain.split("\n");
    assert.equal(lines.length, 6, "5 source lines + 1 caret line");
    assert.match(lines[0]!, /1 \| const a = 1;/);
    assert.match(lines[2]!, /^>\s*3 \| const c = missingCall\(a, b\);/);
    assert.match(lines[3]!, /\|\s{11}\^~~~/);
    assert.match(lines[5]!, /5 \| export default d;/);

    const colored = extractCodeFrame(file, 3, 11, { color: true });
    assert.ok(colored && colored.includes("\x1b["));
    assert.equal(stripAnsi(colored), plain);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mapUserModuleError and toErrorOverlay share CC1006/CC1009/CC1010 mapping and codeFrame", () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-usermod-"));
  try {
    const file = join(dir, "main.ts");
    writeFileSync(
      file,
      [
        "const title = 'hello';",
        "enum BadEnum { A = 1 }",
        "export default { title };",
      ].join("\n"),
      "utf8",
    );

    const syntaxCause = new SyntaxError("enum is not supported in erasable mode");
    syntaxCause.stack = `SyntaxError: enum\n    at file:///${file.replace(/\\/g, "/")}:2:1`;
    const syntaxErr = new UserModuleError("USER_MODULE_UNSUPPORTED_SYNTAX", file, "Cannot load", syntaxCause);
    const mappedSyntax = mapUserModuleError(syntaxErr);
    assert.equal(mappedSyntax.code, ErrorCode.CC1006);
    assert.equal(mappedSyntax.location?.line, 2);
    assert.equal(mappedSyntax.location?.column, 1);
    assert.ok(mappedSyntax.codeFrame?.includes("enum BadEnum"));

    const overlay = toErrorOverlay(syntaxErr);
    assert.equal(overlay.code, ErrorCode.CC1006);
    assert.equal(overlay.line, 2);
    assert.equal(overlay.column, 1);
    assert.ok(overlay.codeFrame?.includes("enum BadEnum"));

    const missingErr = new UserModuleError("USER_MODULE_IMPORT_NOT_FOUND", file, "Cannot find module './missing.js'");
    assert.equal(mapUserModuleError(missingErr).code, ErrorCode.CC1009);
    assert.equal(toErrorOverlay(missingErr).code, ErrorCode.CC1009);

    const runtimeCause = new Error("boom inside scene");
    runtimeCause.stack = `Error: boom inside scene\n    at build (${file}:3:16)`;
    const runtimeErr = new UserModuleError("USER_MODULE_LOAD_FAILED", file, "Runtime boom", runtimeCause);
    const mappedRuntime = mapUserModuleError(runtimeErr);
    assert.equal(mappedRuntime.code, ErrorCode.CC1010);
    assert.equal(mappedRuntime.location?.line, 3);
    assert.equal(mappedRuntime.location?.column, 16);

    const formattedPlain = formatError(mappedRuntime, true, false);
    assert.equal(formattedPlain.includes("\x1b["), false);
    assert.match(formattedPlain, /export default \{ title \};/);
    assert.match(formattedPlain, /boom inside scene/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
