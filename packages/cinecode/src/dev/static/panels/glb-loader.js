// Binary glTF 2.0 (.glb) parser with proxy mesh fallback for metadata-only scenes

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

const COMP_SIZES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function identityMat4() {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

function mulMat4(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function nodeLocalMat4(node) {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) return new Float32Array(node.matrix);
  const t = node.translation || [0, 0, 0];
  const r = node.rotation || [0, 0, 0, 1];
  const s = node.scale || [1, 1, 1];
  const [x, y, z, w] = r;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return new Float32Array([
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ]);
}

function readAccessor(gltf, binView, accessorIdx) {
  const acc = gltf.accessors?.[accessorIdx];
  if (!acc || !binView) return null;
  const bv = gltf.bufferViews?.[acc.bufferView];
  if (!bv) return null;
  const comps = TYPE_COUNTS[acc.type] || 1;
  const compSize = COMP_SIZES[acc.componentType] || 4;
  const stride = bv.byteStride || comps * compSize;
  const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const out = acc.componentType === 5126 ? new Float32Array(acc.count * comps) : new Uint32Array(acc.count * comps);
  for (let i = 0; i < acc.count; i += 1) {
    const off = base + i * stride;
    for (let k = 0; k < comps; k += 1) {
      const p = off + k * compSize;
      if (acc.componentType === 5126) out[i * comps + k] = binView.getFloat32(p, true);
      else if (acc.componentType === 5123) out[i * comps + k] = binView.getUint16(p, true);
      else if (acc.componentType === 5125) out[i * comps + k] = binView.getUint32(p, true);
      else if (acc.componentType === 5121) out[i * comps + k] = binView.getUint8(p);
      else if (acc.componentType === 5122) out[i * comps + k] = binView.getInt16(p, true);
      else out[i * comps + k] = binView.getInt8(p);
    }
  }
  return out;
}

function createBoxGeometry(cx, cy, cz, half) {
  const p = [
    [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
    [-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1],
  ].flatMap(([x, y, z]) => [cx + x * half, cy + y * half, cz + z * half]);
  const indices = new Uint32Array([
    0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7,
    3, 2, 6, 3, 6, 5, 0, 4, 7, 0, 7, 1,
    1, 7, 6, 1, 6, 2, 4, 0, 3, 4, 3, 5,
  ]);
  const pos = new Float32Array(indices.length * 3);
  const norm = new Float32Array(indices.length * 3);
  const flatIdx = new Uint32Array(indices.length);
  for (let t = 0; t < indices.length; t += 3) {
    const ia = indices[t] * 3, ib = indices[t + 1] * 3, ic = indices[t + 2] * 3;
    const ax = p[ia], ay = p[ia + 1], az = p[ia + 2];
    const ux = p[ib] - ax, uy = p[ib + 1] - ay, uz = p[ib + 2] - az;
    const vx = p[ic] - ax, vy = p[ic + 1] - ay, vz = p[ic + 2] - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const base = t * 3;
    pos.set([ax, ay, az, p[ib], p[ib + 1], p[ib + 2], p[ic], p[ic + 1], p[ic + 2]], base);
    norm.set([nx, ny, nz, nx, ny, nz, nx, ny, nz], base);
    flatIdx[t] = t; flatIdx[t + 1] = t + 1; flatIdx[t + 2] = t + 2;
  }
  return { positions: pos, normals: norm, indices: flatIdx };
}

function computeAabb(positions, matrix) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    const wx = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
    const wy = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
    const wz = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
    if (wx < min[0]) min[0] = wx;
    if (wy < min[1]) min[1] = wy;
    if (wz < min[2]) min[2] = wz;
    if (wx > max[0]) max[0] = wx;
    if (wy > max[1]) max[1] = wy;
    if (wz > max[2]) max[2] = wz;
  }
  return { min, max };
}

