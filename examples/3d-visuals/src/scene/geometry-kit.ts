import { buildMesh, type MeshGeometry } from "cinecode/model-3d";
import type { Vec2, Vec3 } from "./types.ts";

export function makeTranslationMatrix(x: number, y: number, z: number): Float32Array {
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}

export function makeTransformMatrix(
  tx: number,
  ty: number,
  tz: number,
  rxDeg = 0,
  ryDeg = 0,
  rzDeg = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): Float32Array {
  const rx = (rxDeg * Math.PI) / 180;
  const ry = (ryDeg * Math.PI) / 180;
  const rz = (rzDeg * Math.PI) / 180;
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);

  const r00 = cy * cz;
  const r01 = cz * sxr * syr - cx * szr;
  const r02 = cx * cz * syr + sxr * szr;
  const r10 = cy * szr;
  const r11 = cx * cz + sxr * syr * szr;
  const r12 = cx * syr * szr - cz * sxr;
  const r20 = -syr;
  const r21 = cy * sxr;
  const r22 = cx * cy;

  const m = new Float32Array(16);
  m[0] = r00 * sx;
  m[1] = r10 * sx;
  m[2] = r20 * sx;
  m[3] = 0;
  m[4] = r01 * sy;
  m[5] = r11 * sy;
  m[6] = r21 * sy;
  m[7] = 0;
  m[8] = r02 * sz;
  m[9] = r12 * sz;
  m[10] = r22 * sz;
  m[11] = 0;
  m[12] = tx;
  m[13] = ty;
  m[14] = tz;
  m[15] = 1;
  return m;
}

export function multiplyMat4(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) {
        sum += a[k * 4 + row]! * b[col * 4 + k]!;
      }
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

export function transformGeometry(geo: MeshGeometry, matrix: Float32Array): MeshGeometry {
  const count = geo.positions.length / 3;
  const positions = new Float32Array(geo.positions.length);
  const normals = new Float32Array(geo.normals.length);
  const uvs = new Float32Array(geo.uvs);
  const indices = new Uint32Array(geo.indices);

  const m00 = matrix[0]!, m01 = matrix[4]!, m02 = matrix[8]!, m03 = matrix[12]!;
  const m10 = matrix[1]!, m11 = matrix[5]!, m12 = matrix[9]!, m13 = matrix[13]!;
  const m20 = matrix[2]!, m21 = matrix[6]!, m22 = matrix[10]!, m23 = matrix[14]!;

  const c00 = m11 * m22 - m12 * m21;
  const c01 = m12 * m20 - m10 * m22;
  const c02 = m10 * m21 - m11 * m20;
  const c10 = m02 * m21 - m01 * m22;
  const c11 = m00 * m22 - m02 * m20;
  const c12 = m01 * m20 - m00 * m21;
  const c20 = m01 * m12 - m02 * m11;
  const c21 = m02 * m10 - m00 * m12;
  const c22 = m00 * m11 - m01 * m10;

  for (let i = 0; i < count; i += 1) {
    const x = geo.positions[i * 3]!;
    const y = geo.positions[i * 3 + 1]!;
    const z = geo.positions[i * 3 + 2]!;
    positions[i * 3] = m00 * x + m01 * y + m02 * z + m03;
    positions[i * 3 + 1] = m10 * x + m11 * y + m12 * z + m13;
    positions[i * 3 + 2] = m20 * x + m21 * y + m22 * z + m23;

    const nx = geo.normals[i * 3]!;
    const ny = geo.normals[i * 3 + 1]!;
    const nz = geo.normals[i * 3 + 2]!;
    const tnx = c00 * nx + c01 * ny + c02 * nz;
    const tny = c10 * nx + c11 * ny + c12 * nz;
    const tnz = c20 * nx + c21 * ny + c22 * nz;
    const len = Math.hypot(tnx, tny, tnz) || 1;
    normals[i * 3] = tnx / len;
    normals[i * 3 + 1] = tny / len;
    normals[i * 3 + 2] = tnz / len;
  }

  return buildMesh(positions, normals, uvs, indices);
}

export function translateGeometry(geo: MeshGeometry, x: number, y: number, z: number): MeshGeometry {
  return transformGeometry(geo, makeTranslationMatrix(x, y, z));
}

export function mergeMeshGeometries(parts: readonly MeshGeometry[]): MeshGeometry {
  if (parts.length === 1) return parts[0]!;
  let totalVerts = 0;
  let totalIndices = 0;
  for (const part of parts) {
    totalVerts += part.positions.length / 3;
    totalIndices += part.indices.length;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const part of parts) {
    const vCount = part.positions.length / 3;
    positions.set(part.positions, vOffset * 3);
    normals.set(part.normals, vOffset * 3);
    uvs.set(part.uvs, vOffset * 2);
    for (let i = 0; i < part.indices.length; i += 1) {
      indices[iOffset + i] = part.indices[i]! + vOffset;
    }
    vOffset += vCount;
    iOffset += part.indices.length;
  }

  return buildMesh(positions, normals, uvs, indices);
}

