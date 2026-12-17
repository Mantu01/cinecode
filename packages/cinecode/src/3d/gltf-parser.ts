import { createError, ErrorCode } from "../errors/index.js";
import { buildGltfAnimations, getAccessorData } from "./gltf-data.js";

export { getAccessorData };

export interface GLTFBuffer {
  readonly data: Uint8Array;
  readonly uri?: string;
}

export interface GLTFAccessor {
  readonly bufferView?: number;
  readonly byteOffset: number;
  readonly componentType: 5121 | 5123 | 5125 | 5126 | 5120 | 5122;
  readonly count: number;
  readonly type: "SCALAR" | "VEC2" | "VEC3" | "VEC4" | "MAT4";
  readonly normalized?: boolean;
  readonly max?: number[];
  readonly min?: number[];
}

export interface GLTFBufferView {
  readonly buffer: number;
  readonly byteOffset: number;
  readonly byteLength: number;
  readonly byteStride?: number;
  readonly target?: 34962 | 34963;
}

export interface GLTFMeshPrimitive {
  readonly attributes: Record<string, number>;
  readonly indices?: number;
  readonly material?: number;
  readonly mode?: number;
}

export interface GLTFMesh {
  readonly primitives: GLTFMeshPrimitive[];
  readonly name?: string;
}

export interface GLTFMaterial {
  readonly pbrMetallicRoughness?: {
    readonly baseColorFactor?: number[];
    readonly metallicFactor?: number;
    readonly roughnessFactor?: number;
    readonly baseColorTexture?: { index: number; texCoord?: number };
    readonly metallicRoughnessTexture?: { index: number; texCoord?: number };
  };
  readonly normalTexture?: { readonly index: number; readonly texCoord?: number; readonly scale?: number };
  readonly emissiveFactor?: number[];
  readonly doubleSided?: boolean;
  readonly alphaMode?: "OPAQUE" | "MASK" | "BLEND";
  readonly extensions?: {
    readonly KHR_materials_transmission?: { readonly transmissionFactor?: number };
    readonly KHR_materials_ior?: { readonly ior?: number };
  };
  readonly name?: string;
}

export interface GLTFSkin {
  readonly joints: number[];
  readonly inverseBindMatrices?: number;
  readonly skeleton?: number;
  readonly name?: string;
}

export interface GLTFNode {
  readonly mesh?: number;
  readonly skin?: number;
  readonly camera?: number;
  readonly translation?: number[];
  readonly rotation?: number[];
  readonly scale?: number[];
  readonly children?: number[];
  readonly name?: string;
  readonly matrix?: number[];
}

export interface GLTFScene {
  readonly nodes: number[];
  readonly name?: string;
}

export interface GLTFSampler {
  readonly magFilter?: number;
  readonly minFilter?: number;
  readonly wrapS?: number;
  readonly wrapT?: number;
}

export interface GLTFTexture {
  readonly sampler?: number;
  readonly source?: number;
}

export interface GLTFAnimation {
  readonly name?: string;
  readonly channels: GLTFAnimationChannel[];
  readonly samplers: GLTFAnimationSampler[];
}

export interface GLTFAnimationChannel {
  readonly sampler: number;
  readonly target: { path: "translation" | "rotation" | "scale" | "weights"; node: number };
}

export interface GLTFAnimationSampler {
  readonly input: number;
  readonly output: number;
  readonly interpolation?: "LINEAR" | "STEP" | "CUBICSPLINE";
}

export interface GLTFImage {
  readonly uri?: string;
  readonly bufferView?: number;
  readonly mimeType?: string;
  readonly name?: string;
}

export interface GLTFCamera {
  readonly type: "perspective" | "orthographic";
  readonly name?: string;
  readonly yfov?: number;
  readonly xmag?: number;
  readonly ymag?: number;
  readonly zfar?: number;
  readonly znear?: number;
}

export interface SceneNode {
  readonly nodeIndex: number;
  readonly node: GLTFNode;
  readonly children: readonly SceneNode[];
}

export interface GLBScene {
  readonly meshes: GLTFMesh[];
  readonly materials: GLTFMaterial[];
  readonly animations: readonly GLTFAnimation[];
  readonly cameras: readonly GLTFCamera[];
  readonly sceneGraph: readonly SceneNode[];
}

