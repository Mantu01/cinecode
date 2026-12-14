import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { box3d } from "../../../dist/esm/model-3d/scene-geometry.js";
import { createScene3d } from "../../../dist/esm/model-3d/scene-builder.js";
import { exportSceneToGlb } from "../../../dist/esm/model-3d/exporters/glb.js";

const currentDir = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(currentDir, "../../..");
const cliMain = join(pkgRoot, "dist", "esm", "cli", "main.js");
const apiEntryUrl = pathToFileURL(join(pkgRoot, "dist", "esm", "index.js")).href;

test("CLI cinecode export --target glb|gltf|obj & cinecode still produce 3D artifacts & valid JSON", () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-9t3-"));
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });
  mkdirSync(join(dir, "output"), { recursive: true });

  const builder = createScene3d("cli-model", { background: "#0c121a" });
  const mat = builder.addMaterial({ name: "steel", baseColor: [0.6, 0.72, 0.85, 1], metallic: 0.7, roughness: 0.3 });
  const mesh = builder.addMesh("cube", box3d(1.2, 1.2, 1.2), mat);
  builder.addNode({ name: "cube-node", meshIndex: mesh });
  builder.addLight({ name: "sun", type: "directional", direction: [0.4, -0.7, 0.6], color: [1, 1, 1], intensity: 1.6 });
  const glbPath = join(dir, "media", "hero.glb");
  writeFileSync(glbPath, exportSceneToGlb(builder.build()));

  writeFileSync(
    join(dir, "src", "main.ts"),
    [
      `import { compose, model3d } from ${JSON.stringify(apiEntryUrl)};`,
      `export default compose({ name: "cli3d", size: { width: 96, height: 72 }, fps: 30 }, [`,
      `  model3d("./media/hero.glb", { width: 96, height: 72 }).for(1),`,
      `]);`,
    ].join("\n"),
  );

  try {
    const glbOut = join(dir, "output", "cli-model.glb");
    const glbStdout = execFileSync(
      process.execPath,
      [cliMain, "export", "--file", "./src/main.ts", "--target", "glb", "--out", glbOut, "--overwrite", "--json"],
      { cwd: dir, encoding: "utf8" },
    );
    const glbEnv = JSON.parse(glbStdout) as { ok: boolean; result: { target: string; bytes: number; assetStats?: { triangles: number } } };
    assert.equal(glbEnv.ok, true);
    assert.equal(glbEnv.result.target, "glb");
    assert.ok(glbEnv.result.bytes > 0);
    assert.equal(glbEnv.result.assetStats?.triangles, 12);
    const exportedGlb = readFileSync(glbOut);
    assert.equal(exportedGlb.readUInt32LE(0), 0x46546c67);

    const objOut = join(dir, "output", "cli-model.obj");
    const objStdout = execFileSync(
      process.execPath,
      [cliMain, "export", "--file", "./src/main.ts", "--target", "obj", "--out", objOut, "--overwrite", "--json"],
      { cwd: dir, encoding: "utf8" },
    );
    const objEnv = JSON.parse(objStdout) as { ok: boolean; result: { target: string; assetStats?: { triangles: number } } };
    assert.equal(objEnv.ok, true);
    assert.equal(objEnv.result.assetStats?.triangles, 12);
    assert.ok(readFileSync(objOut, "utf8").includes("mtllib cli-model.mtl"));
    assert.equal(existsSync(join(dir, "output", "cli-model.mtl")), true);

    const gltfOut = join(dir, "output", "cli-model.gltf");
    const gltfStdout = execFileSync(
      process.execPath,
      [cliMain, "export", "--file", "./src/main.ts", "--target", "gltf", "--out", gltfOut, "--overwrite", "--json"],
      { cwd: dir, encoding: "utf8" },
    );
    assert.equal((JSON.parse(gltfStdout) as { ok: boolean }).ok, true);
    const gltfJson = JSON.parse(readFileSync(gltfOut, "utf8")) as { asset: { version: string } };
    assert.equal(gltfJson.asset.version, "2.0");

    const stillOut = join(dir, "output", "still.png");
    const stillStdout = execFileSync(
      process.execPath,
      [cliMain, "still", "--file", "./src/main.ts", "--frame", "0", "--out", stillOut, "--json"],
      { cwd: dir, encoding: "utf8" },
    );
    const stillEnv = JSON.parse(stillStdout) as { ok: boolean };
    assert.equal(stillEnv.ok, true);
    const pngBytes = readFileSync(stillOut);
    assert.equal(pngBytes[0], 0x89);
    assert.equal(pngBytes.subarray(1, 4).toString("ascii"), "PNG");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
