export interface MeshGeometry {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  readonly tangents: Float32Array;
}

export function fillQuadGrid(indices: Uint32Array, cols: number, rows: number): void {
  const stride = cols + 1;
  let offset = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const a = stride * row + col;
      const b = stride * (row + 1) + col;
      const c = b + 1;
      const d = a + 1;
      indices[offset] = a;
      indices[offset + 1] = b;
      indices[offset + 2] = d;
      indices[offset + 3] = b;
      indices[offset + 4] = c;
      indices[offset + 5] = d;
      offset += 6;
    }
  }
}

export function computeTangents(
  positions: Float32Array,
  normals: Float32Array,
  uvs: Float32Array,
  indices: Uint32Array,
): Float32Array {
  const vertexCount = positions.length / 3;
  const tan1 = new Float32Array(vertexCount * 3);
  const tan2 = new Float32Array(vertexCount * 3);
  const tangents = new Float32Array(vertexCount * 4);

  for (let i = 0; i < indices.length; i += 3) {
    const i1 = indices[i]!;
    const i2 = indices[i + 1]!;
    const i3 = indices[i + 2]!;
    const x1 = positions[i2 * 3]! - positions[i1 * 3]!;
    const y1 = positions[i2 * 3 + 1]! - positions[i1 * 3 + 1]!;
    const z1 = positions[i2 * 3 + 2]! - positions[i1 * 3 + 2]!;
    const x2 = positions[i3 * 3]! - positions[i1 * 3]!;
    const y2 = positions[i3 * 3 + 1]! - positions[i1 * 3 + 1]!;
    const z2 = positions[i3 * 3 + 2]! - positions[i1 * 3 + 2]!;
    const s1 = uvs[i2 * 2]! - uvs[i1 * 2]!;
    const t1 = uvs[i2 * 2 + 1]! - uvs[i1 * 2 + 1]!;
    const s2 = uvs[i3 * 2]! - uvs[i1 * 2]!;
    const t2 = uvs[i3 * 2 + 1]! - uvs[i1 * 2 + 1]!;
    const r = 1.0 / (s1 * t2 - s2 * t1 || 1e-6);
    const sx = (t2 * x1 - t1 * x2) * r;
    const sy = (t2 * y1 - t1 * y2) * r;
    const sz = (t2 * z1 - t1 * z2) * r;
    const tx = (s1 * x2 - s2 * x1) * r;
    const ty = (s1 * y2 - s2 * y1) * r;
    const tz = (s1 * z2 - s2 * z1) * r;
    for (const idx of [i1, i2, i3]) {
      tan1[idx * 3]! += sx;
      tan1[idx * 3 + 1]! += sy;
      tan1[idx * 3 + 2]! += sz;
      tan2[idx * 3]! += tx;
      tan2[idx * 3 + 1]! += ty;
      tan2[idx * 3 + 2]! += tz;
    }
  }

  for (let a = 0; a < vertexCount; a += 1) {
    const nx = normals[a * 3]!, ny = normals[a * 3 + 1]!, nz = normals[a * 3 + 2]!;
    const tx = tan1[a * 3]!, ty = tan1[a * 3 + 1]!, tz = tan1[a * 3 + 2]!;
    const dotNT = nx * tx + ny * ty + nz * tz;
    let ox = tx - nx * dotNT, oy = ty - ny * dotNT, oz = tz - nz * dotNT;
    const len = Math.hypot(ox, oy, oz) || 1;
    ox /= len; oy /= len; oz /= len;
    const cx = ny * tz - nz * ty, cy = nz * tx - nx * tz, cz = nx * ty - ny * tx;
    tangents[a * 4] = ox;
    tangents[a * 4 + 1] = oy;
    tangents[a * 4 + 2] = oz;
    tangents[a * 4 + 3] = cx * tan2[a * 3]! + cy * tan2[a * 3 + 1]! + cz * tan2[a * 3 + 2]! < 0 ? -1.0 : 1.0;
  }
  return tangents;
}

export function buildMesh(positions: Float32Array, normals: Float32Array, uvs: Float32Array, indices: Uint32Array): MeshGeometry {
  return { positions, normals, uvs, indices, tangents: computeTangents(positions, normals, uvs, indices) };
}