export function computeGeometryBounds(geo: MeshGeometry): { readonly min: Vec3; readonly max: Vec3 } {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < geo.positions.length; i += 3) {
    const x = geo.positions[i]!;
    const y = geo.positions[i + 1]!;
    const z = geo.positions[i + 2]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return {
    min: [Number.isFinite(minX) ? minX : 0, Number.isFinite(minY) ? minY : 0, Number.isFinite(minZ) ? minZ : 0],
    max: [Number.isFinite(maxX) ? maxX : 0, Number.isFinite(maxY) ? maxY : 0, Number.isFinite(maxZ) ? maxZ : 0],
  };
}

export function createBeveledBox(
  width: number,
  height: number,
  depth: number,
  bevel = 0.003,
  filletSteps = 2,
): MeshGeometry {
  const b = Math.max(0, Math.min(bevel, width * 0.45, height * 0.45, depth * 0.45));
  if (b <= 1e-5) {
    return createSharpBox(width, height, depth);
  }
  const hx = width * 0.5;
  const hy = height * 0.5;
  const hz = depth * 0.5;
  const ix = hx - b;
  const iy = hy - b;
  const iz = hz - b;

  const gridSize = 2 * filletSteps + 2;
  const axisCoords = (inner: number, outer: number): number[] => {
    const coords: number[] = [];
    for (let i = 0; i <= filletSteps; i += 1) {
      coords.push(-outer + (b * i) / filletSteps);
    }
    for (let i = 0; i <= filletSteps; i += 1) {
      coords.push(inner + (b * i) / filletSteps);
    }
    return coords;
  };

  const xs = axisCoords(ix, hx);
  const ys = axisCoords(iy, hy);
  const zs = axisCoords(iz, hz);

  const clampVal = (v: number, lim: number): number => Math.max(-lim, Math.min(lim, v));

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const faces: readonly {
    readonly axis: "x" | "y" | "z";
    readonly sign: 1 | -1;
  }[] = [
    { axis: "z", sign: 1 },
    { axis: "z", sign: -1 },
    { axis: "x", sign: 1 },
    { axis: "x", sign: -1 },
    { axis: "y", sign: 1 },
    { axis: "y", sign: -1 },
  ];

  const nGrid = gridSize;
  for (const face of faces) {
    const baseVertex = positions.length / 3;
    for (let iv = 0; iv < nGrid; iv += 1) {
      for (let iu = 0; iu < nGrid; iu += 1) {
        let px = 0, py = 0, pz = 0;
        let u = 0, v = 0;
        if (face.axis === "z") {
          px = face.sign > 0 ? xs[iu]! : xs[nGrid - 1 - iu]!;
          py = ys[iv]!;
          pz = face.sign * hz;
          u = (px + hx) / width;
          v = (py + hy) / height;
        } else if (face.axis === "x") {
          px = face.sign * hx;
          py = ys[iv]!;
          pz = face.sign > 0 ? zs[nGrid - 1 - iu]! : zs[iu]!;
          u = (pz + hz) / depth;
          v = (py + hy) / height;
        } else {
          px = xs[iu]!;
          py = face.sign * hy;
          pz = face.sign > 0 ? zs[nGrid - 1 - iv]! : zs[iv]!;
          u = (px + hx) / width;
          v = (pz + hz) / depth;
        }

        const cx = clampVal(px, ix);
        const cy = clampVal(py, iy);
        const cz = clampVal(pz, iz);
        let nx = px - cx;
        let ny = py - cy;
        let nz = pz - cz;
        const len = Math.hypot(nx, ny, nz);
        if (len > 1e-7) {
          nx /= len;
          ny /= len;
          nz /= len;
        } else {
          nx = face.axis === "x" ? face.sign : 0;
          ny = face.axis === "y" ? face.sign : 0;
          nz = face.axis === "z" ? face.sign : 0;
        }
        positions.push(cx + nx * b, cy + ny * b, cz + nz * b);
        normals.push(nx, ny, nz);
        uvs.push(u, v);
      }
    }
    for (let iv = 0; iv < nGrid - 1; iv += 1) {
      for (let iu = 0; iu < nGrid - 1; iu += 1) {
        const a = baseVertex + iv * nGrid + iu;
        const c = a + 1;
        const d = a + nGrid;
        const e = d + 1;
        indices.push(a, c, e, a, e, d);
      }
    }
  }

  return buildMesh(
    new Float32Array(positions),
    new Float32Array(normals),
    new Float32Array(uvs),
    new Uint32Array(indices),
  );
}

