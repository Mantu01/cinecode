import { Canvas, loadImage } from "@napi-rs/canvas";
import { resolve } from "node:path";
import type { Composition } from "../core/types/index.js";
import type { VideoClip } from "../core/types/clips.js";
import { extractFramesInMemory, type ExtractedFrame } from "../media/frames.js";
import { createError, ErrorCode } from "../errors/index.js";
import { canonicalPath } from "../loader/resolve-specifier.js";
import { type RenderSession, getFallbackSession } from "./session.js";
import type { VideoFrameRef, RenderContext } from "./engine-types.js";
import {
  buildClipConformParams,
  computeClipSourceFrame,
  resolveClipStartFrames,
  resolveClipWindowFrames,
} from "./video-frame-math.js";

export function canvasBytes(canvas: Canvas): number {
  return canvas.width * canvas.height * 4;
}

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

export function setDisableLocalVideoDecode(disable: boolean, session?: RenderSession): void {
  (session ?? getFallbackSession()).disableLocalVideoDecode = disable;
}

export function setMediaCacheForRenderer(cache: import("../media/cache.js").MediaCache | null, session?: RenderSession): void {
  (session ?? getFallbackSession()).mediaCache = cache;
}

export function videoFrameKey(src: string, sourceFrame: number): string {
  return `${src}@${sourceFrame}`;
}

export function rememberVideoFrame(src: string, sourceFrame: number, frame: ExtractedFrame, session?: RenderSession): void {
  const s = session ?? getFallbackSession();
  const key = videoFrameKey(src, sourceFrame);
  s.videoFrameOrigin.set(key, src);
  s.videoFrameCache.set(key, frame);
}

export function hasVideoFrameCached(src: string, sourceFrame: number, session?: RenderSession): boolean {
  return (session ?? getFallbackSession()).videoFrameCache.has(videoFrameKey(src, sourceFrame));
}

export function storeRemoteVideoFrame(
  src: string,
  frame: ExtractedFrame,
  sourceFrame: number,
  session?: RenderSession,
): void {
  rememberVideoFrame(src, sourceFrame, frame, session);
}

export function getMediaCacheForRenderer(session?: RenderSession): import("../media/cache.js").MediaCache | null {
  return (session ?? getFallbackSession()).mediaCache;
}

export async function evictRenderedMediaForFile(filePath: string, session?: RenderSession): Promise<void> {
  const s = session ?? getFallbackSession();
  const targetCanonical = canonicalPath(filePath);
  const matches = (candidate: string): boolean => {
    if (candidate === filePath || resolve(candidate) === resolve(filePath)) return true;
    return canonicalPath(candidate) === targetCanonical;
  };
  for (const key of [...s.imageCache.keys()]) {
    if (matches(key)) s.imageCache.delete(key);
  }
  for (const [frameKey, origin] of [...s.videoFrameOrigin.entries()]) {
    if (matches(origin)) {
      s.videoFrameOrigin.delete(frameKey);
      s.videoFrameCache.delete(frameKey);
    }
  }
  for (const key of [...s.skyboxCache.keys()]) {
    if (matches(key)) s.skyboxCache.delete(key);
  }
  await s.mediaCache?.evictSource(filePath);
}

export function recallVideoFrame(src: string, sourceFrame: number, session?: RenderSession): ExtractedFrame | undefined {
  return (session ?? getFallbackSession()).videoFrameCache.get(videoFrameKey(src, sourceFrame));
}

export function latestVideoFrame(src: string, session?: RenderSession): ExtractedFrame | undefined {
  const s = session ?? getFallbackSession();
  const keys = Array.from(s.videoFrameCache.keys()).reverse();
  for (const key of keys) {
    if (s.videoFrameOrigin.get(key) === src) {
      const frame = s.videoFrameCache.get(key);
      if (frame) return frame;
    }
  }
  return undefined;
}

