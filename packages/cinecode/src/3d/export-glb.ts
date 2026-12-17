import { rgbaToPng } from "../formats/still.js";
import type { Scene3dDescriptor, Scene3dMaterial, Scene3dTexture } from "./scene-builder.js";

export interface GltfExportStats {
  readonly nodes: number;
  readonly meshes: number;
  readonly materials: number;
  readonly vertices: number;
  readonly triangles: number;
  readonly binaryBytes: number;
}

export interface GltfDocumentResult {
  readonly json: Record<string, unknown>;
  readonly binary: Buffer;
  readonly stats: GltfExportStats;
}

class BinaryChunkWriter {
  private readonly chunks: Buffer[] = [];
  private offset = 0;

  appendAligned(data: Buffer): { readonly byteOffset: number; readonly byteLength: number } {
    const pad = (4 - (this.offset % 4)) % 4;
    if (pad > 0) {
      this.chunks.push(Buffer.alloc(pad));
      this.offset += pad;
    }
    const start = this.offset;
    this.chunks.push(data);
    this.offset += data.byteLength;
    return { byteOffset: start, byteLength: data.byteLength };
  }

  finish(): Buffer {
    const pad = (4 - (this.offset % 4)) % 4;
    if (pad > 0) {
      this.chunks.push(Buffer.alloc(pad));
      this.offset += pad;
    }
    return Buffer.concat(this.chunks);
  }
}

function computeVec3MinMax(data: Float32Array): { readonly min: [number, number, number]; readonly max: [number, number, number] } {
  if (data.length < 3) return { min: [0, 0, 0], max: [0, 0, 0] };
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < data.length; i += 3) {
    const x = data[i]!, y = data[i + 1]!, z = data[i + 2]!;
    if (x < min[0]) min[0] = x;
    if (y < min[1]) min[1] = y;
    if (z < min[2]) min[2] = z;
    if (x > max[0]) max[0] = x;
    if (y > max[1]) max[1] = y;
    if (z > max[2]) max[2] = z;
  }
  return { min, max };
}

function directionToQuat(dir: readonly [number, number, number]): [number, number, number, number] {
  const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const tx = dir[0] / len, ty = dir[1] / len, tz = dir[2] / len;
  // glTF directional light shines along local -Z
  const fx = 0, fy = 0, fz = -1;
  const dot = fx * tx + fy * ty + fz * tz;
  if (dot > 0.9999) return [0, 0, 0, 1];
  if (dot < -0.9999) return [0, 1, 0, 0];
  const cx = fy * tz - fz * ty;
  const cy = fz * tx - fx * tz;
  const cz = fx * ty - fy * tx;
  const s = Math.sqrt((1 + dot) * 2);
  return [cx / s, cy / s, cz / s, s * 0.5];
}

