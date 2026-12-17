import { buildMesh, fillQuadGrid, type MeshGeometry } from "./mesh-builder.js";

export interface TorusKnotOptions {
  readonly radius?: number;
  readonly tube?: number;
  readonly tubularSegments?: number;
  readonly radialSegments?: number;
  readonly p?: number;
  readonly q?: number;
}

export interface SpirographOptions {
  readonly fixedRadius?: number;
  readonly movingRadius?: number;
  readonly distance?: number;
  readonly loops?: number;
  readonly ribbonWidth?: number;
  readonly zAmplitude?: number;
  readonly zFrequency?: number;
  readonly steps?: number;
}

export interface VoronoiMeshOptions {
  readonly pointCount?: number;
  readonly radius?: number;
  readonly seed?: number;
  readonly relaxation?: number;
}

export function torusKnot(options: TorusKnotOptions = {}): MeshGeometry {
  const radius = options.radius ?? 1;
  const tube = options.tube ?? 0.3;
  const tubularSegments = Math.max(3, Math.round(options.tubularSegments ?? 64));
  const radialSegments = Math.max(3, Math.round(options.radialSegments ?? 16));
  const p = Math.round(options.p ?? 2);
  const q = Math.round(options.q ?? 3);

  const vertexCount = (tubularSegments + 1) * (radialSegments + 1);
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices = new Uint32Array(tubularSegments * radialSegments * 6);

  const calculatePosition = (u: number): [number, number, number] => {
    const phi = u * p * Math.PI * 2;
    const r0 = 0.5 * (2 + Math.sin(q * u * Math.PI * 2));
    return [radius * r0 * Math.cos(phi), radius * r0 * Math.sin(phi), radius * Math.cos(q * u * Math.PI * 2)];
  };

  let vertexIndex = 0;
  for (let i = 0; i <= tubularSegments; i += 1) {
    const u = i / tubularSegments;
    const p1 = calculatePosition(u);
    const p2 = calculatePosition(u + 0.001);
    const tx = p2[0] - p1[0], ty = p2[1] - p1[1], tz = p2[2] - p1[2];
    const tLen = Math.hypot(tx, ty, tz) || 1;
    const T: [number, number, number] = [tx / tLen, ty / tLen, tz / tLen];
    let B: [number, number, number] = [-T[1], T[0], 0];
    if (Math.hypot(B[0], B[1], B[2]) < 1e-4) B = [0, -T[2], T[1]];
    const bNorm = Math.hypot(B[0], B[1], B[2]) || 1;
    B = [B[0] / bNorm, B[1] / bNorm, B[2] / bNorm];
    const N: [number, number, number] = [T[1] * B[2] - T[2] * B[1], T[2] * B[0] - T[0] * B[2], T[0] * B[1] - T[1] * B[0]];

    for (let j = 0; j <= radialSegments; j += 1) {
      const v = j / radialSegments;
      const cosA = Math.cos(v * Math.PI * 2);
      const sinA = Math.sin(v * Math.PI * 2);
      const normX = cosA * N[0] + sinA * B[0];
      const normY = cosA * N[1] + sinA * B[1];
      const normZ = cosA * N[2] + sinA * B[2];
      positions[vertexIndex * 3] = p1[0] + tube * normX;
      positions[vertexIndex * 3 + 1] = p1[1] + tube * normY;
      positions[vertexIndex * 3 + 2] = p1[2] + tube * normZ;
      normals[vertexIndex * 3] = normX;
      normals[vertexIndex * 3 + 1] = normY;
      normals[vertexIndex * 3 + 2] = normZ;
      uvs[vertexIndex * 2] = u;
      uvs[vertexIndex * 2 + 1] = v;
      vertexIndex += 1;
    }
  }
  fillQuadGrid(indices, radialSegments, tubularSegments);
  return buildMesh(positions, normals, uvs, indices);
}