export interface GLTFAPI {
  readonly scenes: GLTFScene[];
  readonly scene: number;
  readonly nodes: GLTFNode[];
  readonly meshes: GLTFMesh[];
  readonly skins: GLTFSkin[];
  readonly images?: GLTFImage[];
  readonly materials: GLTFMaterial[];
  readonly accessors: GLTFAccessor[];
  readonly bufferViews: GLTFBufferView[];
  readonly buffers: GLTFBuffer[];
  readonly samplers: GLTFSampler[];
  readonly textures: GLTFTexture[];
  readonly animations?: GLTFAnimation[];
  readonly cameras?: GLTFCamera[];
}

export async function parseGLB(buffer: Uint8Array): Promise<GLTFAPI> {
  if (buffer.byteLength < 20) {
    throw createError(ErrorCode.CC2003, { path: "glb", reason: `Invalid GLB buffer length: ${buffer.byteLength}` });
  }
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== 0x46546c67) {
    throw createError(ErrorCode.CC2003, { path: "glb", reason: `Not a valid GLB file (magic: 0x${magic.toString(16)})` });
  }
  const version = view.getUint32(4, true);
  if (version !== 2) throw createError(ErrorCode.CC2002, { type: `glb-v${version}`, path: "glb" });

  let offset = 12;
  const jsonLength = view.getUint32(offset, true);
  const jsonType = view.getUint32(offset + 4, true);
  offset += 8;
  if (jsonType !== 0x4e4f534a) {
    throw createError(ErrorCode.CC2003, { path: "glb", reason: `Expected JSON chunk type 0x4E4F534A, got 0x${jsonType.toString(16)}` });
  }
  const jsonBytes = buffer.subarray(offset, offset + jsonLength);
  offset += jsonLength + ((4 - (jsonLength % 4)) % 4);

  let binaryData: Uint8Array = new Uint8Array(0);
  if (offset + 8 <= buffer.byteLength) {
    const binLength = view.getUint32(offset, true);
    const binType = view.getUint32(offset + 4, true);
    offset += 8;
    if (binType !== 0x004e4942) {
      throw createError(ErrorCode.CC2003, { path: "glb", reason: `Expected binary chunk type 0x004E4942, got 0x${binType.toString(16)}` });
    }
    binaryData = buffer.subarray(offset, Math.min(buffer.byteLength, offset + binLength));
  }

  const json = JSON.parse(new TextDecoder().decode(jsonBytes)) as Record<string, unknown>;
  return buildGLTFAPI(json, binaryData);
}

function decodeBufferUri(uri: string | undefined, expectedLength: number): Uint8Array | null {
  if (!uri || !uri.startsWith("data:")) return null;
  const comma = uri.indexOf(",");
  if (comma < 0) return null;
  const raw = Buffer.from(uri.slice(comma + 1), "base64");
  return new Uint8Array(raw.buffer, raw.byteOffset, Math.min(raw.byteLength, expectedLength || raw.byteLength));
}

