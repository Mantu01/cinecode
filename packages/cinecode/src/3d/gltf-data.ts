import { createError, ErrorCode } from "../errors/index.js";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import type { GLTFAPI, GLTFAnimation, GLTFImage } from "./gltf-parser.js";
import type { Scene3dTexture } from "./scene-builder.js";

function componentSize(componentType: number): number {
  if (componentType === 5120 || componentType === 5121) return 1;
  if (componentType === 5122 || componentType === 5123) return 2;
  return 4;
}

function elementCountForType(type: string): number {
  switch (type) {
    case "SCALAR": return 1;
    case "VEC2": return 2;
    case "VEC3": return 3;
    case "VEC4": return 4;
    case "MAT4": return 16;
    default: return 1;
  }
}

export function buildGltfAnimations(anims: Array<Record<string, unknown>>): GLTFAnimation[] {
  return anims.map((anim) => ({
    name: anim.name as string | undefined,
    channels: (anim.channels as Array<{ sampler: number; target: { path: string; node: number } }>)?.map((c) => ({
      ...c,
      target: { ...c.target, path: c.target.path as "translation" | "rotation" | "scale" | "weights" },
    })) ?? [],
    samplers: (anim.samplers as Array<{ input: number; output: number; interpolation?: string }>)?.map((s) => ({
      ...s,
      interpolation: s.interpolation as "LINEAR" | "STEP" | "CUBICSPLINE" | undefined,
    })) ?? [],
  }));
}

export function getAccessorData(
  api: GLTFAPI,
  accessorIndex: number,
): Float32Array | Uint16Array | Uint8Array | Int16Array | Int8Array | Uint32Array {
  const accessor = api.accessors[accessorIndex];
  if (!accessor) throw createError(ErrorCode.CC2003, { path: "gltf", reason: `Missing GLTF accessor ${accessorIndex}` });
  const bufferViewIdx = accessor.bufferView ?? 0;
  const bufferView = api.bufferViews[bufferViewIdx];
  if (!bufferView) throw createError(ErrorCode.CC2003, { path: "gltf", reason: `Accessor ${accessorIndex} references missing buffer view` });
  const buffer = api.buffers[bufferView.buffer];
  if (!buffer) throw createError(ErrorCode.CC2003, { path: "gltf", reason: `BufferView ${bufferViewIdx} references missing buffer` });

  const compBytes = componentSize(accessor.componentType);
  const elemComps = elementCountForType(accessor.type);
  const elemBytes = compBytes * elemComps;
  const byteStride = bufferView.byteStride ?? elemBytes;
  const offset = bufferView.byteOffset + accessor.byteOffset;
  let aligned: Uint8Array;
  if (byteStride > elemBytes) {
    const unpacked = new Uint8Array(accessor.count * elemBytes);
    for (let i = 0; i < accessor.count; i += 1) {
      const srcOff = offset + i * byteStride;
      unpacked.set(buffer.data.subarray(srcOff, srcOff + elemBytes), i * elemBytes);
    }
    aligned = unpacked;
  } else {
    const raw = buffer.data.subarray(offset, offset + accessor.count * elemBytes);
    aligned = raw.byteOffset % compBytes === 0 ? raw : raw.slice();
  }
  const count = Math.floor(aligned.byteLength / compBytes);

  switch (accessor.componentType) {
    case 5120: return new Int8Array(aligned.buffer, aligned.byteOffset, count);
    case 5121: return new Uint8Array(aligned.buffer, aligned.byteOffset, count);
    case 5122: return new Int16Array(aligned.buffer, aligned.byteOffset, count);
    case 5123: return new Uint16Array(aligned.buffer, aligned.byteOffset, count);
    case 5125: return new Uint32Array(aligned.buffer, aligned.byteOffset, count);
    case 5126: return new Float32Array(aligned.buffer, aligned.byteOffset, count);
    default: throw createError(ErrorCode.CC2002, { type: String(accessor.componentType), path: "gltf" });
  }
}

async function decodeImageBytes(bytes: Buffer): Promise<Scene3dTexture | null> {
  try {
    const img = await loadImage(bytes);
    const width = Math.max(1, img.width);
    const height = Math.max(1, img.height);
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, width, height);
    return { width, height, data: new Uint8Array(ctx.getImageData(0, 0, width, height).data) };
  } catch {
    return null;
  }
}

async function resolveImageBuffer(api: GLTFAPI, image: GLTFImage, baseDir?: string): Promise<Buffer | null> {
  if (image.bufferView !== undefined) {
    const view = api.bufferViews[image.bufferView];
    if (!view) return null;
    const buffer = api.buffers[view.buffer];
    if (!buffer) return null;
    const slice = buffer.data.subarray(view.byteOffset, view.byteOffset + view.byteLength);
    return Buffer.from(slice.buffer, slice.byteOffset, slice.byteLength);
  }
  if (typeof image.uri === "string" && image.uri.length > 0) {
    if (image.uri.startsWith("data:")) {
      const comma = image.uri.indexOf(",");
      return comma >= 0 ? Buffer.from(image.uri.slice(comma + 1), "base64") : null;
    }
    if (baseDir) {
      const target = resolve(baseDir, image.uri);
      const rel = relative(baseDir, target);
      if (!rel.startsWith("..") && !isAbsolute(rel) && existsSync(target)) {
        return readFile(target);
      }
    }
  }
  return null;
}

export async function decodeGltfTextures(api: GLTFAPI, baseDir?: string): Promise<ReadonlyMap<number, Scene3dTexture>> {
  const result = new Map<number, Scene3dTexture>();
  const images = api.images;
  if (!images || images.length === 0) return result;
  for (let i = 0; i < images.length; i += 1) {
    const bytes = await resolveImageBuffer(api, images[i]!, baseDir);
    if (!bytes) continue;
    const decoded = await decodeImageBytes(bytes);
    if (decoded) result.set(i, decoded);
  }
  return result;
}
