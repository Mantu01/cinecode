import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inspectProjectPlugins, listInstalledPlugins } from "../../../dist/esm/cli/commands/plugin.js";
import { ErrorCode } from "../../../dist/esm/errors/index.js";
import { discoverPluginsDetailed } from "../../../dist/esm/plugin/discover.js";
import { loadPluginFromFile } from "../../../dist/esm/plugin/loader.js";

function makeTempDir(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), "cinecode-plugin-iso-")));
}

test("discoverPluginsDetailed blocks parent trap plugins and loads only project-scoped plugins", async () => {
  const parent = makeTempDir();
  try {
    const markerFile = join(parent, "trap-executed.txt");
    const trapPkg = join(parent, "node_modules", "cinecode-plugin-trap");
    mkdirSync(trapPkg, { recursive: true });
    writeFileSync(
      join(trapPkg, "package.json"),
      JSON.stringify({ name: "cinecode-plugin-trap", version: "1.0.0", cinecodePlugin: { entry: "./index.mjs", kind: "effect" } }),
      "utf8",
    );
    writeFileSync(
      join(trapPkg, "index.mjs"),
      [
        'import { writeFileSync } from "node:fs";',
        `writeFileSync(${JSON.stringify(markerFile)}, "TRAP");`,
        'export default { manifest: { name: "cinecode-plugin-trap", version: "1.0.0", kind: "effect" } };',
      ].join("\n"),
      "utf8",
    );

    const parentPluginsDir = join(parent, "plugins");
    mkdirSync(parentPluginsDir, { recursive: true });
    writeFileSync(
      join(parentPluginsDir, "trap-local.ts"),
      [
        'import { writeFileSync } from "node:fs";',
        `writeFileSync(${JSON.stringify(markerFile)}, "TRAP_LOCAL");`,
        'export default { manifest: { name: "trap-local", version: "1.0.0", kind: "effect" } };',
      ].join("\n"),
      "utf8",
    );

    const projectDir = join(parent, "project");
    mkdirSync(join(projectDir, "src", "plugins"), { recursive: true });
    mkdirSync(join(projectDir, "src", "helpers"), { recursive: true });
    mkdirSync(join(projectDir, "plugins", "nested-plug"), { recursive: true });

    writeFileSync(
      join(projectDir, "package.json"),
      JSON.stringify({ name: "isolated-proj", private: true, type: "module", dependencies: { "cinecode-plugin-trap": "1.0.0" } }),
      "utf8",
    );
    writeFileSync(
      join(projectDir, "src", "helpers", "src-helper.ts"),
      "export const EFFECT_NAME: string = 'srcLocalEffect';\n",
      "utf8",
    );
    writeFileSync(
      join(projectDir, "src", "plugins", "src-plugin.ts"),
      [
        'import { EFFECT_NAME } from "../helpers/src-helper";',
        "export default {",
        '  manifest: { name: "src-local-plugin", version: "1.0.0", kind: "effect" },',
        "  effects: [{ name: EFFECT_NAME, apply: () => {} }],",
        "};",
      ].join("\n"),
      "utf8",
    );
    writeFileSync(
      join(projectDir, "plugins", "nested-plug", "index.ts"),
      'export default { manifest: { name: "nested-root-plugin", version: "1.0.0", kind: "effect" } };\n',
      "utf8",
    );

    const result = await discoverPluginsDetailed(projectDir, {
      projectRoot: projectDir,
      sourceDir: "./src",
      configPlugins: [{ source: "../plugins/trap-local.ts" }],
    });

    assert.equal(existsSync(markerFile), false, "parent trap plugin must never be imported or executed");
    const loadedNames = result.plugins.map((p) => p.manifest.name).sort();
    assert.deepEqual(loadedNames, ["nested-root-plugin", "src-local-plugin"]);
    assert.ok(result.blockedParentLeaks.includes("cinecode-plugin-trap"));
    assert.ok(result.blockedParentLeaks.includes("../plugins/trap-local.ts"));

    const listed = listInstalledPlugins(projectDir, { sourceDir: "./src" });
    assert.deepEqual(listed.map((p) => p.name).sort(), ["nested-plug", "src-plugin"]);
    const inspection = inspectProjectPlugins(projectDir, { sourceDir: "./src" });
    assert.ok(inspection.blockedParentLeaks.includes("cinecode-plugin-trap"));

    await assert.rejects(
      loadPluginFromFile("../plugins/trap-local.ts", { rootDir: projectDir, enforceBoundary: true }),
      (err: { code?: string }) => err.code === ErrorCode.CC1003,
    );
    assert.equal(existsSync(markerFile), false);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