export function buildGltf(scene: Scene3dDescriptor): GltfDocumentResult {
  const writer = new BinaryChunkWriter();
  const bufferViews: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  const images: Record<string, unknown>[] = [];
  const textures: Record<string, unknown>[] = [];
  const extensionsUsed = new Set<string>();

  const pushView = (data: Buffer, target?: number): number => {
    const slice = writer.appendAligned(data);
    bufferViews.push({ buffer: 0, byteOffset: slice.byteOffset, byteLength: slice.byteLength, ...(target ? { target } : {}) });
    return bufferViews.length - 1;
  };

  const pushPngTexture = (tex: Scene3dTexture | undefined, name: string): number | undefined => {
    if (!tex) return undefined;
    const png = rgbaToPng(tex.data, tex.width, tex.height);
    const bv = pushView(png);
    images.push({ name, bufferView: bv, mimeType: "image/png" });
    textures.push({ source: images.length - 1 });
    return textures.length - 1;
  };

  let totalVertices = 0;
  let totalTriangles = 0;

  const gltfMeshes = scene.meshes.map((mesh) => {
    const vertCount = Math.floor(mesh.positions.length / 3);
    totalVertices += vertCount;
    totalTriangles += Math.floor(mesh.indices.length / 3);

    const posBuf = Buffer.from(mesh.positions.buffer, mesh.positions.byteOffset, mesh.positions.byteLength);
    const posBv = pushView(posBuf, 34962);
    const bounds = computeVec3MinMax(mesh.positions);
    const posAcc = accessors.push({ bufferView: posBv, byteOffset: 0, componentType: 5126, count: vertCount, type: "VEC3", min: bounds.min, max: bounds.max }) - 1;

    const attributes: Record<string, number> = { POSITION: posAcc };
    if (mesh.normals.length === mesh.positions.length) {
      const nBv = pushView(Buffer.from(mesh.normals.buffer, mesh.normals.byteOffset, mesh.normals.byteLength), 34962);
      attributes.NORMAL = accessors.push({ bufferView: nBv, byteOffset: 0, componentType: 5126, count: vertCount, type: "VEC3" }) - 1;
    }
    if (mesh.uvs.length === vertCount * 2) {
      const uvBv = pushView(Buffer.from(mesh.uvs.buffer, mesh.uvs.byteOffset, mesh.uvs.byteLength), 34962);
      attributes.TEXCOORD_0 = accessors.push({ bufferView: uvBv, byteOffset: 0, componentType: 5126, count: vertCount, type: "VEC2" }) - 1;
    }

    const useUint16 = vertCount < 65536;
    const idxTyped = useUint16 ? Uint16Array.from(mesh.indices) : mesh.indices;
    const idxBv = pushView(Buffer.from(idxTyped.buffer, idxTyped.byteOffset, idxTyped.byteLength), 34963);
    const idxAcc = accessors.push({ bufferView: idxBv, byteOffset: 0, componentType: useUint16 ? 5123 : 5125, count: mesh.indices.length, type: "SCALAR" }) - 1;

    return {
      name: mesh.name,
      primitives: [{ attributes, indices: idxAcc, ...(mesh.materialIndex !== undefined ? { material: mesh.materialIndex } : {}) }],
    };
  });

  const gltfMaterials = scene.materials.map((mat: Scene3dMaterial, idx) => {
    const baseTex = pushPngTexture(mat.baseColorTexture, `${mat.name}-base-${idx}`);
    const mrTex = pushPngTexture(mat.metallicRoughnessTexture, `${mat.name}-mr-${idx}`);
    const normTex = pushPngTexture(mat.normalTexture, `${mat.name}-norm-${idx}`);
    const pbr: Record<string, unknown> = {
      baseColorFactor: [...mat.baseColor],
      metallicFactor: mat.metallic,
      roughnessFactor: mat.roughness,
      ...(baseTex !== undefined ? { baseColorTexture: { index: baseTex } } : {}),
      ...(mrTex !== undefined ? { metallicRoughnessTexture: { index: mrTex } } : {}),
    };
    const matExt: Record<string, unknown> = {};
    if (mat.transmission !== undefined && mat.transmission > 0) {
      extensionsUsed.add("KHR_materials_transmission");
      matExt.KHR_materials_transmission = { transmissionFactor: mat.transmission };
    }
    if (mat.ior !== undefined && Math.abs(mat.ior - 1.5) > 1e-4) {
      extensionsUsed.add("KHR_materials_ior");
      matExt.KHR_materials_ior = { ior: mat.ior };
    }
    return {
      name: mat.name,
      pbrMetallicRoughness: pbr,
      ...(normTex !== undefined ? { normalTexture: { index: normTex } } : {}),
      ...(mat.emissive ? { emissiveFactor: [...mat.emissive] } : {}),
      ...(mat.doubleSided ? { doubleSided: true } : {}),
      ...(mat.alphaMode && mat.alphaMode !== "OPAQUE" ? { alphaMode: mat.alphaMode } : {}),
      ...(Object.keys(matExt).length > 0 ? { extensions: matExt } : {}),
    };
  });

  const gltfNodes: Record<string, unknown>[] = scene.nodes.map((node) => ({
    name: node.name,
    ...(node.meshIndex !== undefined ? { mesh: node.meshIndex } : {}),
    ...(node.translation ? { translation: [...node.translation] } : {}),
    ...(node.rotation ? { rotation: [...node.rotation] } : {}),
    ...(node.scale ? { scale: [...node.scale] } : {}),
    ...(node.matrix ? { matrix: [...node.matrix] } : {}),
    ...(node.children && node.children.length > 0 ? { children: [...node.children] } : {}),
  }));

  const rootNodes = [...scene.rootNodes];
  const gltfCameras = scene.cameras.map((cam, idx) => {
    const camNodeIdx = gltfNodes.length;
    gltfNodes.push({ name: cam.name || `camera-node-${idx}`, camera: idx, translation: [...cam.position] });
    rootNodes.push(camNodeIdx);
    return { name: cam.name, type: "perspective", perspective: { yfov: cam.fov ?? Math.PI / 4, znear: cam.near ?? 0.1, zfar: cam.far ?? 1000 } };
  });

  const punctualLights = scene.lights.map((light, idx) => {
    extensionsUsed.add("KHR_lights_punctual");
    const lightNodeIdx = gltfNodes.length;
    const dir = light.direction ?? [0.4, -0.8, 0.5];
    gltfNodes.push({
      name: light.name || `light-node-${idx}`,
      ...(light.position ? { translation: [...light.position] } : {}),
      rotation: directionToQuat(dir),
      extensions: { KHR_lights_punctual: { light: idx } },
    });
    rootNodes.push(lightNodeIdx);
    return { name: light.name, type: light.type, color: [...light.color], intensity: light.intensity };
  });

  const binary = writer.finish();
  const json: Record<string, unknown> = {
    asset: { version: "2.0", generator: "cinecode-exporter" },
    scene: 0,
    scenes: [{ name: scene.name, nodes: rootNodes }],
    nodes: gltfNodes,
    meshes: gltfMeshes,
    ...(gltfMaterials.length > 0 ? { materials: gltfMaterials } : {}),
    ...(gltfCameras.length > 0 ? { cameras: gltfCameras } : {}),
    ...(images.length > 0 ? { images } : {}),
    ...(textures.length > 0 ? { textures } : {}),
    bufferViews,
    accessors,
    buffers: [{ byteLength: binary.byteLength }],
    ...(extensionsUsed.size > 0 ? { extensionsUsed: [...extensionsUsed] } : {}),
    ...(punctualLights.length > 0 ? { extensions: { KHR_lights_punctual: { lights: punctualLights } } } : {}),
  };

  return {
    json,
    binary,
    stats: {
      nodes: gltfNodes.length,
      meshes: gltfMeshes.length,
      materials: gltfMaterials.length,
      vertices: totalVertices,
      triangles: totalTriangles,
      binaryBytes: binary.byteLength,
    },
  };
}