export function spirograph(options: SpirographOptions = {}): MeshGeometry {
  const R = options.fixedRadius ?? 2.0;
  const r = options.movingRadius ?? 0.6;
  const d = options.distance ?? 0.8;
  const loops = options.loops ?? 5;
  const halfWidth = (options.ribbonWidth ?? 0.15) / 2;
  const zAmp = options.zAmplitude ?? 0.5;
  const zFreq = options.zFrequency ?? 3;
  const steps = Math.max(32, Math.round(options.steps ?? 256));

  const vertexCount = (steps + 1) * 2;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices = new Uint32Array(steps * 6);
  const totalAngle = loops * Math.PI * 2;

  const calculatePoint = (theta: number): [number, number, number] => {
    const k = (R - r) / r;
    return [(R - r) * Math.cos(theta) + d * Math.cos(k * theta), (R - r) * Math.sin(theta) - d * Math.sin(k * theta), zAmp * Math.sin(zFreq * theta)];
  };

  let vertexIndex = 0;
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    const p1 = calculatePoint(u * totalAngle);
    const p2 = calculatePoint(u * totalAngle + 0.001);
    const tx = p2[0] - p1[0], ty = p2[1] - p1[1], tz = p2[2] - p1[2];
    const tLen = Math.hypot(tx, ty, tz) || 1;
    const T: [number, number, number] = [tx / tLen, ty / tLen, tz / tLen];
    let B: [number, number, number] = [T[1], -T[0], 0];
    if (Math.hypot(B[0], B[1], B[2]) < 1e-4) B = [1, 0, 0];
    const bNorm = Math.hypot(B[0], B[1], B[2]) || 1;
    B = [B[0] / bNorm, B[1] / bNorm, B[2] / bNorm];
    const N: [number, number, number] = [T[1] * B[2] - T[2] * B[1], T[2] * B[0] - T[0] * B[2], T[0] * B[1] - T[1] * B[0]];

    for (const sign of [-1, 1] as const) {
      positions[vertexIndex * 3] = p1[0] + sign * B[0] * halfWidth;
      positions[vertexIndex * 3 + 1] = p1[1] + sign * B[1] * halfWidth;
      positions[vertexIndex * 3 + 2] = p1[2] + sign * B[2] * halfWidth;
      normals[vertexIndex * 3] = N[0];
      normals[vertexIndex * 3 + 1] = N[1];
      normals[vertexIndex * 3 + 2] = N[2];
      uvs[vertexIndex * 2] = u;
      uvs[vertexIndex * 2 + 1] = sign < 0 ? 0 : 1;
      vertexIndex += 1;
    }
  }
  for (let i = 0; i < steps; i += 1) {
    const a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, dIdx = (i + 1) * 2 + 1;
    indices[i * 6] = a;
    indices[i * 6 + 1] = c;
    indices[i * 6 + 2] = b;
    indices[i * 6 + 3] = b;
    indices[i * 6 + 4] = c;
    indices[i * 6 + 5] = dIdx;
  }
  return buildMesh(positions, normals, uvs, indices);
}

function lcgRandom(seed: { value: number }): number {
  seed.value = (seed.value * 1664525 + 1013904223) >>> 0;
  return seed.value / 4294967296;
}

export function voronoiMesh(options: VoronoiMeshOptions = {}): MeshGeometry {
  const count = Math.max(8, Math.min(64, Math.round(options.pointCount ?? 24)));
  const radius = options.radius ?? 1;
  const seed = { value: options.seed ?? 42 };
  const points: [number, number, number][] = [];
  for (let i = 0; i < count; i += 1) {
    const phi = lcgRandom(seed) * Math.PI * 2;
    const theta = Math.acos(lcgRandom(seed) * 2 - 1);
    const r = radius * (0.3 + 0.7 * Math.cbrt(lcgRandom(seed)));
    points.push([r * Math.sin(theta) * Math.cos(phi), r * Math.sin(theta) * Math.sin(phi), r * Math.cos(theta)]);
  }

  const positionsList: number[] = [];
  const normalsList: number[] = [];
  const uvsList: number[] = [];
  const indicesList: number[] = [];

  for (let i = 0; i < points.length; i += 1) {
    const center = points[i]!;
    const neighbors = points
      .map((p, idx) => ({ dist: Math.hypot(p[0] - center[0], p[1] - center[1], p[2] - center[2]), idx }))
      .filter((item) => item.idx !== i)
      .sort((a, b) => a.dist - b.dist);
    const cellRadius = neighbors[0]?.dist ? neighbors[0].dist * 0.45 : radius * 0.2;
    const startIndex = positionsList.length / 3;
    positionsList.push(center[0], center[1], center[2]);
    const cNorm = Math.hypot(center[0], center[1], center[2]) || 1;
    normalsList.push(center[0] / cNorm, center[1] / cNorm, center[2] / cNorm);
    uvsList.push(0.5, 0.5);

    for (let s = 0; s < 6; s += 1) {
      const angle = (s / 6) * Math.PI * 2;
      const px = center[0] + cellRadius * Math.cos(angle);
      const py = center[1] + cellRadius * Math.sin(angle);
      const pz = center[2] + cellRadius * 0.3 * Math.sin(angle * 2);
      positionsList.push(px, py, pz);
      const pNorm = Math.hypot(px, py, pz) || 1;
      normalsList.push(px / pNorm, py / pNorm, pz / pNorm);
      uvsList.push((Math.cos(angle) + 1) / 2, (Math.sin(angle) + 1) / 2);
      indicesList.push(startIndex, startIndex + 1 + s, startIndex + 1 + ((s + 1) % 6));
    }
  }
  return buildMesh(new Float32Array(positionsList), new Float32Array(normalsList), new Float32Array(uvsList), new Uint32Array(indicesList));
}
