import {
  eulerToQuat,
  identityMatrix4,
  multiplyMatrices4,
  transformDirectionMat4,
  transformPointMat4,
  trsMatrix4,
} from "../camera-math.js";
import type { Scene3dDescriptor } from "../scene-builder.js";
import type { Mat4 } from "../skeleton/types.js";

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
export function exportSceneToObj(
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
      local = trsMatrix4(node.translation ?? [0, 0, 0], rot, node.scale ?? [1, 1, 1]);
    }
    const world = multiplyMatrices4(parentMat, local);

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

  for (const rootIdx of scene.rootNodes) visit(rootIdx, identityMatrix4());

  return {
    obj: `${lines.join("\n")}\n`,
    mtl: buildMtlLibrary(scene),
    stats: { objects: objCount, materials: scene.materials.length, vertices: totalVerts, triangles: totalTris },
  };
}
