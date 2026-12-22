import type { SKRSContext2D } from "@napi-rs/canvas";
import type { Text3dClip } from "../core/types/index.js";
import { getRegisteredProjectFonts } from "../renderer/text/fonts.js";
import { LruCache } from "../shared/lru-cache.js";
import type { MeshGeometry } from "./mesh-builder.js";
import { extrudeVectorText, shadeColor, type Text3DMaterial } from "./text-extrude.js";
import type { MeshData } from "./text-mesh.js";

export interface Text3dRenderOptions {
  readonly x?: number;
  readonly y?: number;
  readonly scale?: number;
  readonly rotationY?: number;
  readonly rotationX?: number;
  readonly rotationZ?: number;
  readonly perspective?: number;
  readonly lightDirection?: readonly [number, number, number];
  readonly opacity?: number;
}

interface Triangle {
  readonly points: readonly [number, number][];
  readonly depth: number;
  readonly color: string;
}

function normalize(v: readonly [number, number, number]): [number, number, number] {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

export function renderTextMesh(
  ctx: SKRSContext2D,
  mesh: MeshData,
  material: Text3DMaterial,
  options: Text3dRenderOptions = {},
): void {
  const scale = options.scale ?? 1;
  const centerX = options.x ?? 0;
  const centerY = options.y ?? 0;
  const rotationY = (options.rotationY ?? 0) * (Math.PI / 180);
  const rotationX = (options.rotationX ?? 0) * (Math.PI / 180);
  const rotationZ = (options.rotationZ ?? 0) * (Math.PI / 180);
  const focal = options.perspective === 0 ? 0 : Math.max(120, options.perspective ?? 1000);
  const light = normalize(options.lightDirection ?? [0.3, -0.4, -1]);
  const originX = mesh.width / 2;
  const originY = mesh.height / 2;
  const cosY = Math.cos(rotationY), sinY = Math.sin(rotationY);
  const cosX = Math.cos(rotationX), sinX = Math.sin(rotationX);
  const cosZ = Math.cos(rotationZ), sinZ = Math.sin(rotationZ);

  const rotateVec = (x: number, y: number, z: number): readonly [number, number, number] => {
    const x1 = x * cosY + z * sinY;
    const z1 = -x * sinY + z * cosY;
    const y2 = y * cosX - z1 * sinX;
    const z2 = y * sinX + z1 * cosX;
    return [x1 * cosZ - y2 * sinZ, x1 * sinZ + y2 * cosZ, z2];
  };

  const project = (index: number): [number, number, number] => {
    const [rx, ry, rz] = rotateVec(
      mesh.vertices[index * 3]! - originX,
      mesh.vertices[index * 3 + 1]! - originY,
      mesh.vertices[index * 3 + 2]!,
    );
    const sx = rx * scale;
    const sy = ry * scale;
    const sz = rz * scale;
    const p = focal > 0 ? focal / Math.max(40, focal - sz) : 1;
    return [centerX + sx * p, centerY + sy * p, sz];
  };

  const triangles: Triangle[] = [];
  const addGroup = (indices: Uint32Array, baseColor: string): void => {
    for (let i = 0; i < indices.length; i += 3) {
      const ia = indices[i]!, ib = indices[i + 1]!, ic = indices[i + 2]!;
      const a = project(ia), b = project(ib), c = project(ic);
      const [tx, ty, tz] = rotateVec(
        mesh.normals[ia * 3]!,
        mesh.normals[ia * 3 + 1]!,
        mesh.normals[ia * 3 + 2]!,
      );
      const diffuse = Math.max(0.25, -(tx * light[0] + ty * light[1] + tz * light[2]));
      triangles.push({
        points: [[a[0], a[1]], [b[0], b[1]], [c[0], c[1]]],
        depth: (a[2] + b[2] + c[2]) / 3,
        color: shadeColor(baseColor, 0.55 + diffuse * 0.75),
      });
    }
  };

  addGroup(mesh.backFaceIndices, material.backColor);
  addGroup(mesh.sideWallIndices, material.sideColor);
  addGroup(mesh.frontFaceIndices, material.frontColor);
  triangles.sort((left, right) => left.depth - right.depth);

  ctx.save();
  ctx.globalAlpha = options.opacity ?? 1;
  for (const triangle of triangles) {
    ctx.beginPath();
    ctx.moveTo(triangle.points[0]![0], triangle.points[0]![1]);
    ctx.lineTo(triangle.points[1]![0], triangle.points[1]![1]);
    ctx.lineTo(triangle.points[2]![0], triangle.points[2]![1]);
    ctx.closePath();
    ctx.fillStyle = triangle.color;
    ctx.fill();
  }
  ctx.restore();
}

export function projectMeshBounds(mesh: MeshData, options: Text3dRenderOptions = {}): { readonly width: number; readonly height: number } {
  const scale = options.scale ?? 1;
  return { width: mesh.width * scale, height: mesh.height * scale };
}

const fallbackMeshCache = new LruCache<string, MeshData>({ maxEntries: 64 });
const sessionMeshCaches = new WeakMap<object, LruCache<string, MeshData>>();

function getTextMeshCache(session?: object): LruCache<string, MeshData> {
  if (!session) return fallbackMeshCache;
  let cache = sessionMeshCaches.get(session);
  if (!cache) {
    cache = new LruCache<string, MeshData>({ maxEntries: 64 });
    sessionMeshCaches.set(session, cache);
  }
  return cache;
}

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
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < count; i += 1) {
    const x = geometry.positions[i * 3]!, y = -geometry.positions[i * 3 + 1]!;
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
  const front: number[] = [], back: number[] = [], side: number[] = [];
  for (let i = 0; i < geometry.indices.length; i += 3) {
    const ia = geometry.indices[i]!, ib = geometry.indices[i + 1]!, ic = geometry.indices[i + 2]!;
    const nz = normals[ia * 3 + 2] ?? 0;
    if (nz > 0.5) front.push(ia, ib, ic);
    else if (nz < -0.5) back.push(ia, ib, ic);
    else side.push(ia, ib, ic);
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

export async function extrudeTextMesh(clip: Text3dClip, strictFonts = false, session?: object): Promise<MeshData> {
  if (clip.content.trim().length === 0) return emptyMeshData();
  const depth = Math.max(0.5, clip.extrusionDepth ?? 20);
  const bevelOffset = clip.bevel === true ? Math.max(0.5, clip.bevelDepth ?? 2) : 0;
  const requestedFamily = clip.fontFamily;
  const effectiveFamily = strictFonts || !requestedFamily
    ? requestedFamily
    : getRegisteredProjectFonts().find((f) => f.family.toLowerCase() === requestedFamily.toLowerCase())?.family ?? requestedFamily;
  const key = `${clip.content}|${effectiveFamily ?? ""}|${clip.fontSize}|${depth}|${bevelOffset}`;
  const cache = getTextMeshCache(session);
  const cached = cache.get(key);
  if (cached) return cached;
  const geometry = await extrudeVectorText(clip.content, {
    fontFamily: effectiveFamily,
    fontSize: Math.max(8, clip.fontSize),
    depth,
    bevelOffset,
    placeholder: !strictFonts,
  });
  const mesh = geometryToMeshData(geometry);
  cache.set(key, mesh);
  return mesh;
}