function createSharpBox(width: number, height: number, depth: number): MeshGeometry {
  const hx = width * 0.5;
  const hy = height * 0.5;
  const hz = depth * 0.5;
  const p = [
    -hx, -hy, hz, hx, -hy, hz, hx, hy, hz, -hx, hy, hz,
    hx, -hy, -hz, -hx, -hy, -hz, -hx, hy, -hz, hx, hy, -hz,
    hx, -hy, hz, hx, -hy, -hz, hx, hy, -hz, hx, hy, hz,
    -hx, -hy, -hz, -hx, -hy, hz, -hx, hy, hz, -hx, hy, -hz,
    -hx, hy, hz, hx, hy, hz, hx, hy, -hz, -hx, hy, -hz,
    -hx, -hy, -hz, hx, -hy, -hz, hx, -hy, hz, -hx, -hy, hz,
  ];
  const n = [
    0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
    0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
    1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0,
    -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0,
    0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0,
    0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0,
  ];
  const uv = [
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ];
  const idx: number[] = [];
  for (let f = 0; f < 6; f += 1) {
    const o = f * 4;
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  return buildMesh(new Float32Array(p), new Float32Array(n), new Float32Array(uv), new Uint32Array(idx));
}

export function createCylinder(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  radialSegments = 32,
  bevel = 0,
  openEnded = false,
): MeshGeometry {
  const segs = Math.max(6, Math.round(radialSegments));
  const hh = height * 0.5;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const profile: [number, number][] = [];
  const b = Math.max(0, Math.min(bevel, height * 0.25, Math.min(radiusTop || radiusBottom, radiusBottom || radiusTop) * 0.3));
  if (b > 1e-5 && !openEnded) {
    profile.push([Math.max(0, radiusBottom - b), -hh]);
    profile.push([radiusBottom, -hh + b]);
    profile.push([radiusTop, hh - b]);
    profile.push([Math.max(0, radiusTop - b), hh]);
  } else {
    profile.push([radiusBottom, -hh]);
    profile.push([radiusTop, hh]);
  }

  for (let rIdx = 0; rIdx < profile.length - 1; rIdx += 1) {
    const [r0, y0] = profile[rIdx]!;
    const [r1, y1] = profile[rIdx + 1]!;
    const dr = r1 - r0;
    const dy = y1 - y0;
    const nLen = Math.hypot(dy, dr) || 1;
    const nr = dy / nLen;
    const ny = -dr / nLen;

    const base = positions.length / 3;
    for (let s = 0; s <= segs; s += 1) {
      const u = s / segs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      positions.push(ca * r0, y0, sa * r0);
      normals.push(ca * nr, ny, sa * nr);
      uvs.push(u, 0);

      positions.push(ca * r1, y1, sa * r1);
      normals.push(ca * nr, ny, sa * nr);
      uvs.push(u, 1);
    }
    for (let s = 0; s < segs; s += 1) {
      const i0 = base + s * 2;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const i3 = i0 + 3;
      indices.push(i0, i1, i3, i0, i3, i2);
    }
  }

  if (!openEnded) {
    const topR = b > 1e-5 ? Math.max(0, radiusTop - b) : radiusTop;
    if (topR > 1e-6) {
      const centerTop = positions.length / 3;
      positions.push(0, hh, 0);
      normals.push(0, 1, 0);
      uvs.push(0.5, 0.5);
      for (let s = 0; s <= segs; s += 1) {
        const a = (s / segs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        positions.push(ca * topR, hh, sa * topR);
        normals.push(0, 1, 0);
        uvs.push(0.5 + ca * 0.5, 0.5 + sa * 0.5);
      }
      for (let s = 0; s < segs; s += 1) {
        indices.push(centerTop, centerTop + 1 + s + 1, centerTop + 1 + s);
      }
    }

    const botR = b > 1e-5 ? Math.max(0, radiusBottom - b) : radiusBottom;
    if (botR > 1e-6) {
      const centerBot = positions.length / 3;
      positions.push(0, -hh, 0);
      normals.push(0, -1, 0);
      uvs.push(0.5, 0.5);
      for (let s = 0; s <= segs; s += 1) {
        const a = (s / segs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        positions.push(ca * botR, -hh, sa * botR);
        normals.push(0, -1, 0);
        uvs.push(0.5 + ca * 0.5, 0.5 + sa * 0.5);
      }
      for (let s = 0; s < segs; s += 1) {
        indices.push(centerBot, centerBot + 1 + s, centerBot + 1 + s + 1);
      }
    }
  }

  return buildMesh(
    new Float32Array(positions),
    new Float32Array(normals),
    new Float32Array(uvs),
    new Uint32Array(indices),
  );
}

export function createHollowRing(
  innerRadius: number,
  outerRadius: number,
  height: number,
  radialSegments = 48,
): MeshGeometry {
  const segs = Math.max(8, radialSegments);
  const hh = height * 0.5;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const addSide = (r: number, sign: 1 | -1) => {
    const base = positions.length / 3;
    for (let s = 0; s <= segs; s += 1) {
      const u = s / segs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      positions.push(ca * r, -hh, sa * r);
      normals.push(ca * sign, 0, sa * sign);
      uvs.push(u, 0);
      positions.push(ca * r, hh, sa * r);
      normals.push(ca * sign, 0, sa * sign);
      uvs.push(u, 1);
    }
    for (let s = 0; s < segs; s += 1) {
      const i0 = base + s * 2;
      if (sign > 0) {
        indices.push(i0, i0 + 1, i0 + 3, i0, i0 + 3, i0 + 2);
      } else {
        indices.push(i0, i0 + 3, i0 + 1, i0, i0 + 2, i0 + 3);
      }
    }
  };

  addSide(outerRadius, 1);
  addSide(innerRadius, -1);

  const addCap = (y: number, ny: 1 | -1) => {
    const base = positions.length / 3;
    for (let s = 0; s <= segs; s += 1) {
      const u = s / segs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      positions.push(ca * innerRadius, y, sa * innerRadius);
      normals.push(0, ny, 0);
      uvs.push(u, 0);
      positions.push(ca * outerRadius, y, sa * outerRadius);
      normals.push(0, ny, 0);
      uvs.push(u, 1);
    }
    for (let s = 0; s < segs; s += 1) {
      const i0 = base + s * 2;
      if (ny > 0) {
        indices.push(i0, i0 + 3, i0 + 1, i0, i0 + 2, i0 + 3);
      } else {
        indices.push(i0, i0 + 1, i0 + 3, i0, i0 + 3, i0 + 2);
      }
    }
  };

  addCap(hh, 1);
  addCap(-hh, -1);

  return buildMesh(
    new Float32Array(positions),
    new Float32Array(normals),
    new Float32Array(uvs),
    new Uint32Array(indices),
  );
}

export function createLathe(profile: readonly Vec2[], radialSegments = 36): MeshGeometry {
  const segs = Math.max(8, radialSegments);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const profileNormals: Vec2[] = [];
  for (let i = 0; i < profile.length; i += 1) {
    const prev = profile[Math.max(0, i - 1)]!;
    const next = profile[Math.min(profile.length - 1, i + 1)]!;
    const dr = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const len = Math.hypot(dr, dy) || 1;
    profileNormals.push([dy / len, -dr / len]);
  }

  for (let i = 0; i < profile.length; i += 1) {
    const [r, y] = profile[i]!;
    const [nr, ny] = profileNormals[i]!;
    const v = i / Math.max(1, profile.length - 1);
    for (let s = 0; s <= segs; s += 1) {
      const u = s / segs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      positions.push(ca * r, y, sa * r);
      normals.push(ca * nr, ny, sa * nr);
      uvs.push(u, v);
    }
  }

  const rowStride = segs + 1;
  for (let i = 0; i < profile.length - 1; i += 1) {
    for (let s = 0; s < segs; s += 1) {
      const a = i * rowStride + s;
      const b = a + 1;
      const c = (i + 1) * rowStride + s;
      const d = c + 1;
      indices.push(a, c, d, a, d, b);
    }
  }

  return buildMesh(
    new Float32Array(positions),
    new Float32Array(normals),
    new Float32Array(uvs),
    new Uint32Array(indices),
  );
}

export function createCurvedPanel(
  width: number,
  height: number,
  thickness: number,
  curveRadius: number,
  segsX = 32,
  segsY = 12,
): MeshGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const totalAngle = width / curveRadius;
  const hh = height * 0.5;
  const ht = thickness * 0.5;

  const evalSurface = (u: number, v: number, offsetZ: number): { pos: Vec3; norm: Vec3 } => {
    const a = (u - 0.5) * totalAngle;
    const r = curveRadius - offsetZ;
    const x = Math.sin(a) * r;
    const y = (v - 0.5) * height;
    const z = curveRadius - Math.cos(a) * r;
    const nx = -Math.sin(a);
    const nz = Math.cos(a);
    return { pos: [x, y, z], norm: [nx, 0, nz] };
  };

  const addFace = (offsetZ: number, flip: boolean) => {
    const base = positions.length / 3;
    for (let iy = 0; iy <= segsY; iy += 1) {
      const v = iy / segsY;
      for (let ix = 0; ix <= segsX; ix += 1) {
        const u = ix / segsX;
        const { pos, norm } = evalSurface(u, v, offsetZ);
        positions.push(pos[0], pos[1], pos[2]);
        normals.push(flip ? -norm[0] : norm[0], 0, flip ? -norm[2] : norm[2]);
        uvs.push(u, 1 - v);
      }
    }
    const stride = segsX + 1;
    for (let iy = 0; iy < segsY; iy += 1) {
      for (let ix = 0; ix < segsX; ix += 1) {
        const a = base + iy * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        if (!flip) {
          indices.push(a, b, d, a, d, c);
        } else {
          indices.push(a, d, b, a, c, d);
        }
      }
    }
  };

  addFace(ht, false);
  addFace(-ht, true);

  const addRimStrip = (pts: readonly { u: number; v: number }[], normY: number, isVertical: boolean, signX: number) => {
    const base = positions.length / 3;
    for (let i = 0; i < pts.length; i += 1) {
      const { u, v } = pts[i]!;
      const pFront = evalSurface(u, v, ht);
      const pBack = evalSurface(u, v, -ht);
      const a = (u - 0.5) * totalAngle;
      const nx = isVertical ? Math.cos(a) * signX : 0;
      const nz = isVertical ? Math.sin(a) * signX : 0;
      const t = i / Math.max(1, pts.length - 1);
      positions.push(pFront.pos[0], pFront.pos[1], pFront.pos[2]);
      normals.push(nx, normY, nz);
      uvs.push(t, 1);
      positions.push(pBack.pos[0], pBack.pos[1], pBack.pos[2]);
      normals.push(nx, normY, nz);
      uvs.push(t, 0);
    }
    for (let i = 0; i < pts.length - 1; i += 1) {
      const i0 = base + i * 2;
      indices.push(i0, i0 + 1, i0 + 3, i0, i0 + 3, i0 + 2);
    }
  };

  const topPts = Array.from({ length: segsX + 1 }, (_, i) => ({ u: i / segsX, v: 1 }));
  const botPts = Array.from({ length: segsX + 1 }, (_, i) => ({ u: 1 - i / segsX, v: 0 }));
  const rightPts = Array.from({ length: segsY + 1 }, (_, i) => ({ u: 1, v: 1 - i / segsY }));
  const leftPts = Array.from({ length: segsY + 1 }, (_, i) => ({ u: 0, v: i / segsY }));

  addRimStrip(topPts, 1, false, 0);
  addRimStrip(botPts, -1, false, 0);
  addRimStrip(rightPts, 0, true, 1);
  addRimStrip(leftPts, 0, true, -1);

  void hh;

  return buildMesh(
    new Float32Array(positions),
    new Float32Array(normals),
    new Float32Array(uvs),
    new Uint32Array(indices),
  );
}

export function createTube(
  points: readonly Vec3[],
  radius: number | readonly number[],
  radialSegments = 14,
): MeshGeometry {
  const nPts = points.length;
  const segs = Math.max(6, radialSegments);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const tangents: Vec3[] = [];
  for (let i = 0; i < nPts; i += 1) {
    const prev = points[Math.max(0, i - 1)]!;
    const next = points[Math.min(nPts - 1, i + 1)]!;
    const dx = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const dz = next[2] - prev[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    tangents.push([dx / len, dy / len, dz / len]);
  }

  let normalVec: Vec3 = [0, 1, 0];
  const t0 = tangents[0]!;
  if (Math.abs(t0[0] * normalVec[0] + t0[1] * normalVec[1] + t0[2] * normalVec[2]) > 0.9) {
    normalVec = [1, 0, 0];
  }
  const dot0 = normalVec[0] * t0[0] + normalVec[1] * t0[1] + normalVec[2] * t0[2];
  let nx = normalVec[0] - t0[0] * dot0;
  let ny = normalVec[1] - t0[1] * dot0;
  let nz = normalVec[2] - t0[2] * dot0;
  const n0Len = Math.hypot(nx, ny, nz) || 1;
  normalVec = [nx / n0Len, ny / n0Len, nz / n0Len];

  for (let i = 0; i < nPts; i += 1) {
    const t = tangents[i]!;
    if (i > 0) {
      const dot = normalVec[0] * t[0] + normalVec[1] * t[1] + normalVec[2] * t[2];
      let px = normalVec[0] - t[0] * dot;
      let py = normalVec[1] - t[1] * dot;
      let pz = normalVec[2] - t[2] * dot;
      const pLen = Math.hypot(px, py, pz) || 1;
      normalVec = [px / pLen, py / pLen, pz / pLen];
    }
    const binormal: Vec3 = [
      t[1] * normalVec[2] - t[2] * normalVec[1],
      t[2] * normalVec[0] - t[0] * normalVec[2],
      t[0] * normalVec[1] - t[1] * normalVec[0],
    ];
    const p = points[i]!;
    const r = typeof radius === "number" ? radius : (radius[i] ?? radius[0] ?? 0.01);
    const vCoord = i / Math.max(1, nPts - 1);

    for (let s = 0; s <= segs; s += 1) {
      const u = s / segs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const rx = normalVec[0] * ca + binormal[0] * sa;
      const ry = normalVec[1] * ca + binormal[1] * sa;
      const rz = normalVec[2] * ca + binormal[2] * sa;
      positions.push(p[0] + rx * r, p[1] + ry * r, p[2] + rz * r);
      normals.push(rx, ry, rz);
      uvs.push(u, vCoord);
    }
  }

  const stride = segs + 1;
  for (let i = 0; i < nPts - 1; i += 1) {
    for (let s = 0; s < segs; s += 1) {
      const a = i * stride + s;
      const b = a + 1;
      const c = (i + 1) * stride + s;
      const d = c + 1;
      indices.push(a, d, c, a, b, d);
    }
  }

  const addCap = (ptIdx: number, dirSign: -1 | 1) => {
    const p = points[ptIdx]!;
    const t = tangents[ptIdx]!;
    const cNorm: Vec3 = [t[0] * dirSign, t[1] * dirSign, t[2] * dirSign];
    const centerIdx = positions.length / 3;
    positions.push(p[0], p[1], p[2]);
    normals.push(cNorm[0], cNorm[1], cNorm[2]);
    uvs.push(0.5, 0.5);
    const ringBase = ptIdx * stride;
    for (let s = 0; s <= segs; s += 1) {
      const src = ringBase + s;
      positions.push(positions[src * 3]!, positions[src * 3 + 1]!, positions[src * 3 + 2]!);
      normals.push(cNorm[0], cNorm[1], cNorm[2]);
      uvs.push(0.5, 0.5);
    }
    for (let s = 0; s < segs; s += 1) {
      if (dirSign > 0) {
        indices.push(centerIdx, centerIdx + 1 + s, centerIdx + 1 + s + 1);
      } else {
        indices.push(centerIdx, centerIdx + 1 + s + 1, centerIdx + 1 + s);
      }
    }
  };

  addCap(0, -1);
  addCap(nPts - 1, 1);

  return buildMesh(
    new Float32Array(positions),
    new Float32Array(normals),
    new Float32Array(uvs),
    new Uint32Array(indices),
  );
}

export function sampleCatmullRom(controlPoints: readonly Vec3[], samplesPerSegment = 10): Vec3[] {
  if (controlPoints.length < 2) return [...controlPoints];
  const result: Vec3[] = [];
  for (let i = 0; i < controlPoints.length - 1; i += 1) {
    const p0 = controlPoints[Math.max(0, i - 1)]!;
    const p1 = controlPoints[i]!;
    const p2 = controlPoints[i + 1]!;
    const p3 = controlPoints[Math.min(controlPoints.length - 1, i + 2)]!;
    const steps = i === controlPoints.length - 2 ? samplesPerSegment + 1 : samplesPerSegment;
    for (let s = 0; s < steps; s += 1) {
      const t = s / samplesPerSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      const interp = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      result.push([interp(p0[0], p1[0], p2[0], p3[0]), interp(p0[1], p1[1], p2[1], p3[1]), interp(p0[2], p1[2], p2[2], p3[2])]);
    }
  }
  return result;
}

export function createSculptedLoft(rings: readonly (readonly Vec3[])[], capEnds = true): MeshGeometry {
  const numRings = rings.length;
  const ringSegs = rings[0]!.length - 1;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < numRings; r += 1) {
    const ring = rings[r]!;
    const v = r / Math.max(1, numRings - 1);
    for (let s = 0; s <= ringSegs; s += 1) {
      const p = ring[s]!;
      positions.push(p[0], p[1], p[2]);
      normals.push(0, 1, 0);
      uvs.push(s / ringSegs, v);
    }
  }

  const stride = ringSegs + 1;
  for (let r = 0; r < numRings - 1; r += 1) {
    for (let s = 0; s < ringSegs; s += 1) {
      const a = r * stride + s;
      const b = a + 1;
      const c = (r + 1) * stride + s;
      const d = c + 1;
      indices.push(a, c, d, a, d, b);
    }
  }

  const posArr = new Float32Array(positions);
  const normArr = new Float32Array(posArr.length);
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i]!, i1 = indices[i + 1]!, i2 = indices[i + 2]!;
    const ax = posArr[i0 * 3]!, ay = posArr[i0 * 3 + 1]!, az = posArr[i0 * 3 + 2]!;
    const bx = posArr[i1 * 3]!, by = posArr[i1 * 3 + 1]!, bz = posArr[i1 * 3 + 2]!;
    const cx = posArr[i2 * 3]!, cy = posArr[i2 * 3 + 1]!, cz = posArr[i2 * 3 + 2]!;
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    const fnx = e1y * e2z - e1z * e2y;
    const fny = e1z * e2x - e1x * e2z;
    const fnz = e1x * e2y - e1y * e2x;
    for (const idx of [i0, i1, i2]) {
      normArr[idx * 3] = normArr[idx * 3]! + fnx;
      normArr[idx * 3 + 1] = normArr[idx * 3 + 1]! + fny;
      normArr[idx * 3 + 2] = normArr[idx * 3 + 2]! + fnz;
    }
  }

  for (let r = 0; r < numRings; r += 1) {
    const first = r * stride;
    const last = r * stride + ringSegs;
    const nx = normArr[first * 3]! + normArr[last * 3]!;
    const ny = normArr[first * 3 + 1]! + normArr[last * 3 + 1]!;
    const nz = normArr[first * 3 + 2]! + normArr[last * 3 + 2]!;
    normArr[first * 3] = nx;
    normArr[first * 3 + 1] = ny;
    normArr[first * 3 + 2] = nz;
    normArr[last * 3] = nx;
    normArr[last * 3 + 1] = ny;
    normArr[last * 3 + 2] = nz;
  }

  for (let i = 0; i < posArr.length / 3; i += 1) {
    const len = Math.hypot(normArr[i * 3]!, normArr[i * 3 + 1]!, normArr[i * 3 + 2]!) || 1;
    normArr[i * 3] = normArr[i * 3]! / len;
    normArr[i * 3 + 1] = normArr[i * 3 + 1]! / len;
    normArr[i * 3 + 2] = normArr[i * 3 + 2]! / len;
  }

  const finalPositions = [...posArr];
  const finalNormals = [...normArr];
  const finalUvs = [...uvs];
  const finalIndices = [...indices];

  if (capEnds) {
    const addRingCap = (ringIdx: number, reverse: boolean) => {
      const ring = rings[ringIdx]!;
      let cx = 0, cy = 0, cz = 0;
      for (let s = 0; s < ringSegs; s += 1) {
        cx += ring[s]![0];
        cy += ring[s]![1];
        cz += ring[s]![2];
      }
      cx /= ringSegs;
      cy /= ringSegs;
      cz /= ringSegs;
      const p0 = ring[0]!;
      const p1 = ring[Math.floor(ringSegs * 0.25)]!;
      const v1: Vec3 = [p0[0] - cx, p0[1] - cy, p0[2] - cz];
      const v2: Vec3 = [p1[0] - cx, p1[1] - cy, p1[2] - cz];
      let nx = v1[1] * v2[2] - v1[2] * v2[1];
      let ny = v1[2] * v2[0] - v1[0] * v2[2];
      let nz = v1[0] * v2[1] - v1[1] * v2[0];
      if (reverse) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      const centerVert = finalPositions.length / 3;
      finalPositions.push(cx, cy, cz);
      finalNormals.push(nx, ny, nz);
      finalUvs.push(0.5, 0.5);
      for (let s = 0; s <= ringSegs; s += 1) {
        const p = ring[s]!;
        finalPositions.push(p[0], p[1], p[2]);
        finalNormals.push(nx, ny, nz);
        finalUvs.push(s / ringSegs, 0.5);
      }
      for (let s = 0; s < ringSegs; s += 1) {
        if (reverse) {
          finalIndices.push(centerVert, centerVert + 1 + s, centerVert + 1 + s + 1);
        } else {
          finalIndices.push(centerVert, centerVert + 1 + s + 1, centerVert + 1 + s);
        }
      }
    };
    addRingCap(0, true);
    addRingCap(numRings - 1, false);
  }

  return buildMesh(
    new Float32Array(finalPositions),
    new Float32Array(finalNormals),
    new Float32Array(finalUvs),
    new Uint32Array(finalIndices),
  );
}

