import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, after } from "node:test";
import { createProjectResolver, describeResolution } from "../../../dist/esm/project/resolver.js";
import { ErrorCode } from "../../../dist/esm/errors/index.js";

const trackedTempDirs: string[] = [];
function trackTempDir(dir: string): string {
  trackedTempDirs.push(dir);
  return dir;
}
after(() => {
  while (trackedTempDirs.length > 0) rmSync(trackedTempDirs.pop()!, { recursive: true, force: true });
});

const TIMELINE = "export default { tracks: [] };\n";

function project(files: Record<string, string> = {}): string {
  const root = trackTempDir(mkdtempSync(join(tmpdir(), "cinecode-resolver-")));
  writeFileSync(
    join(root, "cinecode.json"),
    JSON.stringify({
      schemaVersion: 2,
      project: { sourceDir: "./src", outputDir: "./out", cacheDir: "./.ccache" },
      video: { width: 320, height: 180, fps: 24, background: "#000000" },
    }),
  );
  mkdirSync(join(root, "src"), { recursive: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content);
  return root;
}

test("a missing manifest is fatal, coded and names the entry path", async () => {
  const root = project();
  await assert.rejects(createProjectResolver({ root }).resolve(), (error: any) => {
    assert.equal(error.code, ErrorCode.CC1009);
    assert.equal(error.location.file, join(root, "main.ts"));
    assert.match(error.fixHint, /--file/);
    return true;
  });
});

test("an empty manifest is rejected instead of defaulting to the config file", async () => {
  const root = project({ "main.ts": "export default {};\n" });
  await assert.rejects(createProjectResolver({ root }).resolve(), (error: any) => {
    assert.equal(error.code, ErrorCode.CC1010);
    assert.equal(error.location.file, join(root, "main.ts"));
    assert.match(error.message, /empty object/);
    assert.match(error.message, /defineMain/);
    return true;
  });
});

test("a syntax-broken manifest is a located manifest error", async () => {
  const root = project({ "main.ts": "export default {\n" });
  await assert.rejects(createProjectResolver({ root }).resolve(), (error: any) => {
    assert.equal(error.code, ErrorCode.CC1010);
    assert.equal(error.location.file, join(root, "main.ts"));
    return true;
  });
});

test("a config object is never accepted as a composition", async () => {
  const root = project();
  await assert.rejects(
    createProjectResolver({ cwd: root, file: join(root, "cinecode.json") }).resolve(),
    (error: any) => {
      assert.equal(error.code, ErrorCode.CC3008);
      assert.match(error.fixHint, /config file is not a composition/);
      return true;
    },
  );
});

test("mode and flag mismatches are errors, not silent switches", async () => {
  const root = project({ "main.ts": "export default { timelines: [{ id: 't1', file: './src/timeline.ts' }] };\n", "src/timeline.ts": TIMELINE });
  await assert.rejects(
    createProjectResolver({ root, file: join(root, "src/timeline.ts"), timeline: "t1" }).resolve(),
    (error: any) => {
      assert.equal(error.code, ErrorCode.CC1012);
      assert.match(error.message, /--timeline.*--file/);
      return true;
    },
  );
  await assert.rejects(createProjectResolver({ root, composition: "t1" }).resolve(), (error: any) => {
    assert.equal(error.code, ErrorCode.CC1012);
    assert.match(error.message, /--composition.*--file/);
    return true;
  });
  await assert.rejects(createProjectResolver({ root, all: true, timeline: "t1" }).resolve(), (error: any) => {
    assert.equal(error.code, ErrorCode.CC1012);
    assert.match(error.message, /Conflicting selectors/);
    return true;
  });
});

test("an unknown timeline id lists what is registered", async () => {
  const root = project({ "main.ts": "export default { timelines: [{ id: 't1', file: './src/timeline.ts' }] };\n", "src/timeline.ts": TIMELINE });
  await assert.rejects(createProjectResolver({ root, timeline: "missing" }).resolve(), (error: any) => {
    assert.equal(error.code, ErrorCode.CC3007);
    assert.match(error.message, /t1/);
    return true;
  });
});

test("a single timeline with scenes auto-selects the primary timeline, while multiple timelines require selection", async () => {
  const oneTimelineManyScenes = project({
    "main.ts": [
      "export default {",
      "  timelines: [{ id: 't1', file: './src/timeline.ts' }],",
      "  scenes: [1, 2, 3, 4, 5].map((i) => ({ id: `s${i}`, file: './src/timeline.ts' })),",
      "};",
    ].join("\n"),
    "src/timeline.ts": TIMELINE,
  });
  const autoResolved = await createProjectResolver({ root: oneTimelineManyScenes, requireSelection: true }).resolve();
  assert.equal(autoResolved.selection.kind, "timeline");
  assert.equal(autoResolved.selection.id, "t1");

  const multiTimelineRoot = project({
    "main.ts": [
      "export default {",
      "  timelines: [{ id: 't1', file: './src/timeline.ts' }, { id: 't2', file: './src/timeline.ts' }],",
      "  scenes: [{ id: 's1', file: './src/timeline.ts' }],",
      "};",
    ].join("\n"),
    "src/timeline.ts": TIMELINE,
  });
  await assert.rejects(createProjectResolver({ root: multiTimelineRoot, requireSelection: true }).resolve(), (error: any) => {
    assert.equal(error.code, ErrorCode.CC1012);
    assert.match(error.message, /timelines: t1, t2/);
    assert.match(error.message, /scenes: s1/);
    return true;
  });
});

test("main.ts resolves compose(), composition(), and defineMain() uniformly", async () => {
  const pkgIndexUrl = new URL("../../../dist/esm/index.js", import.meta.url).href;
  const coreUrl = new URL("../../../dist/esm/core/index.js", import.meta.url).href;
  const composeRoot = project({
    "main.ts": `import { compose, solid, text } from "${pkgIndexUrl}";\nexport default compose({ name: "hero-air", size: [320, 180], fps: 30 }, [solid("#111").for(1), text("Hi", { fontSize: 24 }).for(1)]);\n`,
  });
  const compRes = await createProjectResolver({ root: composeRoot, requireSelection: true }).resolve();
  assert.equal(compRes.selection.id, "hero-air");
  assert.equal((await compRes.selected()).length, 1);

  const l2Root = project({
    "main.ts": `import { composition, timeline } from "${pkgIndexUrl}";\nimport { track, solid } from "${coreUrl}";\nexport default composition({ name: "hero-l2", width: 320, height: 180, fps: 30, rootTimeline: timeline(track("v", [solid("#222", { start: 0, duration: 1 })])) });\n`,
  });
  const l2Res = await createProjectResolver({ root: l2Root, requireSelection: true }).resolve();
  assert.equal(l2Res.selection.id, "hero-l2");
  assert.equal((await l2Res.selected()).length, 1);

  const manifestRoot = project({
    "main.ts": `import { defineMain } from "${pkgIndexUrl}";\nexport default defineMain({ timelines: [{ id: "main", file: "./src/timeline.ts" }] });\n`,
    "src/timeline.ts": TIMELINE,
  });
  const mRes = await createProjectResolver({ root: manifestRoot, requireSelection: true }).resolve();
  assert.equal(mRes.selection.id, "main");
  assert.equal((await mRes.selected()).length, 1);
});

test("root and nested invocation resolve the same record", async () => {
  const root = project({ "main.ts": "export default { timelines: [{ id: 't1', file: './src/timeline.ts' }] };\n", "src/timeline.ts": TIMELINE });
  const nested = join(root, "src", "deep");
  mkdirSync(nested, { recursive: true });
  const fromRoot = await createProjectResolver({ cwd: root, timeline: "t1" }).resolve();
  const fromNested = await createProjectResolver({ cwd: nested, timeline: "t1" }).resolve();
  assert.deepEqual(describeResolution(fromRoot), describeResolution(fromNested));
  assert.equal(fromNested.root, root);
  assert.equal(fromNested.mode, "project");
  assert.deepEqual([...(await createProjectResolver({ cwd: nested, timeline: "t1" }).all())].length, 1);
});

test("resolution is memoized per invocation", async () => {
  const root = project({ "main.ts": "export default { timelines: [{ id: 't1', file: './src/timeline.ts' }] };\n", "src/timeline.ts": TIMELINE });
  const resolver = createProjectResolver({ root, timeline: "t1" });
  assert.equal(await resolver.resolve(), await resolver.resolve());
  assert.equal(await resolver.all(), await resolver.all());
});