/** Exports a Scene3dDescriptor to spec-compliant glTF 2.0 binary (.glb) buffer. */
export function exportGlb(scene: Scene3dDescriptor): Buffer {
  const { json, binary } = buildGltf(scene);
  const rawJson = Buffer.from(JSON.stringify(json), "utf8");
  const jsonPad = (4 - (rawJson.length % 4)) % 4;
  const paddedJson = jsonPad > 0 ? Buffer.concat([rawJson, Buffer.alloc(jsonPad, 0x20)]) : rawJson;

  const hasBin = binary.byteLength > 0;
  const totalLen = 12 + 8 + paddedJson.length + (hasBin ? 8 + binary.byteLength : 0);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jsonHdr = Buffer.alloc(8);
  jsonHdr.writeUInt32LE(paddedJson.length, 0);
  jsonHdr.writeUInt32LE(0x4e4f534a, 4);

  if (!hasBin) return Buffer.concat([header, jsonHdr, paddedJson]);

  const binHdr = Buffer.alloc(8);
  binHdr.writeUInt32LE(binary.byteLength, 0);
  binHdr.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHdr, paddedJson, binHdr, binary]);
}

export interface GltfExportOptions {
  readonly embedAssets?: boolean;
  readonly binUri?: string;
  readonly optimize?: boolean;
}

export interface GltfExportResult {
  readonly gltfJson: string;
  readonly binBuffer?: Buffer;
  readonly stats: GltfExportStats;
}

/** Exports a Scene3dDescriptor as ASCII glTF 2.0 JSON (embedded base64 or companion .bin). */
export function exportGltf(
  scene: Scene3dDescriptor,
  options: GltfExportOptions = {},
): GltfExportResult {
  const { json, binary, stats } = buildGltf(scene);
  const embed = options.embedAssets !== false;
  const buffers = (json.buffers as Array<Record<string, unknown>>).map((b) => ({
    ...b,
    uri: embed
      ? `data:application/octet-stream;base64,${binary.toString("base64")}`
      : (options.binUri ?? `${scene.name}.bin`),
  }));
  const payload = { ...json, buffers };
  const gltfJson = options.optimize ? JSON.stringify(payload) : `${JSON.stringify(payload, null, 2)}\n`;
  return { gltfJson, binBuffer: embed ? undefined : binary, stats };
}