export function parseGlbBuffer(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 20 || view.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error("Invalid binary GLB header");
  }
  let offset = 12;
  let gltf = null;
  let binView = null;
  while (offset + 8 <= view.byteLength) {
    const len = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    offset += 8;
    if (type === JSON_CHUNK) {
      gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, offset, len)));
    } else if (type === BIN_CHUNK) {
      binView = new DataView(buffer, offset, len);
    }
    offset += len;
  }
  if (!gltf) throw new Error("Missing GLB JSON chunk");

  const items = [];
  const traverse = (nodeIdx, parentMat) => {
    const node = gltf.nodes?.[nodeIdx];
    if (!node) return;
    const world = mulMat4(parentMat, nodeLocalMat4(node));
    const mesh = node.mesh !== undefined ? gltf.meshes?.[node.mesh] : null;
    if (mesh) {
      for (const prim of mesh.primitives || []) {
        const positions = readAccessor(gltf, binView, prim.attributes?.POSITION);
        if (!positions) continue;
        const vertCount = Math.floor(positions.length / 3);
        let indices = prim.indices !== undefined ? readAccessor(gltf, binView, prim.indices) : null;
        if (!indices) {
          indices = new Uint32Array(vertCount);
          for (let i = 0; i < vertCount; i += 1) indices[i] = i;
        }
        let normals = prim.attributes?.NORMAL !== undefined ? readAccessor(gltf, binView, prim.attributes.NORMAL) : null;
        if (!normals) {
          normals = new Float32Array(positions.length);
          for (let i = 0; i < normals.length; i += 3) normals[i + 1] = 1;
        }
        const matDef = prim.material !== undefined ? gltf.materials?.[prim.material] : null;
        const pbr = matDef?.pbrMetallicRoughness || {};
        items.push({
          id: `${nodeIdx}-${items.length}`,
          name: node.name || mesh.name || `Mesh ${items.length}`,
          visible: true,
          positions,
          normals,
          indices,
          matrix: world,
          triangles: Math.floor(indices.length / 3),
          aabb: computeAabb(positions, world),
          material: {
            baseColorFactor: pbr.baseColorFactor || [0.76, 0.78, 0.82, 1],
            metallicFactor: pbr.metallicFactor ?? 0.25,
            roughnessFactor: pbr.roughnessFactor ?? 0.45,
            alphaMode: matDef?.alphaMode || "OPAQUE",
          },
        });
      }
    }
    for (const child of node.children || []) traverse(child, world);
  };

  const scene = gltf.scenes?.[gltf.scene ?? 0] || { nodes: [] };
  for (const rootIdx of scene.nodes || []) traverse(rootIdx, identityMat4());

  if (items.length === 0) {
    const fallbackNodes = gltf.nodes?.length ? gltf.nodes : [{ name: "Scene Bounds" }];
    fallbackNodes.forEach((n, idx) => {
      const shiftX = (idx - (fallbackNodes.length - 1) / 2) * 1.8;
      const box = createBoxGeometry(shiftX, 0, 0, 0.65);
      const m = identityMat4();
      items.push({
        id: `proxy-${idx}`,
        name: n.name || `Node ${idx}`,
        visible: true,
        positions: box.positions,
        normals: box.normals,
        indices: box.indices,
        matrix: m,
        triangles: Math.floor(box.indices.length / 3),
        aabb: computeAabb(box.positions, m),
        material: { baseColorFactor: [0.35, 0.68, 0.92, 1], metallicFactor: 0.3, roughnessFactor: 0.4, alphaMode: "OPAQUE" },
      });
    });
  }

  return { items, cameras: gltf.cameras || [] };
}

export function exportMeshesToObj(items) {
  const lines = ["# Exported by Cinecode Studio"];
  let vOffset = 1;
  for (const item of items) {
    lines.push(`o ${item.name.replace(/\s+/g, "_")}`);
    for (let i = 0; i < item.positions.length; i += 3) {
      lines.push(`v ${item.positions[i].toFixed(5)} ${item.positions[i + 1].toFixed(5)} ${item.positions[i + 2].toFixed(5)}`);
    }
    for (let i = 0; i < item.indices.length; i += 3) {
      lines.push(`f ${item.indices[i] + vOffset} ${item.indices[i + 1] + vOffset} ${item.indices[i + 2] + vOffset}`);
    }
    vOffset += Math.floor(item.positions.length / 3);
  }
  return lines.join("\n") + "\n";
}
