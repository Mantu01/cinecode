import { createError, ErrorCode } from "../errors/index.js";
import { Canvas, loadImage, type SKRSContext2D } from "@napi-rs/canvas";
import { LruCache } from "../shared/lru-cache.js";

export type CubeFace = "posX" | "negX" | "posY" | "negY" | "posZ" | "negZ";

export interface CubeTexture {
  readonly faces: ReadonlyMap<CubeFace, Canvas>;
  readonly size: number;
}

export interface CubeFacePaths {
  readonly posX: string;
  readonly negX: string;
  readonly posY: string;
  readonly negY: string;
  readonly posZ: string;
  readonly negZ: string;
}

export interface SkyboxOptions {
  readonly yaw?: number;
  readonly pitch?: number;
  readonly roll?: number;
  readonly rotationX?: number;
  readonly rotationY?: number;
  readonly rotationZ?: number;
  readonly exposure?: number;
  readonly tint?: readonly [number, number, number];
}

const FACE_ORDER: readonly CubeFace[] = ["posX", "negX", "posY", "negY", "posZ", "negZ"];
const PANORAMA: readonly CubeFace[] = ["posX", "posZ", "negX", "negZ"];
const equirectLutCache = new LruCache<number, ReadonlyMap<CubeFace, Float32Array>>({ maxEntries: 2 });

function faceDirection(face: CubeFace, u: number, v: number): [number, number, number] {
  const a = u * 2 - 1;
  const b = v * 2 - 1;
  switch (face) {
    case "posX": return [1, -b, -a];
    case "negX": return [-1, -b, a];
    case "posY": return [a, 1, b];
    case "negY": return [a, -1, -b];
    case "posZ": return [a, -b, 1];
    case "negZ": return [-a, -b, -1];
  }
}

function getEquirectangularLut(faceSize: number): ReadonlyMap<CubeFace, Float32Array> {
  const cached = equirectLutCache.get(faceSize);
  if (cached) return cached;
  const perFace = new Map<CubeFace, Float32Array>();
  for (const face of FACE_ORDER) {
    const coords = new Float32Array(faceSize * faceSize * 2);
    let idx = 0;
    for (let y = 0; y < faceSize; y += 1) {
      const v = (y + 0.5) / faceSize;
      for (let x = 0; x < faceSize; x += 1) {
        const direction = faceDirection(face, (x + 0.5) / faceSize, v);
        coords[idx++] = Math.atan2(direction[0], direction[2]) / (Math.PI * 2) + 0.5;
        coords[idx++] = 1 - (Math.asin(Math.max(-1, Math.min(1, direction[1]))) / Math.PI + 0.5);
      }
    }
    perFace.set(face, coords);
  }
  equirectLutCache.set(faceSize, perFace);
  return perFace;
}

export async function loadCubeMap(faces: CubeFacePaths): Promise<CubeTexture> {
  const loaded = new Map<CubeFace, Canvas>();
  let size = 0;
  for (const face of FACE_ORDER) {
    const image = await loadImage(faces[face]);
    size = Math.max(size, image.width, image.height);
    const canvas = new Canvas(image.width, image.height);
    canvas.getContext("2d").drawImage(image, 0, 0);
    loaded.set(face, canvas);
  }
  if (size === 0) throw createError(ErrorCode.CC2003, { path: "cubemap", reason: "Cube map faces could not be loaded" });
  return { faces: loaded, size };
}

