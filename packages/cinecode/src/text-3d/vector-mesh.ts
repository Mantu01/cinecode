import type { Text3dClip } from "../core/types/index.js";
import type { MeshGeometry } from "../model-3d/primitives/mesh-builder.js";
import { getBundledFontPath } from "../renderer/text/bundled-fonts.js";
import { extrudeVectorText } from "./extruder.js";
import type { MeshData } from "./mesh.js";

const VECTOR_MESH_CACHE_MAX = 64;
const vectorMeshCache = new Map<string, MeshData>();

function emptyMeshData(): MeshData {
  return {
    vertices: new Float32Array(0),
    normals: new Float32Array(0),
    uvs: new Float32Array(0),
    indices: new Uint32Array(0),
    frontFaceIndices: new Uint32Array(0),
    backFaceIndices: new Uint32Array(0),
    sideWallIndices: new Uint32Array(0),
    width: 1,
    height: 1,
  };
}

function geometryToMeshData(geometry: MeshGeometry): MeshData {
  const count = Math.floor(geometry.positions.length / 3);
  if (count === 0) return emptyMeshData();

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < count; i += 1) {
    const x = geometry.positions[i * 3]!;
    const y = -geometry.positions[i * 3 + 1]!;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const vertices = new Float32Array(geometry.positions.length);
  const normals = new Float32Array(geometry.normals.length);
  for (let i = 0; i < count; i += 1) {
    vertices[i * 3] = geometry.positions[i * 3]! - minX;
    vertices[i * 3 + 1] = -geometry.positions[i * 3 + 1]! - minY;
    vertices[i * 3 + 2] = geometry.positions[i * 3 + 2]!;
    normals[i * 3] = geometry.normals[i * 3]!;
    normals[i * 3 + 1] = -(geometry.normals[i * 3 + 1] ?? 0);
    normals[i * 3 + 2] = geometry.normals[i * 3 + 2]!;
  }

  const front: number[] = [];
  const back: number[] = [];
  const side: number[] = [];
  for (let i = 0; i < geometry.indices.length; i += 3) {
    const ia = geometry.indices[i]!;
    const ib = geometry.indices[i + 1]!;
    const ic = geometry.indices[i + 2]!;
    const nz = normals[ia * 3 + 2] ?? 0;
    if (nz > 0.5) {
      front.push(ia, ib, ic);
    } else if (nz < -0.5) {
      back.push(ia, ib, ic);
    } else {
      side.push(ia, ib, ic);
    }
  }

  return {
    vertices,
    normals,
    uvs: new Float32Array(geometry.uvs),
    indices: new Uint32Array(geometry.indices),
    frontFaceIndices: new Uint32Array(front),
    backFaceIndices: new Uint32Array(back),
    sideWallIndices: new Uint32Array(side),
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

/** Extrudes vector font outlines into cached Canvas-oriented `MeshData`. */
export async function extrudeText3dClipMesh(clip: Text3dClip, strictFonts = false): Promise<MeshData> {
  if (clip.content.trim().length === 0) return emptyMeshData();
  const depth = Math.max(0.5, clip.extrusionDepth ?? 20);
  const bevelOffset = clip.bevel === true ? Math.max(0.5, clip.bevelDepth ?? 2) : 0;
  const requestedFamily = clip.fontFamily;
  const effectiveFamily =
    strictFonts || !requestedFamily || getBundledFontPath(requestedFamily)
      ? requestedFamily
      : "Cinecode Sans";
  const key = `${clip.content}|${effectiveFamily ?? ""}|${clip.fontSize}|${depth}|${bevelOffset}`;
  const cached = vectorMeshCache.get(key);
  if (cached) return cached;

  const geometry = await extrudeVectorText(clip.content, {
    fontFamily: effectiveFamily,
    fontSize: Math.max(8, clip.fontSize),
    depth,
    bevelOffset,
    placeholder: !strictFonts,
  });
  const mesh = geometryToMeshData(geometry);
  if (vectorMeshCache.size >= VECTOR_MESH_CACHE_MAX) {
    const oldest = vectorMeshCache.keys().next().value;
    if (oldest !== undefined) vectorMeshCache.delete(oldest);
  }
  vectorMeshCache.set(key, mesh);
  return mesh;
}

