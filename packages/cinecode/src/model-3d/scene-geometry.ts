import earcut from "earcut";

export interface GeneratedGeometry {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
}

export function computeFlatNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!, b = indices[i + 1]!, c = indices[i + 2]!;
    const ax = positions[a * 3]!, ay = positions[a * 3 + 1]!, az = positions[a * 3 + 2]!;
    const bx = positions[b * 3]!, by = positions[b * 3 + 1]!, bz = positions[b * 3 + 2]!;
    const cx = positions[c * 3]!, cy = positions[c * 3 + 1]!, cz = positions[c * 3 + 2]!;
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) {
      normals[v * 3] = (normals[v * 3] ?? 0) + nx;
      normals[v * 3 + 1] = (normals[v * 3 + 1] ?? 0) + ny;
      normals[v * 3 + 2] = (normals[v * 3 + 2] ?? 0) + nz;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1;
    normals[i] = normals[i]! / len;
    normals[i + 1] = normals[i + 1]! / len;
    normals[i + 2] = normals[i + 2]! / len;
  }
  return normals;
}

export function box3d(width = 1, height = 1, depth = 1): GeneratedGeometry {
  const hx = width * 0.5, hy = height * 0.5, hz = depth * 0.5;
  const faces: Array<[readonly number[], readonly number[][]]> = [
    [[0, 0, 1], [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]],
    [[0, 0, -1], [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]]],
    [[0, 1, 0], [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]]],
    [[0, -1, 0], [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]]],
    [[1, 0, 0], [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]]],
    [[-1, 0, 0], [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]]],
  ];
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let vOff = 0;
  for (const [n, verts] of faces) {
    const faceUv = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let i = 0; i < 4; i += 1) {
      pos.push(verts[i]![0]!, verts[i]![1]!, verts[i]![2]!);
      norm.push(n[0]!, n[1]!, n[2]!);
      uv.push(faceUv[i]![0]!, faceUv[i]![1]!);
    }
    idx.push(vOff, vOff + 1, vOff + 2, vOff, vOff + 2, vOff + 3);
    vOff += 4;
  }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(norm),
    uvs: new Float32Array(uv),
    indices: new Uint32Array(idx),
  };
}

export function plane3d(width = 2, depth = 2): GeneratedGeometry {
  const hx = width * 0.5, hz = depth * 0.5;
  return {
    positions: new Float32Array([-hx, 0, hz, hx, 0, hz, hx, 0, -hz, -hx, 0, -hz]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  };
}

export function sphere3d(radius = 0.5, segments = 24, rings = 16): GeneratedGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const segs = Math.max(6, segments);
  const rgs = Math.max(4, rings);
  for (let r = 0; r <= rgs; r += 1) {
    const v = r / rgs;
    const phi = v * Math.PI;
    for (let s = 0; s <= segs; s += 1) {
      const u = s / segs;
      const theta = u * Math.PI * 2;
      const nx = Math.cos(theta) * Math.sin(phi);
      const ny = Math.cos(phi);
      const nz = Math.sin(theta) * Math.sin(phi);
      pos.push(nx * radius, ny * radius, nz * radius);
      norm.push(nx, ny, nz);
      uv.push(u, v);
    }
  }
  const stride = segs + 1;
  for (let r = 0; r < rgs; r += 1) {
    for (let s = 0; s < segs; s += 1) {
      const a = r * stride + s, b = a + stride;
      idx.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(norm),
    uvs: new Float32Array(uv),
    indices: new Uint32Array(idx),
  };
}

export function cylinder3d(radiusTop = 0.5, radiusBottom = 0.5, height = 1, segments = 24): GeneratedGeometry {
  const segs = Math.max(6, segments);
  const hy = height * 0.5;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const slope = (radiusBottom - radiusTop) / Math.max(0.001, height);
  for (let yIdx = 0; yIdx <= 1; yIdx += 1) {
    const y = yIdx === 0 ? -hy : hy;
    const rad = yIdx === 0 ? radiusBottom : radiusTop;
    for (let s = 0; s <= segs; s += 1) {
      const u = s / segs;
      const a = u * Math.PI * 2;
      const cos = Math.cos(a), sin = Math.sin(a);
      const len = Math.hypot(cos, slope, sin) || 1;
      pos.push(cos * rad, y, sin * rad);
      norm.push(cos / len, slope / len, sin / len);
      uv.push(u, yIdx);
    }
  }
  const stride = segs + 1;
  for (let s = 0; s < segs; s += 1) {
    idx.push(s, s + 1, s + stride + 1, s, s + stride + 1, s + stride);
  }
  // Caps
  for (const [isTop, r, ny] of [[false, radiusBottom, -1], [true, radiusTop, 1]] as const) {
    if (r <= 1e-6) continue;
    const y = isTop ? hy : -hy;
    const center = pos.length / 3;
    pos.push(0, y, 0); norm.push(0, ny, 0); uv.push(0.5, 0.5);
    const start = pos.length / 3;
    for (let s = 0; s <= segs; s += 1) {
      const a = (s / segs) * Math.PI * 2;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
      norm.push(0, ny, 0);
      uv.push(0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a));
    }
    for (let s = 0; s < segs; s += 1) {
      if (isTop) idx.push(center, start + s + 1, start + s);
      else idx.push(center, start + s, start + s + 1);
    }
  }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(norm),
    uvs: new Float32Array(uv),
    indices: new Uint32Array(idx),
  };
}

