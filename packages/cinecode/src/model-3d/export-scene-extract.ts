import { existsSync, readFileSync } from "node:fs";
import { extname, isAbsolute, resolve } from "node:path";
import type { Clip, Composition, Model3dClip, MultiCameraClip, Text3dClip } from "../core/types/index.js";
import { allClips } from "../core/types/tracks.js";
import { isPathInside, resolveRealPathOrAncestor } from "../media/paths.js";
import { parseGLB, parseGLTF } from "./gltf-parser.js";
import { box3d, computeFlatNormals, createMaterial3d, createScene3d, glbToScene3d, type Scene3dDescriptor } from "./scene-builder.js";

function collectAllClips(composition: Composition): Clip[] {
  const flat: Clip[] = [];
  const visit = (clips: readonly Clip[]): void => {
    for (const c of clips) {
      flat.push(c);
      if (c.type === "group") visit(c.children);
    }
  };
  visit(allClips(composition.rootTimeline));
  return flat;
}

function isScene3dDescriptor(value: unknown): value is Scene3dDescriptor {
  return (
    typeof value === "object" &&
    value !== null &&
    "meshes" in value &&
    Array.isArray((value as Scene3dDescriptor).meshes) &&
    "nodes" in value &&
    Array.isArray((value as Scene3dDescriptor).nodes)
  );
}

/** Extracts or synthesizes a Scene3dDescriptor from composition 3D clips. */
export async function extractCompositionScene3d(
  composition: Composition,
  rootDir: string,
  mediaDir = "./media",
): Promise<Scene3dDescriptor> {
  const clips = collectAllClips(composition);
  const mediaRoot = isAbsolute(mediaDir) ? mediaDir : resolve(rootDir, mediaDir);
  const realRoot = resolveRealPathOrAncestor(rootDir);

  for (const c of clips) {
    if (c.type === "model3d") {
      const mClip = c as Model3dClip;
      if (isScene3dDescriptor(mClip.scene3d)) {
        return mClip.scene3d;
      }
    }
  }

  for (const c of clips) {
    if (c.type === "model3d" || c.type === "multiCamera") {
      const src = (c as Model3dClip | MultiCameraClip).src;
      if (!src || src.startsWith("procedural://")) continue;
      const ext = extname(src).toLowerCase();
      if (ext !== ".glb" && ext !== ".gltf") continue;
      const candidate = isAbsolute(src) ? src : resolve(mediaRoot, src);
      const fromRoot = isAbsolute(src) ? candidate : resolve(rootDir, src);
      const target = existsSync(candidate) ? candidate : fromRoot;
      if (existsSync(target) && isPathInside(realRoot, resolveRealPathOrAncestor(target))) {
        if (ext === ".gltf") {
          const json = JSON.parse(readFileSync(target, "utf8")) as Record<string, unknown>;
          return glbToScene3d(parseGLTF(json), composition.name);
        }
        const raw = readFileSync(target);
        const api = await parseGLB(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
        return glbToScene3d(api, composition.name);
      }
    }
  }

  const bg = typeof composition.background === "string" ? composition.background : undefined;
  const builder = createScene3d(composition.name, { background: bg });
  const defaultMat = builder.addMaterial({ name: "studio-default", baseColor: [0.38, 0.7, 0.94, 1], metallic: 0.25, roughness: 0.4 });
  const threeDClips = clips.filter((c) => c.type === "model3d" || c.type === "text3d" || c.type === "multiCamera");

  if (threeDClips.length === 0) {
    const meshIdx = builder.addMesh("root-bounds", box3d(1, 1, 1), defaultMat);
    builder.addNode({ name: composition.name || "scene", meshIndex: meshIdx });
  } else {
    for (let i = 0; i < threeDClips.length; i += 1) {
      const c = threeDClips[i]!;
      const shiftX = (i - (threeDClips.length - 1) / 2) * 1.8;
      if (c.type === "text3d") {
        const tc = c as Text3dClip;
        const geo = box3d(Math.max(1, Math.min(4, (tc.content?.length ?? 4) * 0.4)), 0.8, 0.25);
        const pos = new Float32Array(geo.positions);
        const normals = computeFlatNormals(pos, geo.indices);
        const mIdx = builder.addMesh(`text3d-${i}`, { ...geo, positions: pos, normals }, defaultMat);
        builder.addNode({ name: tc.name ?? `text3d-${i}`, meshIndex: mIdx, translation: [shiftX, 0, 0] });
      } else {
        const mc = c as Model3dClip | MultiCameraClip;
        const mIdx = builder.addMesh(mc.name ?? `${c.type}-${i}`, box3d(1.1, 1.1, 1.1), defaultMat);
        builder.addNode({ name: mc.name ?? `${c.type}-${i}`, meshIndex: mIdx, translation: [shiftX, 0, 0] });
        if (c.type === "multiCamera") {
          for (const [camId] of Object.entries((c as MultiCameraClip).cameras)) {
            builder.addCamera({ name: camId, position: [shiftX, 1.2, 5], target: [shiftX, 0, 0] });
          }
        }
      }
    }
  }
  builder.addLight({ name: "key-light", type: "directional", direction: [0.4, -0.8, 0.5], color: [1, 1, 1], intensity: 1.5 });
  const scene = builder.build();
  if (scene.cameras.length === 0) {
    return {
      ...scene,
      materials: scene.materials.length > 0 ? scene.materials : [createMaterial3d()],
      cameras: [{ name: "default", position: [0, 0, 5], target: [0, 0, 0], fov: Math.PI / 4 }],
    };
  }
  return scene;
}
