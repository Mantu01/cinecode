import assert from "node:assert/strict";
import test from "node:test";
import { box3d, sphere3d, torus3d, plane3d } from "../../../dist/esm/model-3d/scene-geometry.js";
import { createScene3d } from "../../../dist/esm/model-3d/scene-builder.js";
import { parseGLB, toGLBScene } from "../../../dist/esm/model-3d/gltf-parser.js";
import { exportSceneToGlb } from "../../../dist/esm/model-3d/exporters/glb.js";
import { exportSceneToGltf } from "../../../dist/esm/model-3d/exporters/gltf.js";
import { exportSceneToObj } from "../../../dist/esm/model-3d/exporters/obj.js";

function buildRichPbrScene() {
  const builder = createScene3d("pbr-test", { background: "#101820", ambient: [0.2, 0.25, 0.3] });
  const texData = new Uint8Array([
    255, 60, 60, 255, 60, 255, 60, 255,
    60, 60, 255, 255, 255, 255, 60, 255,
  ]);
  const metalMat = builder.addMaterial({
    name: "brushed-gold",
    baseColor: [0.95, 0.78, 0.35, 1],
    metallic: 0.9,
    roughness: 0.25,
    baseColorTexture: { width: 2, height: 2, data: texData },
  });
  const glassMat = builder.addMaterial({
    name: "crown-glass",
    baseColor: [0.85, 0.96, 1, 0.6],
    metallic: 0.0,
    roughness: 0.08,
    transmission: 0.85,
    ior: 1.52,
    alphaMode: "BLEND",
  });
  const neonMat = builder.addMaterial({
    name: "neon-rim",
    baseColor: [0.2, 0.8, 1, 1],
    metallic: 0.1,
    roughness: 0.4,
    emissive: [0.1, 0.7, 1.0],
    emissiveIntensity: 2.0,
  });

  const mBox = builder.addMesh("pedestal", box3d(1.6, 0.3, 1.6), metalMat);
  const mSphere = builder.addMesh("glass-orb", sphere3d(0.45, 12, 8), glassMat);
  const mTorus = builder.addMesh("halo", torus3d(0.75, 0.12, 16, 8), neonMat);
  const mFloor = builder.addMesh("ground", plane3d(6, 6), metalMat);

  builder.addNode({ name: "ground-node", meshIndex: mFloor, translation: [0, -0.7, 0] });
  builder.addNode({ name: "pedestal-node", meshIndex: mBox, translation: [0, -0.4, 0] });
  builder.addNode({ name: "orb-node", meshIndex: mSphere, translation: [0, 0.2, 0], spin: [0, 1.2, 0] });
  builder.addNode({ name: "halo-node", meshIndex: mTorus, translation: [0, 0.2, 0] });
  builder.addCamera({ name: "hero-cam", position: [0, 1.2, 4.2], target: [0, 0, 0], fov: Math.PI / 4 });
  builder.addLight({ name: "key-sun", type: "directional", direction: [0.4, -0.8, 0.5], color: [1, 0.96, 0.9], intensity: 1.8 });
  return builder.build();
}

test("exportSceneToGlb produces spec-compliant binary glTF 2.0 that roundtrips via parseGLB", async () => {
  const scene = buildRichPbrScene();
  const expectedTris = scene.meshes.reduce((acc, m) => acc + Math.floor(m.indices.length / 3), 0);

  const glb = exportSceneToGlb(scene);
  assert.equal(glb.readUInt32LE(0), 0x46546c67);
  assert.equal(glb.readUInt32LE(4), 2);
  assert.equal(glb.readUInt32LE(8), glb.length);
  assert.equal(glb.length % 4, 0);

  const jsonLen = glb.readUInt32LE(12);
  assert.equal(jsonLen % 4, 0);
  assert.equal(glb.readUInt32LE(16), 0x4e4f534a);

  const parsed = await parseGLB(new Uint8Array(glb.buffer, glb.byteOffset, glb.byteLength));
  const glbScene = toGLBScene(parsed);

  assert.equal(glbScene.meshes.length, 4);
  assert.equal(glbScene.materials.length, 3);
  assert.equal(glbScene.cameras.length, 1);
  assert.ok(glbScene.sceneGraph.length >= 4);

  // Verify extensions preserved on transmissive + IOR glass material
  const glass = glbScene.materials[1]!;
  assert.equal(glass.extensions?.KHR_materials_transmission?.transmissionFactor, 0.85);
  assert.equal(glass.extensions?.KHR_materials_ior?.ior, 1.52);

  // Verify triangle count roundtrip across accessors
  const parsedTris = glbScene.meshes.reduce((acc, m) => {
    const prim = m.primitives[0]!;
    return acc + Math.floor((parsed.accessors[prim.indices!]?.count ?? 0) / 3);
  }, 0);
  assert.equal(parsedTris, expectedTris);
});

test("exportSceneToGltf & exportSceneToObj produce valid JSON, companion .bin and .obj/.mtl", () => {
  const scene = buildRichPbrScene();

  const embedded = exportSceneToGltf(scene, { embedAssets: true });
  const gltfObj = JSON.parse(embedded.gltfJson) as { asset: { version: string }; buffers: Array<{ uri?: string }>; extensionsUsed?: string[] };
  assert.equal(gltfObj.asset.version, "2.0");
  assert.ok(gltfObj.buffers[0]?.uri?.startsWith("data:application/octet-stream;base64,"));
  assert.ok(gltfObj.extensionsUsed?.includes("KHR_materials_transmission"));
  assert.ok(gltfObj.extensionsUsed?.includes("KHR_materials_ior"));
  assert.ok(gltfObj.extensionsUsed?.includes("KHR_lights_punctual"));

  const external = exportSceneToGltf(scene, { embedAssets: false, binUri: "scene.bin" });
  assert.ok(external.binBuffer && external.binBuffer.length > 0);
  const extJson = JSON.parse(external.gltfJson) as { buffers: Array<{ uri?: string }> };
  assert.equal(extJson.buffers[0]?.uri, "scene.bin");

  const objOut = exportSceneToObj(scene, { mtlFilename: "scene.mtl" });
  assert.ok(objOut.obj.includes("mtllib scene.mtl"));
  assert.ok(objOut.obj.includes("usemtl crown-glass"));
  assert.ok(objOut.obj.includes("\nv "));
  assert.ok(objOut.obj.includes("\nvt "));
  assert.ok(objOut.obj.includes("\nvn "));
  assert.ok(objOut.obj.includes("\nf "));
  assert.equal(objOut.stats.objects, 4);
  assert.ok(objOut.stats.triangles > 100);
  assert.ok(objOut.mtl.includes("newmtl brushed-gold"));
  assert.ok(objOut.mtl.includes("Ni 1.5200"));
});
