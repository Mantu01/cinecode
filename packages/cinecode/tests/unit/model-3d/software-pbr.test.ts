import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { PreviewEngine } from "../../../dist/esm/renderer/preview-engine.js";
import { box3d, sphere3d, torus3d } from "../../../dist/esm/model-3d/scene-geometry.js";
import { createScene3d } from "../../../dist/esm/model-3d/scene-builder.js";
import { exportSceneToGlb } from "../../../dist/esm/model-3d/exporters/glb.js";
import { Model3dRenderer } from "../../../dist/esm/model-3d/renderer.js";

function makeTestScene() {
  const b = createScene3d("cpu-pbr", { background: "#090d14", ambient: [0.22, 0.25, 0.3] });
  const red = b.addMaterial({ name: "matte-red", baseColor: [0.9, 0.22, 0.18, 1], metallic: 0.1, roughness: 0.65 });
  const glass = b.addMaterial({
    name: "clear-glass",
    baseColor: [0.6, 0.9, 1, 0.5],
    metallic: 0.0,
    roughness: 0.1,
    transmission: 0.75,
    ior: 1.5,
    alphaMode: "BLEND",
  });
  const mBox = b.addMesh("cube", box3d(1.1, 1.1, 1.1), red);
  const mSph = b.addMesh("glass-ball", sphere3d(0.45, 10, 8), glass);
  const mRing = b.addMesh("ring", torus3d(0.85, 0.12, 12, 8), red);
  b.addNode({ name: "cube-n", meshIndex: mBox, translation: [-0.8, 0, 0] });
  b.addNode({ name: "ball-n", meshIndex: mSph, translation: [0.8, 0.1, 0.3] });
  b.addNode({ name: "ring-n", meshIndex: mRing, translation: [0, -0.4, -0.5] });
  b.addLight({ name: "sun", type: "directional", direction: [0.5, -0.8, 0.4], color: [1, 1, 1], intensity: 1.8 });
  return b.build();
}

function countNonBgPixels(data: Uint8ClampedArray, bgR: number, bgG: number, bgB: number): number {
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (Math.abs(data[i]! - bgR) + Math.abs(data[i + 1]! - bgG) + Math.abs(data[i + 2]! - bgB) > 15) {
      count += 1;
    }
  }
  return count;
}

test("Model3dRenderer renders procedural Scene3d and loaded GLB deterministically in headless Node", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-9t2-"));
  const scene = makeTestScene();
  const glbPath = join(dir, "scene.glb");
  writeFileSync(glbPath, exportSceneToGlb(scene));

  try {
    // Headless procedural Scene3d render with zero WebGL global
    const procRenderer = new Model3dRenderer();
    procRenderer.loadScene(scene);
    const procCanvas1 = await procRenderer.renderFrame(0, 30, { src: "procedural", width: 96, height: 72 });
    const procCanvas2 = await procRenderer.renderFrame(0, 30, { src: "procedural", width: 96, height: 72 });
    const px1 = procCanvas1.getContext("2d").getImageData(0, 0, 96, 72).data;
    const px2 = procCanvas2.getContext("2d").getImageData(0, 0, 96, 72).data;
    assert.ok(countNonBgPixels(px1, 9, 13, 20) > 100, "CPU Software PBR must draw visible shaded pixels");
    assert.deepEqual(px1, px2, "Repeated CPU Software PBR renders must be bit-identical");

    // Explicit webgl backend fails loudly in headless Node without WebGL2
    await assert.rejects(
      () => procRenderer.renderFrame(0, 30, { src: "procedural", width: 64, height: 64, backend: "webgl" }),
      /WebGL2/,
    );
    procRenderer.dispose();

    // Parsed binary .glb render & camera orbit sensitivity
    const glbRenderer = new Model3dRenderer();
    await glbRenderer.loadModel(glbPath);
    const orbit0 = await glbRenderer.renderFrame(0, 30, {
      src: glbPath,
      width: 96,
      height: 72,
      backend: "software",
      camera: { position: [0, 0, 4.5], target: [0, 0, 0] },
    });
    const orbit1 = await glbRenderer.renderFrame(0, 30, {
      src: glbPath,
      width: 96,
      height: 72,
      backend: "software",
      camera: { position: [4.2, 0.8, 1.4], target: [0, 0, 0] },
    });
    const img0 = orbit0.getContext("2d").getImageData(0, 0, 96, 72).data;
    const img1 = orbit1.getContext("2d").getImageData(0, 0, 96, 72).data;
    assert.ok(countNonBgPixels(img0, 9, 13, 20) > 100);
    assert.notDeepEqual(img0, img1, "Orbiting camera position must change rendered output");
    glbRenderer.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("PreviewEngine + drawModel3dClip honors previewCamera orbit theta=0 vs theta=1.2", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-9t2-comp-"));
  const glbPath = join(dir, "hero.glb");
  writeFileSync(glbPath, exportSceneToGlb(makeTestScene()));

  const comp: Composition = {
    name: "pbr-comp",
    width: 96,
    height: 72,
    fps: 30,
    duration: 1,
    background: "#090d14",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "3d",
          kind: "visual",
          clips: [{ type: "model3d", name: "hero", src: glbPath, start: 0, duration: 1, width: 96, height: 72 } as never],
        },
      ],
    },
  };

  try {
    const engine = new PreviewEngine(comp, {
      scale: 1,
      effectsMode: "full",
      camera: { orbit: { theta: 0, phi: 0.2 }, zoom: 1.5, backend: "software" },
    });
    const resA = await engine.render(0);
    const pngA = resA.canvas.toBuffer("image/png");
    const pxA = resA.canvas.getContext("2d").getImageData(0, 0, 96, 72).data;
    assert.ok(pngA.length > 200);
    assert.ok(countNonBgPixels(pxA, 9, 13, 20) > 100);

    engine.setCamera({ orbit: { theta: 1.2, phi: 0.2 }, zoom: 1.5, backend: "software" });
    const resB = await engine.render(0);
    const pxB = resB.canvas.getContext("2d").getImageData(0, 0, 96, 72).data;
    assert.notDeepEqual(pxA, pxB, "previewCamera orbit change must re-render different 3D pixels");
    engine.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
