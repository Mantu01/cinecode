import assert from "node:assert/strict";
import { Canvas } from "@napi-rs/canvas";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createMaterial3d, createScene3d } from "../../../dist/esm/model-3d/scene-builder.js";
import { box3d } from "../../../dist/esm/model-3d/scene-geometry.js";
import { Model3dRenderer } from "../../../dist/esm/model-3d/renderer.js";
import { renderScene3dSoftware } from "../../../dist/esm/model-3d/software-pbr.js";
import { createModel3dScratch } from "../../../dist/esm/model-3d/pbr-scratch.js";
import { createShadingScratch, shadeSurfacePixel, shadeSurfacePixelInto } from "../../../dist/esm/model-3d/software-lighting.js";
import { resolveLight } from "../../../dist/esm/model-3d/materials/pbr.js";
import { loadEquirectangular } from "../../../dist/esm/model-3d/environment/cubeMap.js";

test("Model3dRenderer pools depth, color, and shadow buffers deterministically across frames", async () => {
  const sceneBuilder = createScene3d("pbr-pool", { background: "#101820" });
  const matIdx = sceneBuilder.addMaterial(createMaterial3d({ baseColor: [0.85, 0.25, 0.2, 1], roughness: 0.4 }));
  const meshIdx = sceneBuilder.addMesh("cube", box3d(1.4, 1.4, 1.4), matIdx);
  sceneBuilder.addNode({ name: "cubeNode", meshIndex: meshIdx });
  sceneBuilder.addLight({ name: "sun", type: "directional", direction: [0.4, -0.8, 0.5], color: [1, 1, 1], intensity: 1.5 });
  const scene = sceneBuilder.build();

  const renderer = new Model3dRenderer();
  renderer.loadScene(scene);

  const opts = { src: "inline", width: 64, height: 48, backend: "software" as const };
  const f0 = await renderer.renderFrame(0, 30, opts);
  const f1 = await renderer.renderFrame(1, 30, opts);
  const f2 = await renderer.renderFrame(2, 30, opts);

  assert.deepEqual(f0.data(), f1.data());
  assert.deepEqual(f1.data(), f2.data());
  const stats = renderer.getScratchStats();
  assert.equal(stats.depthBufferReuses, 2);
  assert.equal(stats.colorBufferReuses, 2);
  assert.equal(stats.shadowMapReuses, 2);

  const fresh = renderScene3dSoftware(scene, 0, 30, opts, createModel3dScratch());
  assert.deepEqual(f0.data(), fresh.data());
  renderer.dispose();
});

test("shadeSurfacePixelInto matches shadeSurfacePixel exactly across channels", () => {
  const mat = createMaterial3d({ baseColor: [0.2, 0.6, 0.9, 0.85], metallic: 0.35, roughness: 0.45 });
  const light = resolveLight([0.4, -0.7, 0.6], [1, 0.95, 0.9], 1.8);
  const scratch = createShadingScratch();
  const ref = shadeSurfacePixel({
    worldPos: [0.25, -0.1, 0.4],
    normal: [0.1, 0.85, 0.52],
    uv: [0.3, 0.7],
    eyePos: [0, 1.2, 3.2],
    light,
    material: mat,
  });
  const direct = shadeSurfacePixelInto(
    {
      wx: 0.25,
      wy: -0.1,
      wz: 0.4,
      nx: 0.1,
      ny: 0.85,
      nz: 0.52,
      u: 0.3,
      v: 0.7,
      eyePos: [0, 1.2, 3.2],
      light,
      material: mat,
    },
    scratch,
  );
  assert.deepEqual([...direct], [...ref]);
});

test("equirectangular LUT builds deterministic 6-face cubemaps repeatedly", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-equirect-"));
  try {
    const src = join(dir, "env.png");
    const c = new Canvas(64, 32);
    const ctx = c.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 0, 32);
    grad.addColorStop(0, "#70a8ff");
    grad.addColorStop(0.5, "#3a404a");
    grad.addColorStop(1, "#181410");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 32);
    const { writeFileSync } = await import("node:fs");
    writeFileSync(src, c.toBuffer("image/png"));

    const a = await loadEquirectangular(src, 16);
    const b = await loadEquirectangular(src, 16);
    assert.equal(a.size, 16);
    assert.equal(a.faces.size, 6);
    assert.deepEqual(a.faces.get("posX")!.data(), b.faces.get("posX")!.data());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
