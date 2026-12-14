import { Canvas, loadImage } from "@napi-rs/canvas";
import { type RenderSession, getFallbackSession } from "./session.js";

export function rememberImage(src: string, canvas: Canvas, session?: RenderSession): void {
  (session ?? getFallbackSession()).imageCache.set(src, canvas);
}

export function hasImageCached(src: string, session?: RenderSession): boolean {
  return (session ?? getFallbackSession()).imageCache.has(src);
}

export function rememberImageRgba(
  src: string,
  rgba: Buffer,
  width: number,
  height: number,
  session?: RenderSession,
): Canvas {
  const canvas = new Canvas(width, height);
  const ctx = canvas.getContext("2d");
  const imgData = ctx.createImageData(width, height);
  const copyLen = Math.min(imgData.data.length, rgba.byteLength);
  imgData.data.set(rgba.subarray(0, copyLen));
  ctx.putImageData(imgData, 0, 0);
  rememberImage(src, canvas, session);
  return canvas;
}

export async function loadCachedImage(src: string, session?: RenderSession): Promise<Canvas> {
  const cache = (session ?? getFallbackSession()).imageCache;
  if (cache.has(src)) return cache.get(src)!;
  const img = await loadImage(src);
  const canvas = new Canvas(img.width, img.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  rememberImage(src, canvas, session);
  return canvas;
}

export function getRgbaBuffer(resolution: string, byteSize: number, session?: RenderSession): Uint8ClampedArray {
  const cache = (session ?? getFallbackSession()).rgbaBufferCache;
  let buf = cache.get(resolution);
  if (!buf || buf.length !== byteSize) {
    buf = new Uint8ClampedArray(byteSize);
    cache.set(resolution, buf);
  }
  return buf;
}
