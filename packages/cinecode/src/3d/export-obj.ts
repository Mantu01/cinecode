import { existsSync, readFileSync } from "node:fs";
import { extname, isAbsolute, resolve } from "node:path";
import type { Clip, Composition, Model3dClip, MultiCameraClip, Text3dClip } from "../core/types/index.js";
import { allClips } from "../core/types/tracks.js";
import { isPathInside, resolveRealPathOrAncestor } from "../media/paths.js";
import { eulerToQuat, transformDirectionMat4, transformPointMat4 } from "./camera-math.js";
import { identityMat4, mat4FromTrs, multiplyMat4 } from "./skinning.js";
import { parseGLB, parseGLTF } from "./gltf-parser.js";
import { box3d, computeFlatNormals, createMaterial3d, glbToScene3d, scene3d, type Scene3dDescriptor } from "./scene-builder.js";
import type { Mat4 } from "./skeleton.js";

export interface ObjExportStats {
  readonly objects: number;
  readonly materials: number;
  readonly vertices: number;
  readonly triangles: number;
}

export interface ObjExportOptions {
  readonly mtlFilename?: string;
  readonly time?: number;
}

export interface ObjExportResult {
  readonly obj: string;
  readonly mtl: string;
  readonly stats: ObjExportStats;
}

function buildMtlLibrary(scene: Scene3dDescriptor): string {
  const lines = ["# Cinecode PBR Material Library"];
  for (let i = 0; i < scene.materials.length; i += 1) {
    const m = scene.materials[i]!;
    const safeName = (m.name || `material_${i}`).replace(/\s+/g, "_");
    lines.push(`newmtl ${safeName}`);
    lines.push(`Kd ${m.baseColor[0].toFixed(4)} ${m.baseColor[1].toFixed(4)} ${m.baseColor[2].toFixed(4)}`);
    if (m.emissive) {
      const em = m.emissiveIntensity ?? 1;
      lines.push(`Ke ${(m.emissive[0] * em).toFixed(4)} ${(m.emissive[1] * em).toFixed(4)} ${(m.emissive[2] * em).toFixed(4)}`);
    }
    lines.push(`d ${(m.transmission ? Math.max(0.15, 1 - m.transmission * 0.8) : m.baseColor[3]).toFixed(4)}`);
    if (m.ior !== undefined) lines.push(`Ni ${m.ior.toFixed(4)}`);
    lines.push(`Pm ${m.metallic.toFixed(4)}`);
    lines.push(`Pr ${m.roughness.toFixed(4)}`);
    lines.push("illum 2", "");
  }
  return lines.join("\n");
}

/** Exports a Scene3dDescriptor to Wavefront .obj + .mtl strings in world space. */
export function exportObj(
  scene: Scene3dDescriptor,
  options: ObjExportOptions = {},
): ObjExportResult {
  const mtlName = options.mtlFilename ?? `${scene.name.replace(/\s+/g, "_")}.mtl`;
  const lines: string[] = [`# Exported by Cinecode 3D Engine`, `mtllib ${mtlName}`];
  let vOffset = 1;
  let vtOffset = 1;
  let vnOffset = 1;
  let totalVerts = 0;
  let totalTris = 0;
  let objCount = 0;
  const t = options.time ?? 0;

  const visit = (nodeIdx: number, parentMat: Mat4): void => {
    const node = scene.nodes[nodeIdx];
    if (!node) return;
    let local: Mat4;
    if (node.matrix && node.matrix.length === 16) {
      local = new Float32Array(node.matrix);
    } else {
      const rot = node.spin ? eulerToQuat(node.spin[0] * t, node.spin[1] * t, node.spin[2] * t) : (node.rotation ?? [0, 0, 0, 1]);
      local = mat4FromTrs(node.translation ?? [0, 0, 0], rot, node.scale ?? [1, 1, 1]);
    }
    const world = multiplyMat4(parentMat, local);

    if (node.meshIndex !== undefined) {
      const mesh = scene.meshes[node.meshIndex];
      if (mesh) {
        objCount += 1;
        const objName = (node.name || mesh.name || `object_${objCount}`).replace(/\s+/g, "_");
        lines.push(`o ${objName}`);
        if (mesh.materialIndex !== undefined && scene.materials[mesh.materialIndex]) {
          lines.push(`usemtl ${(scene.materials[mesh.materialIndex]!.name || `material_${mesh.materialIndex}`).replace(/\s+/g, "_")}`);
        }
        const vertCount = Math.floor(mesh.positions.length / 3);
        totalVerts += vertCount;
        for (let i = 0; i < vertCount; i += 1) {
          const [wx, wy, wz] = transformPointMat4(world, mesh.positions[i * 3]!, mesh.positions[i * 3 + 1]!, mesh.positions[i * 3 + 2]!);
          lines.push(`v ${wx.toFixed(6)} ${wy.toFixed(6)} ${wz.toFixed(6)}`);
        }
        const hasUv = mesh.uvs.length === vertCount * 2;
        if (hasUv) {
          for (let i = 0; i < vertCount; i += 1) {
            lines.push(`vt ${mesh.uvs[i * 2]!.toFixed(5)} ${mesh.uvs[i * 2 + 1]!.toFixed(5)}`);
          }
        }
        const hasNorm = mesh.normals.length === mesh.positions.length;
        if (hasNorm) {
          for (let i = 0; i < vertCount; i += 1) {
            const [nx, ny, nz] = transformDirectionMat4(world, mesh.normals[i * 3]!, mesh.normals[i * 3 + 1]!, mesh.normals[i * 3 + 2]!);
            lines.push(`vn ${nx.toFixed(5)} ${ny.toFixed(5)} ${nz.toFixed(5)}`);
          }
        }
        for (let i = 0; i < mesh.indices.length; i += 3) {
          totalTris += 1;
          const a = mesh.indices[i]!, b = mesh.indices[i + 1]!, c = mesh.indices[i + 2]!;
          const fmt = (idx: number): string => {
            const v = vOffset + idx;
            const vt = hasUv ? String(vtOffset + idx) : "";
            const vn = hasNorm ? String(vnOffset + idx) : "";
            if (hasUv && hasNorm) return `${v}/${vt}/${vn}`;
            if (hasNorm) return `${v}//${vn}`;
            if (hasUv) return `${v}/${vt}`;
            return String(v);
          };
          lines.push(`f ${fmt(a)} ${fmt(b)} ${fmt(c)}`);
        }
        vOffset += vertCount;
        if (hasUv) vtOffset += vertCount;
        if (hasNorm) vnOffset += vertCount;
      }
    }
    for (const c of node.children ?? []) visit(c, world);
  };

  for (const rootIdx of scene.rootNodes) visit(rootIdx, identityMat4());

  return {
    obj: `${lines.join("\n")}\n`,
    mtl: buildMtlLibrary(scene),
    stats: { objects: objCount, materials: scene.materials.length, vertices: totalVerts, triangles: totalTris },
  };
}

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
export async function extractScene(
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
  const builder = scene3d(composition.name, { background: bg });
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
