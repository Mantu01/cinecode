import { createError, ErrorCode } from "../errors/codes.js";
import { buildMesh, computeTangents, fillQuadGrid, type MeshGeometry } from "./mesh-builder.js";
import { spirograph, voronoiMesh, torusKnot, type SpirographOptions, type TorusKnotOptions, type VoronoiMeshOptions } from "./primitives-curves.js";

export { buildMesh, computeTangents, type MeshGeometry };
export {
  spirograph,
  spirograph as createSpirographRibbon,
  voronoiMesh,
  torusKnot,
  type SpirographOptions,
  type TorusKnotOptions,
  type VoronoiMeshOptions,
};

export interface IcosahedronOptions {
  readonly radius?: number;
  readonly subdivisions?: number;
}

export interface HyperboloidOptions {
  readonly waistRadius?: number;
  readonly height?: number;
  readonly radialSegments?: number;
  readonly heightSegments?: number;
  readonly flare?: number;
  readonly sheets?: 1 | 2;
}

export interface MobiusStripOptions {
  readonly radius?: number;
  readonly width?: number;
  readonly twists?: number;
  readonly uSegments?: number;
  readonly vSegments?: number;
}

export interface GridMeshOptions {
  readonly width?: number;
  readonly depth?: number;
  readonly segmentsX?: number;
  readonly segmentsZ?: number;
}

export type PrimitiveShape = "icosahedron" | "torus-knot" | "hyperboloid" | "mobius-strip" | "spirograph" | "voronoi" | "grid";
export type PrimitiveType = PrimitiveShape;
export type PrimitiveMeshOptions = Record<string, unknown>;

export function icosahedron(options: IcosahedronOptions = {}): MeshGeometry {
  const radius = options.radius ?? 1;
  const subdivisions = Math.max(0, Math.min(5, Math.round(options.subdivisions ?? 2)));
  const t = (1.0 + Math.sqrt(5.0)) / 2.0;
  const basePositions: number[][] = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ];
  let faces: [number, number, number][] = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  const vertices = basePositions.map((p) => {
    const len = Math.hypot(p[0]!, p[1]!, p[2]!) || 1;
    return [p[0]! / len, p[1]! / len, p[2]! / len];
  });
  const midpointCache = new Map<string, number>();
  const getMidpoint = (p1: number, p2: number): number => {
    const key = p1 < p2 ? `${p1}_${p2}` : `${p2}_${p1}`;
    const cached = midpointCache.get(key);
    if (cached !== undefined) return cached;
    const v1 = vertices[p1]!, v2 = vertices[p2]!;
    const mx = (v1[0]! + v2[0]!) / 2, my = (v1[1]! + v2[1]!) / 2, mz = (v1[2]! + v2[2]!) / 2;
    const len = Math.hypot(mx, my, mz) || 1;
    const index = vertices.length;
    vertices.push([mx / len, my / len, mz / len]);
    midpointCache.set(key, index);
    return index;
  };
  for (let s = 0; s < subdivisions; s += 1) {
    const nextFaces: [number, number, number][] = [];
    for (const [v1, v2, v3] of faces) {
      const a = getMidpoint(v1, v2), b = getMidpoint(v2, v3), c = getMidpoint(v3, v1);
      nextFaces.push([v1, a, c], [v2, b, a], [v3, c, b], [a, b, c]);
    }
    faces = nextFaces;
  }
  const positions = new Float32Array(vertices.length * 3);
  const normals = new Float32Array(vertices.length * 3);
  const uvs = new Float32Array(vertices.length * 2);
  for (let i = 0; i < vertices.length; i += 1) {
    const v = vertices[i]!;
    positions[i * 3] = v[0]! * radius;
    positions[i * 3 + 1] = v[1]! * radius;
    positions[i * 3 + 2] = v[2]! * radius;
    normals[i * 3] = v[0]!;
    normals[i * 3 + 1] = v[1]!;
    normals[i * 3 + 2] = v[2]!;
    uvs[i * 2] = Math.atan2(v[2]!, v[0]!) / (Math.PI * 2) + 0.5;
    uvs[i * 2 + 1] = Math.asin(Math.max(-1, Math.min(1, v[1]!))) / Math.PI + 0.5;
  }
  const indices = new Uint32Array(faces.length * 3);
  for (let i = 0; i < faces.length; i += 1) {
    indices[i * 3] = faces[i]![0];
    indices[i * 3 + 1] = faces[i]![1];
    indices[i * 3 + 2] = faces[i]![2];
  }
  return buildMesh(positions, normals, uvs, indices);
}

export function hyperboloidMesh(options: HyperboloidOptions = {}): MeshGeometry {
  const waist = options.waistRadius ?? 0.5;
  const height = options.height ?? 2;
  const flare = options.flare ?? 1.2;
  const radialSegments = Math.max(3, Math.round(options.radialSegments ?? 32));
  const heightSegments = Math.max(2, Math.round(options.heightSegments ?? 20));
  const vertexCount = (heightSegments + 1) * (radialSegments + 1);
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices = new Uint32Array(heightSegments * radialSegments * 6);

  let vertexIndex = 0;
  for (let yIndex = 0; yIndex <= heightSegments; yIndex += 1) {
    const v = yIndex / heightSegments;
    const normalizedY = (v - 0.5) * 2;
    const radiusAtY = waist * Math.sqrt(1 + flare * normalizedY * normalizedY);
    const drDy = (waist * flare * normalizedY) / (Math.sqrt(1 + flare * normalizedY * normalizedY) * (height / 2));
    for (let xIndex = 0; xIndex <= radialSegments; xIndex += 1) {
      const u = xIndex / radialSegments;
      const cosA = Math.cos(u * Math.PI * 2);
      const sinA = Math.sin(u * Math.PI * 2);
      positions[vertexIndex * 3] = radiusAtY * cosA;
      positions[vertexIndex * 3 + 1] = (v - 0.5) * height;
      positions[vertexIndex * 3 + 2] = radiusAtY * sinA;
      const nLen = Math.hypot(cosA, -drDy, sinA) || 1;
      normals[vertexIndex * 3] = cosA / nLen;
      normals[vertexIndex * 3 + 1] = -drDy / nLen;
      normals[vertexIndex * 3 + 2] = sinA / nLen;
      uvs[vertexIndex * 2] = u;
      uvs[vertexIndex * 2 + 1] = v;
      vertexIndex += 1;
    }
  }
  fillQuadGrid(indices, radialSegments, heightSegments);
  return buildMesh(positions, normals, uvs, indices);
}

