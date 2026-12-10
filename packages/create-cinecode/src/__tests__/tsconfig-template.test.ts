import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tscPath = createRequire(path.join(pkgRoot, "package.json")).resolve("typescript/bin/tsc");

test("generated typescript tsconfig.json validates multi-file zero-emit TS project with tsc --noEmit", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cinecode-tsconfig-"));
  try {
    mkdirSync(path.join(dir, "src"), { recursive: true });
    mkdirSync(path.join(dir, ".cinecode", "types"), { recursive: true });

    copyFileSync(path.join(pkgRoot, "templates", "typescript", "tsconfig.json"), path.join(dir, "tsconfig.json"));
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "tsconfig-check", private: true, type: "module" }),
      "utf8",
    );
    writeFileSync(
      path.join(dir, ".cinecode", "types", "media.d.ts"),
      'declare module "cinecode:media" {\n  const media: { readonly hero: { readonly path: string } };\n  export default media;\n}\n',
      "utf8",
    );
    writeFileSync(
      path.join(dir, "src", "helper.ts"),
      "export interface SceneSize { readonly width: number; readonly height: number }\nexport const hd: SceneSize = { width: 1280, height: 720 };\n",
      "utf8",
    );
    writeFileSync(
      path.join(dir, "cinecode.config.ts"),
      "export default { schemaVersion: 2, video: { width: 1280, height: 720, fps: 30 } } as const;\n",
      "utf8",
    );
    writeFileSync(
      path.join(dir, "main.ts"),
      [
        'import media from "cinecode:media";',
        'import { hd, type SceneSize } from "./src/helper.ts";',
        "export const info: { size: SceneSize; hero: string } = { size: hd, hero: media.hero.path };",
        "export default info;",
      ].join("\n"),
      "utf8",
    );

    const res = spawnSync(process.execPath, [tscPath, "--noEmit", "-p", "tsconfig.json"], {
      cwd: dir,
      encoding: "utf8",
    });
    assert.equal(res.status, 0, `tsc --noEmit failed:\n${res.stdout}\n${res.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
