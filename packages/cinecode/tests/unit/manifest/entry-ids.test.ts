import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, after } from "node:test";
import { ErrorCode } from "../../../dist/esm/errors/index.js";
import { normalizeConfig } from "../../../dist/esm/config/schema.js";
import { assertIdPathInside, idRule, validateManifestIds } from "../../../dist/esm/manifest/ids.js";
import { findEntry } from "../../../dist/esm/manifest/index.js";
import { validateManifestDocument } from "../../../dist/esm/manifest/validation.js";

const trackedTempDirs: string[] = [];
function trackTempDir(dir: string): string {
  trackedTempDirs.push(dir);
  return dir;
}
after(() => {
  while (trackedTempDirs.length > 0) rmSync(trackedTempDirs.pop()!, { recursive: true, force: true });
});

const config = normalizeConfig({ schemaVersion: 2, video: { width: 32, height: 32, fps: 1 } });

function project(files: Record<string, string> = {}): string {
  const root = trackTempDir(mkdtempSync(join(tmpdir(), "cinecode-ids-")));
  writeFileSync(
    join(root, "cinecode.json"),
    JSON.stringify({ schemaVersion: 2, project: { entry: "./main.ts" }, video: { width: 32, height: 32, fps: 1 } }),
  );
  mkdirSync(join(root, "src"), { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const filePath = join(root, name);
    mkdirSync(join(filePath, ".."), { recursive: true });
    writeFileSync(filePath, content);
  }
  return root;
}

test("hostile ids fail with the violated rule named", () => {
  const cases: Array<[string, RegExp]> = [
    ["../evil", /path separator/],
    ["a/b", /path separator/],
    ["a\\b", /path separator/],
    ["/abs", /absolute path|path separator/],
    ["C:evil", /drive letter/],
    ["..", /parent-traversal/],
    ["CON", /reserved Windows device name/],
    ["aux.png", /reserved Windows device name/],
    ["a\u0001b", /control character/],
    ["name.", /ends with a dot or space/],
    ["name ", /ends with a dot or space/],
    ["a<b", /illegal on Windows/],
    ["", /empty/],
  ];
  for (const [id, expected] of cases) {
    const rule = idRule(id);
    assert.ok(rule, `rejects ${JSON.stringify(id)}`);
    assert.match(rule, expected, id);
  }
  assert.equal(idRule("café-01"), "it must contain only lowercase letters, digits, and dashes");
  assert.equal(idRule("intro-2"), null);
});

test("ids reach the manifest error with entry kind, id and rule", async () => {
  const root = project();
  const result = await validateManifestDocument(
    { images: [{ id: "../escape", file: "./img.ts" }], scenes: [{ id: "CON", file: "./s.ts" }] },
    { rootDir: root, manifestPath: join(root, "main.ts"), config },
  );
  const messages = result.errors.map((error) => error.message).join("\n");
  assert.match(messages, /images "\.\.\/escape" is not a filesystem-safe id: it contains a path separator/);
  assert.match(messages, /scenes "CON" is not a filesystem-safe id: it is the reserved Windows device name "CON"/);
  const idErrors = result.errors.filter((error) => /filesystem-safe/.test(error.message));
  assert.equal(idErrors.length, 2);
  assert.ok(idErrors.every((error) => error.code === ErrorCode.CC1003));
});

test("case-only duplicates are rejected across collections", async () => {
  const root = project({ "s.ts": "export default { tracks: [] };\n" });
  const result = await validateManifestDocument(
    { scenes: [{ id: "Intro", file: "./s.ts" }], timelines: [{ id: "intro", sceneRefs: ["Intro"] }] },
    { rootDir: root, manifestPath: join(root, "main.ts"), config },
  );
  const duplicate = result.errors.find((error) => /duplicate id/.test(error.message));
  assert.ok(duplicate, result.errors.map((error) => error.message).join("\n"));
  assert.match(duplicate.message, /case-insensitively/);
  assert.equal(duplicate.code, ErrorCode.CC1003);
});

test("command-line selector ids are validated with the same rule", () => {
  assert.throws(
    () => findEntry([{ id: "ok" }], "../escape", "scene"),
    (error: any) => {
      assert.equal(error.code, ErrorCode.CC1012);
      assert.match(error.message, /Invalid scene id "\.\.\/escape"/);
      assert.match(error.message, /path separator/);
      return true;
    },
  );
});

test("the containment assertion never fires for a valid id and refuses an escape", () => {
  const root = join(tmpdir(), "cinecode-output");
  assert.doesNotThrow(() => assertIdPathInside(root, join(root, "intro-01.png"), "intro-01"));
  assert.throws(
    () => assertIdPathInside(root, join(root, "..", "outside.png"), "../outside"),
    (error: any) => error.code === ErrorCode.CC1003 && /outside the output root/.test(error.message),
  );
});

test("validateManifestIds reports every offender in one pass", () => {
  const errors = validateManifestIds([
    { kind: "image", entries: [{ id: "ok" }, { id: "a/b" }] },
    { kind: "audio", entries: [{ id: "NUL" }] },
  ]);
  assert.equal(errors.length, 2);
  assert.ok(errors.every((error) => error.code === ErrorCode.CC1003));
});
