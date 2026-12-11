import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createError, ErrorCode } from "../errors/index.js";
import type { RgbColor } from "./materials/types.js";
import {
  computeFlatNormals,
  createMaterial3d,
  type Scene3dDescriptor,
  type Scene3dMaterial,
  type Scene3dMesh,
} from "./scene-builder.js";

function parseMaterialColors(mtlRaw: string): Map<string, RgbColor> {
  const colors = new Map<string, RgbColor>();
  let current: string | null = null;
  for (const line of mtlRaw.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === "newmtl" && parts[1]) {
      current = parts[1];
    } else if (parts[0] === "Kd" && current && parts.length >= 4) {
      const r = Number(parts[1]);
      const g = Number(parts[2]);
      const b = Number(parts[3]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        colors.set(current, [r, g, b]);
      }
    }
  }
  return colors;
}

function resolveObjIndex(raw: string | undefined, length: number): number {
  if (!raw) return -1;
  const idx = Number.parseInt(raw, 10);
  if (!Number.isFinite(idx) || idx === 0) return -1;
  return idx > 0 ? idx - 1 : length + idx;
}

/** Parses a Wavefront `.obj` mesh (and optional `.mtl` materials) into `Scene3dDescriptor`. */
export async function loadObjScene(src: string): Promise<Scene3dDescriptor> {
  const raw = await readFile(src, "utf8");
  const baseDir = dirname(src);
  const rawPositions: [number, number, number][] = [];
  const rawUvs: [number, number][] = [];
  const rawNormals: [number, number, number][] = [];
  const mtlColors = new Map<string, RgbColor>();

  interface MeshBucket {
    readonly positions: number[];
    readonly normals: number[];
    readonly uvs: number[];
    readonly indices: number[];
    hasNormals: boolean;
    readonly materialName: string | null;
  }

  const buckets = new Map<string, MeshBucket>();
  let activeMaterial: string | null = null;
  const getBucket = (matName: string | null): MeshBucket => {
    const key = matName ?? "__default__";
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { positions: [], normals: [], uvs: [], indices: [], hasNormals: false, materialName: matName };
      buckets.set(key, bucket);
    }
    return bucket;
  };

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    const op = parts[0];
    if (op === "mtllib" && parts[1]) {
      const mtlPath = resolve(baseDir, parts[1]);
      if (existsSync(mtlPath)) {
        for (const [k, v] of parseMaterialColors(await readFile(mtlPath, "utf8"))) {
          mtlColors.set(k, v);
        }
      }
    } else if (op === "usemtl" && parts[1]) {
      activeMaterial = parts[1];
    } else if (op === "v" && parts.length >= 4) {
      rawPositions.push([Number(parts[1]) || 0, Number(parts[2]) || 0, Number(parts[3]) || 0]);
    } else if (op === "vt" && parts.length >= 3) {
      rawUvs.push([Number(parts[1]) || 0, 1 - (Number(parts[2]) || 0)]);
    } else if (op === "vn" && parts.length >= 4) {
      rawNormals.push([Number(parts[1]) || 0, Number(parts[2]) || 0, Number(parts[3]) || 0]);
    } else if (op === "f" && parts.length >= 4) {
      const bucket = getBucket(activeMaterial);
      const faceVerts: number[] = [];
      for (let i = 1; i < parts.length; i += 1) {
        const [vTok, vtTok, vnTok] = parts[i]!.split("/");
        const vi = resolveObjIndex(vTok, rawPositions.length);
        if (vi < 0 || vi >= rawPositions.length) continue;
        const pos = rawPositions[vi]!;
        const vti = resolveObjIndex(vtTok, rawUvs.length);
        const uv: readonly [number, number] = vti >= 0 && vti < rawUvs.length ? rawUvs[vti]! : [0, 0];
        const vni = resolveObjIndex(vnTok, rawNormals.length);
        const norm = vni >= 0 && vni < rawNormals.length ? rawNormals[vni]! : null;
        if (norm) bucket.hasNormals = true;
        const outIdx = bucket.positions.length / 3;
        bucket.positions.push(pos[0], pos[1], pos[2]);
        bucket.uvs.push(uv[0], uv[1]);
        bucket.normals.push(norm ? norm[0] : 0, norm ? norm[1] : 1, norm ? norm[2] : 0);
        faceVerts.push(outIdx);
      }
      for (let i = 1; i + 1 < faceVerts.length; i += 1) {
        bucket.indices.push(faceVerts[0]!, faceVerts[i]!, faceVerts[i + 1]!);
      }
    }
  }

  const materials: Scene3dMaterial[] = [];
  const meshes: Scene3dMesh[] = [];
  for (const bucket of buckets.values()) {
    if (bucket.indices.length === 0) continue;
    const matIdx = materials.length;
    const kd = bucket.materialName ? mtlColors.get(bucket.materialName) : undefined;
    materials.push(
      createMaterial3d({
        name: bucket.materialName ?? `obj-mat-${matIdx}`,
        baseColor: kd ? [kd[0], kd[1], kd[2], 1] : [0.8, 0.8, 0.8, 1],
      }),
    );
    const positions = new Float32Array(bucket.positions);
    const indices = new Uint32Array(bucket.indices);
    const normals = bucket.hasNormals ? new Float32Array(bucket.normals) : computeFlatNormals(positions, indices);
    meshes.push({
      name: `obj-mesh-${matIdx}`,
      positions,
      normals,
      uvs: new Float32Array(bucket.uvs),
      indices,
      materialIndex: matIdx,
    });
  }

  if (meshes.length === 0) {
    throw createError(ErrorCode.CC2002, { type: "obj", path: src }, { fixHint: "Verify the .obj file contains vertex positions (v) and triangular or polygonal faces (f)." });
  }

  return {
    name: src,
    meshes,
    materials,
    nodes: meshes.map((mesh, i) => ({ name: mesh.name, meshIndex: i })),
    rootNodes: meshes.map((_, i) => i),
    cameras: [{ name: "default-camera", position: [0, 0, 5], target: [0, 0, 0], fov: Math.PI / 4, near: 0.1, far: 1000 }],
    lights: [{ name: "default-sun", type: "directional", direction: [0.4, -0.8, 0.5], color: [1, 1, 1], intensity: 1.5, castShadows: true }],
  };
}