export async function getVideoMetadata(
  src: string,
  cache: import("../media/cache.js").MediaCache,
): Promise<import("../media/cache.js").MediaMetadata | null> {
  const cached = await cache.getMetadata(src).catch(() => null);
  if (cached) return cached;
  try {
    const { inspectMedia } = await import("../media/inspector.js");
    return await inspectMedia(src, { cache, sourceDir: process.cwd() });
  // Note: handled: optional value absent; caller handles the fallback
  } catch {
    return null;
  }
}

export function maxSourceFrameOf(metadata: import("../media/cache.js").MediaMetadata): number {
  const fps = metadata.fps > 0 ? metadata.fps : 30;
  return Math.max(0, Math.floor(metadata.duration * fps) - 1);
}

export async function videoFrameRefsFor(
  composition: Composition,
  frames: readonly number[],
  session?: RenderSession,
): Promise<readonly VideoFrameRef[]> {
  if (frames.length === 0) return [];
  const mediaCache = (session ?? getFallbackSession()).mediaCache;
  if (!mediaCache) return [];
  const refs: VideoFrameRef[] = [];
  const seenRefs = new Set<string>();
  const metadataBySrc = new Map<string, Awaited<ReturnType<typeof getVideoMetadata>>>();
  for (const track of composition.rootTimeline.tracks) {
    if (track.kind === "audio" || track.kind === "subtitle") continue;
    for (const clip of track.clips) {
      if (clip.type !== "video") continue;
      const src = clip.src;
      if (!src) continue;
      if (!metadataBySrc.has(src)) {
        metadataBySrc.set(src, await getVideoMetadata(src, mediaCache));
      }
      const metadata = metadataBySrc.get(src);
      if (!metadata) continue;
      const media = clip as VideoClip;
      const window = resolveClipWindowFrames(media, composition.fps);
      const conformParams = buildClipConformParams(media);
      const compInfo = { fps: composition.fps, width: composition.width, height: composition.height };

      for (const frame of frames) {
        if (frame < window.startFrames || (window.endFrames !== undefined && frame >= window.endFrames)) {
          continue;
        }
        const sourceFrame = computeClipSourceFrame(frame, window.startFrames, metadata, compInfo, conformParams);
        const key = `${src}\0${sourceFrame}`;
        if (seenRefs.has(key)) continue;
        seenRefs.add(key);
        refs.push({ src, sourceFrame });
      }
    }
  }
  return refs;
}

export async function primeVideoFramesForRange(
  composition: Composition,
  frames: readonly number[],
  session?: RenderSession,
): Promise<void> {
  const s = session ?? getFallbackSession();
  if (s.disableLocalVideoDecode || !s.mediaCache || frames.length === 0) return;

  const rangesBySrc = new Map<
    string,
    { metadata: NonNullable<Awaited<ReturnType<typeof getVideoMetadata>>>; first: number; last: number }
  >();
  for (const track of composition.rootTimeline.tracks) {
    if (track.kind === "audio" || track.kind === "subtitle") continue;
    for (const clip of track.clips) {
      if (clip.type !== "video") continue;
      const src = clip.src;
      if (!src) continue;

      const metadata = rangesBySrc.get(src)?.metadata ?? (await getVideoMetadata(src, s.mediaCache));
      if (!metadata) continue;
      const media = clip as VideoClip;
      const window = resolveClipWindowFrames(media, composition.fps);
      const conformParams = buildClipConformParams(media);
      const compInfo = { fps: composition.fps, width: composition.width, height: composition.height };

      let range = rangesBySrc.get(src);
      if (!range) {
        range = { metadata, first: Infinity, last: -Infinity };
        rangesBySrc.set(src, range);
      }
      for (const frame of frames) {
        if (frame < window.startFrames || (window.endFrames !== undefined && frame >= window.endFrames)) {
          continue;
        }
        const sf = computeClipSourceFrame(frame, window.startFrames, metadata, compInfo, conformParams);
        if (sf < range.first) range.first = sf;
        if (sf > range.last) range.last = sf;
      }
    }
  }

  for (const [src, range] of rangesBySrc) {
    if (range.first > range.last) continue;
    if (range.last - range.first + 1 > frames.length * 5) continue;
    if (
      s.videoFrameCache.has(videoFrameKey(src, range.first)) &&
      s.videoFrameCache.has(videoFrameKey(src, range.last))
    ) {
      continue;
    }
    try {
      const extracted = await extractFramesInMemory(
        src,
        range.first,
        range.last - range.first + 1,
        undefined,
        range.metadata.fps,
      );
      for (let i = 0; i < extracted.length; i++) {
        rememberVideoFrame(src, range.first + i, extracted[i]!, s);
      }
    // Note: handled: best-effort operation; failure is non-fatal
    } catch {
      // Note: Priming is an optimization — per-frame extraction still works.
    }
  }
}

