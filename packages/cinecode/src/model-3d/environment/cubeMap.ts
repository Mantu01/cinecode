import { Canvas, loadImage } from "@napi-rs/canvas";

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

const FACE_ORDER: readonly CubeFace[] = ["posX", "negX", "posY", "negY", "posZ", "negZ"];
const MAX_EQUIRECT_LUT_CACHE = 8;
const equirectLutCache = new Map<number, ReadonlyMap<CubeFace, Float32Array>>();

function getEquirectangularLut(faceSize: number): ReadonlyMap<CubeFace, Float32Array> {
  const cached = equirectLutCache.get(faceSize);
  if (cached) {
    equirectLutCache.delete(faceSize);
    equirectLutCache.set(faceSize, cached);
    return cached;
  }
  const perFace = new Map<CubeFace, Float32Array>();
  for (const face of FACE_ORDER) {
    const coords = new Float32Array(faceSize * faceSize * 2);
    let idx = 0;
    for (let y = 0; y < faceSize; y += 1) {
      const v = (y + 0.5) / faceSize;
      for (let x = 0; x < faceSize; x += 1) {
        const u = (x + 0.5) / faceSize;
        const direction = faceDirection(face, u, v);
        const longitude = Math.atan2(direction[0], direction[2]);
        const latitude = Math.asin(Math.max(-1, Math.min(1, direction[1])));
        coords[idx++] = longitude / (Math.PI * 2) + 0.5;
        coords[idx++] = 1 - (latitude / Math.PI + 0.5);
      }
    }
    perFace.set(face, coords);
  }
  equirectLutCache.set(faceSize, perFace);
  while (equirectLutCache.size > MAX_EQUIRECT_LUT_CACHE) {
    const oldest = equirectLutCache.keys().next().value;
    if (oldest === undefined) break;
    equirectLutCache.delete(oldest);
  }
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
  if (size === 0) throw new Error("Cube map faces could not be loaded");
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
  for (const face of FACE_ORDER) {
    const coords = lut.get(face)!;
    const canvas = new Canvas(faceSize, faceSize);
    const ctx = canvas.getContext("2d");
    const imageData = ctx.createImageData(faceSize, faceSize);
    const srcData = sourceData.data;
    const dstData = imageData.data;
    const srcW = source.width;
    const srcH = source.height;
    const maxSrcX = srcW - 1;
    const maxSrcY = srcH - 1;
    let lutIdx = 0;
    for (let p = 0; p < faceSize * faceSize; p += 1) {
      const sx = Math.min(maxSrcX, Math.max(0, Math.floor(coords[lutIdx++]! * srcW)));
      const sy = Math.min(maxSrcY, Math.max(0, Math.floor(coords[lutIdx++]! * srcH)));
      const sourceIndex = (sy * srcW + sx) * 4;
      const targetIndex = p * 4;
      dstData[targetIndex] = srcData[sourceIndex]!;
      dstData[targetIndex + 1] = srcData[sourceIndex + 1]!;
      dstData[targetIndex + 2] = srcData[sourceIndex + 2]!;
      dstData[targetIndex + 3] = 255;
    }
    ctx.putImageData(imageData, 0, 0);
    faces.set(face, canvas);
  }

  return { faces, size: faceSize };
}

function faceDirection(face: CubeFace, u: number, v: number): [number, number, number] {
  const a = u * 2 - 1;
  const b = v * 2 - 1;
  switch (face) {
    case "posX":
      return [1, -b, -a];
    case "negX":
      return [-1, -b, a];
    case "posY":
      return [a, 1, b];
    case "negY":
      return [a, -1, -b];
    case "posZ":
      return [a, -b, 1];
    case "negZ":
      return [-a, -b, -1];
  }
}