export function createBeveledLSlab(
  ptsOuter: readonly Vec2[],
  innerCornerIndex: number,
  height: number,
  bevel = 0.004,
): MeshGeometry {
  const n = ptsOuter.length;
  const hh = height * 0.5;
  const b = Math.max(0.0005, Math.min(bevel, height * 0.35));

  const offsetPts = (inset: number): Vec2[] => {
    const out: Vec2[] = [];
    for (let i = 0; i < n; i += 1) {
      const prev = ptsOuter[(i - 1 + n) % n]!;
      const curr = ptsOuter[i]!;
      const next = ptsOuter[(i + 1) % n]!;
      const e1x = curr[0] - prev[0], e1z = curr[1] - prev[1];
      const e2x = next[0] - curr[0], e2z = next[1] - curr[1];
      const l1 = Math.hypot(e1x, e1z) || 1;
      const l2 = Math.hypot(e2x, e2z) || 1;
      const n1x = e1z / l1, n1z = -e1x / l1;
      const n2x = e2z / l2, n2z = -e2x / l2;
      const mx = n1x + n2x;
      const mz = n1z + n2z;
      const mLen = Math.hypot(mx, mz) || 1;
      const ux = mx / mLen, uz = mz / mLen;
      const mDot = Math.max(0.5, n1x * ux + n1z * uz);
      const step = inset / mDot;
      out.push([curr[0] + ux * step, curr[1] + uz * step]);
    }
    return out;
  };

  const innerPts = offsetPts(b);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const fanCap = (ring: readonly Vec2[], y: number, ny: 1 | -1) => {
    const base = positions.length / 3;
    for (let i = 0; i < n; i += 1) {
      const [px, pz] = ring[i]!;
      positions.push(px, y, pz);
      normals.push(0, ny, 0);
      uvs.push(px * 0.5 + 0.5, pz * 0.5 + 0.5);
    }
    for (let offset = 1; offset < n - 1; offset += 1) {
      const i1 = (innerCornerIndex + offset) % n;
      const i2 = (innerCornerIndex + offset + 1) % n;
      if (ny > 0) {
        indices.push(base + innerCornerIndex, base + i1, base + i2);
      } else {
        indices.push(base + innerCornerIndex, base + i2, base + i1);
      }
    }
  };

  fanCap(innerPts, hh, 1);
  fanCap(innerPts, -hh, -1);

  const rings: { pts: readonly Vec2[]; y: number }[] = [
    { pts: innerPts, y: hh },
    { pts: ptsOuter, y: hh - b },
    { pts: ptsOuter, y: -hh + b },
    { pts: innerPts, y: -hh },
  ];

  for (let r = 0; r < rings.length - 1; r += 1) {
    const topRing = rings[r]!;
    const botRing = rings[r + 1]!;
    for (let i = 0; i < n; i += 1) {
      const next = (i + 1) % n;
      const t0 = topRing.pts[i]!;
      const t1 = topRing.pts[next]!;
      const b0 = botRing.pts[i]!;
      const b1 = botRing.pts[next]!;
      const dx = t1[0] - t0[0];
      const dz = t1[1] - t0[1];
      const len = Math.hypot(dx, dz) || 1;
      const outX = -dz / len;
      const outZ = dx / len;
      const dy = topRing.y - botRing.y;
      const radOffset = r === 0 ? b : r === 2 ? -b : 0;
      const nLen = Math.hypot(dy, radOffset) || 1;
      const sideScale = dy / nLen;
      const yComp = radOffset / nLen;
      const nx = outX * sideScale;
      const nz = outZ * sideScale;
      const base = positions.length / 3;
      positions.push(t0[0], topRing.y, t0[1], b0[0], botRing.y, b0[1], b1[0], botRing.y, b1[1], t1[0], topRing.y, t1[1]);
      for (let k = 0; k < 4; k += 1) {
        normals.push(nx, yComp, nz);
      }
      uvs.push(0, 1, 0, 0, len, 0, len, 1);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  return buildMesh(
    new Float32Array(positions),
    new Float32Array(normals),
    new Float32Array(uvs),
    new Uint32Array(indices),
  );
}

export function createFanImpeller(
  hubRadius: number,
  tipRadius: number,
  bladeCount: number,
  thickness = 0.0025,
  pitchDeg = 32,
): MeshGeometry {
  const parts: MeshGeometry[] = [];
  parts.push(createCylinder(hubRadius, hubRadius, thickness * 4.5, 24, 0.0015));

  const pitch = (pitchDeg * Math.PI) / 180;
  for (let b = 0; b < bladeCount; b += 1) {
    const baseAngle = (b / bladeCount) * Math.PI * 2;
    const rings: Vec3[][] = [];
    const spanSteps = 5;
    for (let s = 0; s <= spanSteps; s += 1) {
      const f = s / spanSteps;
      const r = hubRadius * 0.92 + (tipRadius - hubRadius * 0.92) * f;
      const sweepAngle = baseAngle + f * 0.42;
      const localPitch = pitch * (1.15 - 0.35 * f);
      const chord = (tipRadius - hubRadius) * (0.48 + 0.12 * Math.sin(f * Math.PI));
      const halfC = chord * 0.5;
      const halfT = thickness * 0.5 * (1 - 0.3 * f);

      const cx = Math.cos(sweepAngle) * r;
      const cz = Math.sin(sweepAngle) * r;
      const tx = -Math.sin(sweepAngle);
      const tz = Math.cos(sweepAngle);

      const cP = Math.cos(localPitch);
      const sP = Math.sin(localPitch);

      const profile: Vec2[] = [
        [-halfC, 0],
        [-halfC * 0.4, halfT],
        [halfC * 0.4, halfT * 0.85],
        [halfC, 0],
        [halfC * 0.4, -halfT * 0.65],
        [-halfC * 0.4, -halfT * 0.75],
        [-halfC, 0],
      ];

      const ring: Vec3[] = profile.map(([lx, ly]) => {
        const rotT = lx * cP - ly * sP;
        const rotY = lx * sP + ly * cP;
        return [cx + tx * rotT, rotY, cz + tz * rotT];
      });
      rings.push(ring);
    }
    parts.push(createSculptedLoft(rings, true));
  }

  return mergeMeshGeometries(parts);
}