export function mobiusStrip(options: MobiusStripOptions = {}): MeshGeometry {
  const radius = options.radius ?? 1;
  const width = options.width ?? 0.4;
  const twists = options.twists ?? 1;
  const uSegments = Math.max(8, Math.round(options.uSegments ?? 64));
  const vSegments = Math.max(1, Math.round(options.vSegments ?? 8));
  const vertexCount = (uSegments + 1) * (vSegments + 1);
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices = new Uint32Array(uSegments * vSegments * 6);

  let vertexIndex = 0;
  for (let ui = 0; ui <= uSegments; ui += 1) {
    const uNorm = ui / uSegments;
    const u = uNorm * Math.PI * 2;
    const halfTwist = (twists * u) / 2;
    const cosHalf = Math.cos(halfTwist), sinHalf = Math.sin(halfTwist);
    const cosU = Math.cos(u), sinU = Math.sin(u);
    for (let vi = 0; vi <= vSegments; vi += 1) {
      const vNorm = vi / vSegments;
      const v = (vNorm - 0.5) * width;
      const r = radius + v * cosHalf;
      positions[vertexIndex * 3] = r * cosU;
      positions[vertexIndex * 3 + 1] = v * sinHalf;
      positions[vertexIndex * 3 + 2] = r * sinU;
      const duX = -radius * sinU - v * cosHalf * sinU - 0.5 * twists * v * sinHalf * cosU;
      const duY = 0.5 * twists * v * cosHalf;
      const duZ = radius * cosU + v * cosHalf * cosU - 0.5 * twists * v * sinHalf * sinU;
      const dvX = cosHalf * cosU, dvY = sinHalf, dvZ = cosHalf * sinU;
      const nx = duY * dvZ - duZ * dvY, ny = duZ * dvX - duX * dvZ, nz = duX * dvY - duY * dvX;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      normals[vertexIndex * 3] = nx / nLen;
      normals[vertexIndex * 3 + 1] = ny / nLen;
      normals[vertexIndex * 3 + 2] = nz / nLen;
      uvs[vertexIndex * 2] = uNorm;
      uvs[vertexIndex * 2 + 1] = vNorm;
      vertexIndex += 1;
    }
  }
  fillQuadGrid(indices, vSegments, uSegments);
  return buildMesh(positions, normals, uvs, indices);
}

export function gridMesh(options: GridMeshOptions = {}): MeshGeometry {
  const width = options.width ?? 10;
  const depth = options.depth ?? 10;
  const segmentsX = Math.max(1, Math.round(options.segmentsX ?? 16));
  const segmentsZ = Math.max(1, Math.round(options.segmentsZ ?? 16));
  const positions = new Float32Array((segmentsX + 1) * (segmentsZ + 1) * 3);
  const normals = new Float32Array((segmentsX + 1) * (segmentsZ + 1) * 3);
  const uvs = new Float32Array((segmentsX + 1) * (segmentsZ + 1) * 2);
  const indices = new Uint32Array(segmentsX * segmentsZ * 6);
  let vi = 0;
  for (let zi = 0; zi <= segmentsZ; zi += 1) {
    const v = zi / segmentsZ;
    const z = (v - 0.5) * depth;
    for (let xi = 0; xi <= segmentsX; xi += 1) {
      const u = xi / segmentsX;
      positions[vi * 3] = (u - 0.5) * width;
      positions[vi * 3 + 1] = 0;
      positions[vi * 3 + 2] = z;
      normals[vi * 3 + 1] = 1;
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = v;
      vi += 1;
    }
  }
  fillQuadGrid(indices, segmentsX, segmentsZ);
  return buildMesh(positions, normals, uvs, indices);
}

export function primitiveMesh(shape: PrimitiveShape | string, options: Record<string, unknown> = {}): MeshGeometry {
  switch (shape) {
    case "grid": return gridMesh(options as GridMeshOptions);
    case "torus-knot": return torusKnot(options as TorusKnotOptions);
    case "hyperboloid": return hyperboloidMesh(options as HyperboloidOptions);
    case "mobius-strip":
    case "mobius": return mobiusStrip(options as MobiusStripOptions);
    case "spirograph": return spirograph(options as SpirographOptions);
    case "voronoi":
    case "voronoi-mesh": return voronoiMesh(options as VoronoiMeshOptions);
    case "icosahedron": return icosahedron(options as IcosahedronOptions);
    default:
      throw createError(ErrorCode.CC1008, {
        format: String(shape),
        supported: "grid, torus-knot, hyperboloid, mobius-strip, spirograph, voronoi, icosahedron",
      });
  }
}