export async function loadEquirectangular(src: string, faceSize = 512): Promise<CubeTexture> {
  const image = await loadImage(src);
  const source = new Canvas(image.width, image.height);
  const sourceCtx = source.getContext("2d");
  sourceCtx.drawImage(image, 0, 0);
  const sourceData = sourceCtx.getImageData(0, 0, source.width, source.height);
  const faces = new Map<CubeFace, Canvas>();
  const lut = getEquirectangularLut(faceSize);
  const maxSrcX = source.width - 1;
  const maxSrcY = source.height - 1;

  for (const face of FACE_ORDER) {
    const coords = lut.get(face)!;
    const canvas = new Canvas(faceSize, faceSize);
    const ctx = canvas.getContext("2d");
    const imageData = ctx.createImageData(faceSize, faceSize);
    const dst = imageData.data;
    const srcData = sourceData.data;
    let lutIdx = 0;
    for (let p = 0; p < faceSize * faceSize; p += 1) {
      const sx = Math.min(maxSrcX, Math.max(0, Math.floor(coords[lutIdx++]! * source.width)));
      const sy = Math.min(maxSrcY, Math.max(0, Math.floor(coords[lutIdx++]! * source.height)));
      const srcIdx = (sy * source.width + sx) * 4;
      const dstIdx = p * 4;
      dst[dstIdx] = srcData[srcIdx]!;
      dst[dstIdx + 1] = srcData[srcIdx + 1]!;
      dst[dstIdx + 2] = srcData[srcIdx + 2]!;
      dst[dstIdx + 3] = 255;
    }
    ctx.putImageData(imageData, 0, 0);
    faces.set(face, canvas);
  }
  return { faces, size: faceSize };
}

function normalizeTurns(value: number): number {
  const turns = value % 1;
  return turns < 0 ? turns + 1 : turns;
}

export function renderSkybox(
  ctx: SKRSContext2D,
  cubeTex: CubeTexture,
  width: number,
  height: number,
  options: SkyboxOptions = {},
): void {
  const exposure = Math.max(0, options.exposure !== undefined ? Math.pow(2, options.exposure) : 1);
  const yaw = normalizeTurns((options.rotationY !== undefined ? options.rotationY / (Math.PI * 2) : 0) + (options.yaw ?? 0));
  const pitch = Math.max(-1, Math.min(1, (options.rotationX !== undefined ? options.rotationX / (Math.PI / 2) : 0) + (options.pitch ?? 0)));
  const panelWidth = width / PANORAMA.length;
  const panelHeight = height * (1 - Math.abs(pitch) * 0.35);
  const offsetY = (height - panelHeight) / 2 + pitch * height * 0.25;
  const offsetPx = yaw * width;

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();

  for (let pass = 0; pass < 2; pass += 1) {
    const base = pass * width - offsetPx;
    for (let index = 0; index < PANORAMA.length; index += 1) {
      const dx = base + index * panelWidth;
      if (dx + panelWidth <= 0 || dx >= width) continue;
      const image = cubeTex.faces.get(PANORAMA[index]!);
      if (image) ctx.drawImage(image, dx, offsetY, panelWidth + 0.75, panelHeight);
    }
  }
  const top = cubeTex.faces.get("posY");
  if (top) {
    ctx.globalAlpha = 0.85;
    ctx.drawImage(top, 0, 0, width, Math.max(0, offsetY + 1));
  }
  const bottom = cubeTex.faces.get("negY");
  if (bottom) {
    ctx.globalAlpha = 0.85;
    ctx.drawImage(bottom, 0, offsetY + panelHeight, width, Math.max(0, height - (offsetY + panelHeight)));
  }
  if (exposure !== 1) {
    ctx.globalAlpha = Math.max(0, Math.min(1, Math.abs(exposure - 1)));
    ctx.fillStyle = exposure > 1 ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.45)";
    ctx.fillRect(0, 0, width, height);
  }
  if (options.tint) {
    const [tr, tg, tb] = options.tint;
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = `rgb(${Math.round(tr * 255)}, ${Math.round(tg * 255)}, ${Math.round(tb * 255)})`;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

export function proceduralSkybox(width = 1024, height = 512): CubeTexture {
  const faces = new Map<CubeFace, Canvas>();
  for (const face of FACE_ORDER) {
    const canvas = new Canvas(256, 256);
    const ctx = canvas.getContext("2d");
    if (face === "posY") ctx.fillStyle = "#7fb6e8";
    else if (face === "negY") ctx.fillStyle = "#3b4a56";
    else {
      const gradient = ctx.createLinearGradient(0, 0, 0, 256);
      gradient.addColorStop(0, "#6fa8dc");
      gradient.addColorStop(1, "#e8d9c0");
      ctx.fillStyle = gradient;
    }
    ctx.fillRect(0, 0, 256, 256);
    faces.set(face, canvas);
  }
  void width;
  void height;
  return { faces, size: 256 };
}
