import { createCanvas, loadImage } from "@napi-rs/canvas";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { GLTFAPI, GLTFImage } from "./gltf-parser.js";
import type { Scene3dTexture } from "./scene-builder.js";

async function decodeImageBytes(bytes: Buffer): Promise<Scene3dTexture | null> {
  try {
    const img = await loadImage(bytes);
    const width = Math.max(1, img.width);
    const height = Math.max(1, img.height);
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    return { width, height, data: new Uint8Array(imageData.data) };
  // Note: handled: corrupt or unsupported image bytes fall back to untextured material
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
      if (comma >= 0) {
        return Buffer.from(image.uri.slice(comma + 1), "base64");
      }
      return null;
    }
    if (baseDir) {
      const target = resolve(baseDir, image.uri);
      if (existsSync(target)) {
        return readFile(target);
      }
    }
  }
  return null;
}

/** Decodes embedded and referenced GLTF/GLB textures into RGBA `Scene3dTexture` buffers. */
export async function decodeGltfTextures(
  api: GLTFAPI,
  baseDir?: string,
): Promise<ReadonlyMap<number, Scene3dTexture>> {
  const result = new Map<number, Scene3dTexture>();
  const images = api.images;
  if (!images || images.length === 0) return result;
  for (let i = 0; i < images.length; i += 1) {
    const image = images[i]!;
    const bytes = await resolveImageBuffer(api, image, baseDir);
    if (!bytes) continue;
    const decoded = await decodeImageBytes(bytes);
    if (decoded) result.set(i, decoded);
  }
  return result;
}

