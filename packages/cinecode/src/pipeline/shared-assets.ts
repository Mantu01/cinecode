import { readFile } from "node:fs/promises";
import { Canvas, loadImage } from "@napi-rs/canvas";
import type { Clip, Composition, VisualClip } from "../core/types/index.js";
import type { SharedDecodeService } from "../media/decode-service.js";
import { resolveProjectReadPath } from "../media/paths.js";
import { preloadLut, getPreloadedLut, storePreloadedLut } from "../effects/lut.js";
import { rememberImageRgba, hasImageCached } from "../renderer/video-cache.js";
import { hasSvgCached, storePreloadedSvg } from "../renderer/clip-visual.js";
import type { RenderSession } from "../renderer/session.js";
import type { CacheItem, CacheResponse } from "./cache-channel.js";

function collectEffectLutKeys(
  effects: readonly { readonly name?: string; readonly params?: Readonly<Record<string, unknown>> }[] | undefined,
  keys: Set<string>,
): void {
  if (!effects) return;
  for (const effect of effects) {
    if (effect.name !== "lut") continue;
    const params = effect.params as { file?: unknown; path?: unknown } | undefined;
    const path = typeof params?.path === "string" && params.path.length > 0
      ? params.path
      : typeof params?.file === "string" && params.file.length > 0
        ? params.file
        : undefined;
    if (path && !getPreloadedLut(path)) keys.add(`lut:${path}`);
  }
}

function collectClipSharedAssetKeys(clip: Clip, session: RenderSession, keys: Set<string>): void {
  if (clip.type === "audio" || clip.type === "sound" || clip.type === "tts") return;
  const v = clip as VisualClip;
  collectEffectLutKeys(v.effects, keys);
  if (v.type === "image" || v.type === "chromakey" || v.type === "meshwarp") {
    const src = (v as { src?: unknown }).src;
    if (typeof src === "string" && src.length > 0 && !hasImageCached(src, session)) {
      keys.add(`image:${src}`);
    }
  } else if (v.type === "svg") {
    const src = (v as { src?: unknown }).src;
    if (typeof src === "string" && src.length > 0 && !hasSvgCached(src)) {
      keys.add(`svg:${src}`);
    }
  } else if (v.type === "group") {
    for (const child of v.children) collectClipSharedAssetKeys(child as Clip, session, keys);
  } else if (v.type === "scene" && v.timeline?.tracks) {
    for (const t of v.timeline.tracks) {
      for (const c of t.clips) collectClipSharedAssetKeys(c as Clip, session, keys);
    }
  }
}

/** Collects missing `image:`, `svg:`, and `lut:` keys needed by a worker for a chunk. */
export function collectMissingSharedAssetKeys(composition: Composition, session: RenderSession): string[] {
  const keys = new Set<string>();
  for (const track of composition.rootTimeline.tracks) {
    if (track.kind === "audio" || track.kind === "subtitle" || track.kind === "folder") continue;
    for (const clip of track.clips) collectClipSharedAssetKeys(clip as Clip, session, keys);
  }
  collectEffectLutKeys(composition.postProcessing?.effects, keys);
  return [...keys];
}