function buildGLTFAPI(json: Record<string, unknown>, binaryData: Uint8Array): GLTFAPI {
  const buffers =
    (json.buffers as Array<{ byteLength: number; uri?: string }>)?.map((b, i) => ({
      data: decodeBufferUri(b.uri, b.byteLength) ?? (i === 0 && !b.uri ? binaryData : new Uint8Array(b.byteLength)),
      uri: b.uri,
    })) ?? [];

  const bufferViews =
    (json.bufferViews as Array<{ buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number }>)
      ?.map((bv) => ({
        buffer: bv.buffer,
        byteOffset: bv.byteOffset ?? 0,
        byteLength: bv.byteLength,
        byteStride: bv.byteStride,
        target: bv.target as 34962 | 34963 | undefined,
      })) ?? [];

  const accessors =
    (json.accessors as Array<{
      bufferView?: number; byteOffset?: number; componentType: number; count: number;
      type: string; normalized?: boolean; max?: number[]; min?: number[];
    }>)?.map((a) => ({
      ...a,
      componentType: a.componentType as 5121 | 5123 | 5125 | 5126 | 5120 | 5122,
      byteOffset: a.byteOffset ?? 0,
      type: a.type as "SCALAR" | "VEC2" | "VEC3" | "VEC4" | "MAT4",
    })) ?? [];

  const meshes =
    (json.meshes as Array<{
      primitives: Array<{ attributes: Record<string, number>; indices?: number; material?: number; mode?: number }>;
      name?: string;
    }>)?.map((m) => ({ ...m, primitives: m.primitives.map((p) => ({ ...p, mode: p.mode ?? 4 })) })) ?? [];

  const materials = (json.materials as Array<Record<string, unknown>>) ?? [];
  const nodes = (json.nodes as Array<Record<string, unknown>>) ?? [];
  const scenes = (json.scenes as Array<{ nodes: number[]; name?: string }>) ?? [];
  const samplers = (json.samplers as Array<Record<string, unknown>>) ?? [];
  const textures = (json.textures as Array<{ sampler?: number; source?: number }>) ?? [];

  return {
    scenes,
    scene: (json.scene as number) ?? 0,
    nodes: nodes.map((n) => ({
      mesh: n.mesh as number | undefined,
      skin: n.skin as number | undefined,
      camera: n.camera as number | undefined,
      translation: n.translation as number[] | undefined,
      rotation: n.rotation as number[] | undefined,
      scale: n.scale as number[] | undefined,
      children: n.children as number[] | undefined,
      name: n.name as string | undefined,
      matrix: n.matrix as number[] | undefined,
    })),
    meshes,
    materials: materials.map((m) => ({
      pbrMetallicRoughness: m.pbrMetallicRoughness as GLTFMaterial["pbrMetallicRoughness"],
      normalTexture: m.normalTexture as GLTFMaterial["normalTexture"],
      emissiveFactor: m.emissiveFactor as number[] | undefined,
      doubleSided: m.doubleSided as boolean | undefined,
      alphaMode: m.alphaMode as GLTFMaterial["alphaMode"],
      extensions: m.extensions as GLTFMaterial["extensions"],
      name: m.name as string | undefined,
    })),
    accessors,
    bufferViews,
    buffers,
    skins: ((json.skins as GLTFAPI["skins"]) ?? []).map((s) => ({
      joints: s.joints,
      inverseBindMatrices: s.inverseBindMatrices,
      skeleton: s.skeleton,
      name: s.name,
    })),
    images: (json.images as GLTFImage[] | undefined) ?? undefined,
    samplers: samplers.map((s) => ({
      magFilter: s.magFilter as number | undefined,
      minFilter: s.minFilter as number | undefined,
      wrapS: s.wrapS as number | undefined,
      wrapT: s.wrapT as number | undefined,
    })),
    textures,
    cameras: ((json.cameras as Array<Record<string, unknown>>) ?? []).map((c) => ({
      type: c.type === "orthographic" ? "orthographic" : "perspective",
      name: c.name as string | undefined,
      yfov: c.yfov as number | undefined,
      xmag: c.xmag as number | undefined,
      ymag: c.ymag as number | undefined,
      zfar: c.zfar as number | undefined,
      znear: c.znear as number | undefined,
    })),
    animations: json.animations ? buildGltfAnimations(json.animations as Array<Record<string, unknown>>) : undefined,
  };
}

export function parseGLTF(json: Record<string, unknown>, binary?: Uint8Array): GLTFAPI {
  return buildGLTFAPI(json, binary ?? new Uint8Array(0));
}

export function buildSceneGraph(api: GLTFAPI): readonly SceneNode[] {
  const build = (nodeIndex: number): SceneNode => {
    const node = api.nodes[nodeIndex] ?? { mesh: undefined };
    return { nodeIndex, node, children: (node.children ?? []).map(build) };
  };
  const scene = api.scenes[api.scene] ?? api.scenes[0];
  return (scene?.nodes ?? []).map(build);
}

export function toGLBScene(api: GLTFAPI): GLBScene {
  return {
    meshes: api.meshes,
    materials: api.materials,
    animations: api.animations ?? [],
    cameras: api.cameras ?? [],
    sceneGraph: buildSceneGraph(api),
  };
}