export function cone3d(radius = 0.5, height = 1, segments = 24): GeneratedGeometry {
  return cylinder3d(0, radius, height, segments);
}

export function torus3d(majorRadius = 0.7, minorRadius = 0.25, radialSegs = 24, tubularSegs = 14): GeneratedGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= radialSegs; j += 1) {
    const v = j / radialSegs;
    const phi = v * Math.PI * 2;
    const cp = Math.cos(phi), sp = Math.sin(phi);
    for (let i = 0; i <= tubularSegs; i += 1) {
      const u = i / tubularSegs;
      const theta = u * Math.PI * 2;
      const ct = Math.cos(theta), st = Math.sin(theta);
      const r = majorRadius + minorRadius * ct;
      pos.push(r * cp, minorRadius * st, r * sp);
      norm.push(ct * cp, st, ct * sp);
      uv.push(u, v);
    }
  }
  const stride = tubularSegs + 1;
  for (let j = 0; j < radialSegs; j += 1) {
    for (let i = 0; i < tubularSegs; i += 1) {
      const a = j * stride + i, b = a + stride;
      idx.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(norm),
    uvs: new Float32Array(uv),
    indices: new Uint32Array(idx),
  };
}

export function extrude3d(points2d: ReadonlyArray<readonly [number, number]>, depth = 0.25): GeneratedGeometry {
  if (points2d.length < 3) return box3d(0.5, 0.5, depth);
  const flat: number[] = [];
  for (const [x, y] of points2d) flat.push(x, y);
  const tris = earcut(flat);
  const hz = depth * 0.5;
  const nPts = points2d.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const z of [-hz, hz]) {
    for (const [x, y] of points2d) {
      pos.push(x, y, z);
      uv.push(x, y);
    }
  }
  for (let i = 0; i < tris.length; i += 3) {
    idx.push(tris[i]!, tris[i + 2]!, tris[i + 1]!);
    idx.push(nPts + tris[i]!, nPts + tris[i + 1]!, nPts + tris[i + 2]!);
  }
  for (let i = 0; i < nPts; i += 1) {
    const next = (i + 1) % nPts;
    const f0 = i, f1 = next, b0 = nPts + i, b1 = nPts + next;
    idx.push(f0, f1, b1, f0, b1, b0);
  }
  const positions = new Float32Array(pos);
  const indices = new Uint32Array(idx);
  return { positions, normals: computeFlatNormals(positions, indices), uvs: new Float32Array(uv), indices };
}