export function getVideoFrameCanvas(width: number, height: number, session?: RenderSession): Canvas {
  const pool = (session ?? getFallbackSession()).videoFrameCanvasPool;
  const key = `${width}x${height}`;
  let c = pool.get(key);
  if (!c) {
    c = new Canvas(width, height);
    pool.set(key, c);
  }
  return c;
}

export async function extractVideoFrameCanvas(
  src: string,
  context: RenderContext,
  mediaProps: {
    readonly start?: number | string;
    readonly startFrames?: number;
    readonly trimStart?: number | string;
    readonly trimEnd?: number | string;
    readonly speed?: number;
    readonly reverse?: boolean;
  },
): Promise<{ canvas: Canvas; width: number; height: number }> {
  const { composition, frame } = context;
  const metadata = await getVideoMetadata(src, context.session.mediaCache!);
  if (!metadata) {
    throw new Error(
      `Could not read video metadata for "${src}" — check the path and that the file is a valid video.`,
    );
  }

  const startFrames = resolveClipStartFrames(mediaProps, composition.fps);
  const conformParams = buildClipConformParams(mediaProps);
  const sourceFrame = computeClipSourceFrame(
    frame,
    startFrames,
    metadata,
    { fps: composition.fps, width: composition.width, height: composition.height },
    conformParams,
  );

  let extractedFrame = recallVideoFrame(src, sourceFrame, context.session);
  if (!extractedFrame) {
    if (context.session.disableLocalVideoDecode) {
      throw createError(ErrorCode.CC4001, { frame: sourceFrame, source: src, reason: "Missing video frame in worker cache; shared decode service must provide all required frames" });
    }
    let decoded: ExtractedFrame[] | null;
    try {
      decoded = await extractFramesInMemory(
        src,
        sourceFrame,
        1,
        { width: metadata.width, height: metadata.height },
        metadata.fps,
      );
    // Note: handled: default value used when optional input is unreadable
    } catch {
      decoded = null;
    }
    const first = decoded && decoded.length > 0 ? decoded[0] : undefined;
    if (first) {
      rememberVideoFrame(src, sourceFrame, first, context.session);
      extractedFrame = first;
    } else {
      extractedFrame = latestVideoFrame(src, context.session);
      if (!extractedFrame) {
        throw new Error(`Failed to decode frame ${sourceFrame} of "${src}".`);
      }
    }
  }

  const { buffer, width: srcWidth, height: srcHeight } = extractedFrame;
  const poolKey = `${srcWidth}x${srcHeight}`;
  const byteSize = srcWidth * srcHeight * 4;
  const rgbaBuf = getRgbaBuffer(poolKey, byteSize, context.session);
  const u8 = buffer as unknown as Uint8Array;
  rgbaBuf.set(u8);

  const frameCanvas = getVideoFrameCanvas(srcWidth, srcHeight, context.session);
  const frameCtx = frameCanvas.getContext("2d");
  const imgData = context.session.getImageData(frameCtx, srcWidth, srcHeight);
  imgData.data.set(rgbaBuf);
  frameCtx.putImageData(imgData, 0, 0);
  return { canvas: frameCanvas, width: srcWidth, height: srcHeight };
}