/** Applies a coordinator-provided `CacheItem` into the local worker caches. */
export function applySharedAssetResponse(key: string, response: CacheResponse, session: RenderSession): boolean {
  if (!response.hit || !response.data) return false;
  if (key.startsWith("image:") && response.width !== undefined && response.height !== undefined) {
    rememberImageRgba(key.slice("image:".length), response.data, response.width, response.height, session);
    return true;
  }
  if (key.startsWith("svg:")) {
    storePreloadedSvg(key.slice("svg:".length), response.data.toString("utf8"));
    return true;
  }
  if (key.startsWith("lut:") && response.meta) {
    try {
      const meta = JSON.parse(response.meta) as {
        readonly title?: string;
        readonly type: "1d" | "3d";
        readonly size: number;
        readonly domainMin: readonly [number, number, number];
        readonly domainMax: readonly [number, number, number];
      };
      const raw = response.data;
      const copy = Buffer.from(raw.subarray(0, raw.byteLength));
      const data = new Float32Array(copy.buffer, copy.byteOffset, copy.byteLength / 4);
      storePreloadedLut(key.slice("lut:".length), { ...meta, data });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

/** Creates a deduplicated coordinator-side cache provider shared across all render workers. */
export function createCoordinatorAssetProvider(
  decodeService: SharedDecodeService,
  roots?: { readonly rootDir?: string; readonly mediaDir?: string },
): {
  single: (request: { key: string }) => Promise<CacheItem | undefined>;
  batch: (keys: readonly string[]) => Promise<Map<string, CacheItem>>;
} {
  const inflightAssets = new Map<string, Promise<CacheItem | undefined>>();

  const loadStaticAsset = (key: string): Promise<CacheItem | undefined> => {
    const cached = inflightAssets.get(key);
    if (cached) return cached;

    const safePath = (src: string): string => {
      if (!roots?.rootDir || /^https?:\/\/|^data:/i.test(src)) return src;
      return resolveProjectReadPath(src, roots.rootDir, { mediaDir: roots.mediaDir });
    };

    let promise: Promise<CacheItem | undefined>;
    if (key.startsWith("image:")) {
      const src = key.slice("image:".length);
      promise = (async (): Promise<CacheItem | undefined> => {
        const img = await loadImage(safePath(src));
        const canvas = new Canvas(img.width, img.height);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
        const data = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
        return { data, width: img.width, height: img.height, format: "rgba" };
      })().catch(() => {
        inflightAssets.delete(key);
        return undefined;
      });
    } else if (key.startsWith("svg:")) {
      const src = key.slice("svg:".length);
      promise = (async (): Promise<CacheItem | undefined> => {
        const text = await readFile(safePath(src), "utf8");
        return { data: Buffer.from(text, "utf8") };
      })().catch(() => {
        inflightAssets.delete(key);
        return undefined;
      });
    } else if (key.startsWith("lut:")) {
      const src = key.slice("lut:".length);
      promise = (async (): Promise<CacheItem | undefined> => {
        const lut = await preloadLut(safePath(src));
        return {
          data: Buffer.from(lut.data.buffer, lut.data.byteOffset, lut.data.byteLength),
          meta: JSON.stringify({
            title: lut.title,
            type: lut.type,
            size: lut.size,
            domainMin: lut.domainMin,
            domainMax: lut.domainMax,
          }),
        };
      })().catch(() => {
        inflightAssets.delete(key);
        return undefined;
      });
    } else {
      return Promise.resolve(undefined);
    }

    inflightAssets.set(key, promise);
    return promise;
  };

  const single = async (request: { key: string }): Promise<CacheItem | undefined> => {
    if (request.key.startsWith("video:")) {
      const at = request.key.lastIndexOf("@");
      const src = request.key.slice("video:".length, at);
      const sourceFrame = Number(request.key.slice(at + 1));
      if (!Number.isFinite(sourceFrame)) return undefined;
      const frame = await decodeService.requestFrame(src, sourceFrame);
      return { data: frame.buffer, width: frame.width, height: frame.height, format: frame.format };
    }
    return loadStaticAsset(request.key);
  };

  const batch = async (keys: readonly string[]): Promise<Map<string, CacheItem>> => {
    const results = new Map<string, CacheItem>();
    const byVideoSrc = new Map<string, number[]>();
    const staticKeys: string[] = [];

    for (const key of keys) {
      if (key.startsWith("video:")) {
        const at = key.lastIndexOf("@");
        const src = key.slice("video:".length, at);
        const sourceFrame = Number(key.slice(at + 1));
        if (!Number.isFinite(sourceFrame)) continue;
        const list = byVideoSrc.get(src) ?? [];
        list.push(sourceFrame);
        byVideoSrc.set(src, list);
      } else {
        staticKeys.push(key);
      }
    }

    for (const [src, frameIndices] of byVideoSrc.entries()) {
      const decodedMap = await decodeService.requestFrames(src, frameIndices);
      for (const [frameIdx, decoded] of decodedMap.entries()) {
        results.set(`video:${src}@${frameIdx}`, {
          data: decoded.buffer,
          width: decoded.width,
          height: decoded.height,
          format: decoded.format,
        });
      }
    }

    await Promise.all(
      staticKeys.map(async (key) => {
        const item = await loadStaticAsset(key);
        if (item) results.set(key, item);
      }),
    );

    return results;
  };

  return { single, batch };
}
