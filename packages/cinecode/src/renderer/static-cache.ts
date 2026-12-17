import { createHash } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { stat } from "node:fs/promises";
import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import { canonicalPath } from "../loader/resolve-specifier.js";
import type { Composition, VisualClip } from "../core/types/index.js";
import { serializeStable } from "../core/clips/serialize.js";
import { LruCache } from "../shared/lru-cache.js";
import { resolveEffectParams } from "../core/keyframes/engine.js";
import { resolveFrameCamera2D } from "./camera-2d.js";
import { intersectBounds, measureClipBounds } from "./bounds/index.js";
import type { Bounds } from "./bounds/types.js";
import { drawClip } from "./clip-dispatch.js";
import { isEffectActive } from "./clip-effects.js";
import { createCanvas, createContext, type CompositeClipRect } from "./composite/engine.js";
import type { RenderContext } from "./engine-types.js";
import type { PlannedClip } from "./plan.js";
import { hasSubtitleTracks } from "./shapes-render.js";
import { getFontRegistryVersion } from "./text/fonts.js";
import {
  STATIC_SAFE_EFFECTS,
  buildTemporalSubKey,
  isClipTreeStaticSafe,
  resolveQuantizedClipLocalFrame,
} from "./cache-policy.js";

export interface StaticLayerEntry {
  readonly canvas: Canvas;
  readonly bounds: Bounds;
}

export function isClipStatic(clip: VisualClip, context: RenderContext): boolean {
  return isClipTreeStaticSafe(clip, context, false, 0);
}

function omitRecordKeys(source: Record<string, unknown>, omitted: ReadonlySet<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (!omitted.has(key)) out[key] = value;
  }
  return out;
}

const STATIC_LAYER_OMIT = new Set(["start", "duration", "end", "id", "name", "opacity", "effects"]);
const STATIC_FRAME_OMIT = new Set(["start", "duration", "end", "effects", "keyframes", "transitionIn", "transitionOut"]);

const dynamicDigestCache = new LruCache<string, { readonly mtimeMs: number; readonly size: number; readonly digest: string }>({
  maxEntries: 512,
});
const sessionInflightHashes = new WeakMap<object, Map<string, Promise<string>>>();
const globalInflightHashes = new Map<string, Promise<string>>();

function resolveStaticAssetSource(clip: VisualClip): string | null {
  const src = (clip as { src?: unknown }).src;
  return typeof src === "string" && src.length > 0 ? src : null;
}

function getSessionInflightMap(context?: RenderContext): Map<string, Promise<string>> {
  const key = context?.session as unknown as object | undefined;
  if (!key) return globalInflightHashes;
  let map = sessionInflightHashes.get(key);
  if (!map) {
    map = new Map();
    sessionInflightHashes.set(key, map);
  }
  return map;
}

function hashFileStreamingSha256(src: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(src, { highWaterMark: 256 * 1024 });
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

/** Ensures an async stat-cached (or streaming SHA-256 when `strictAssetHash` is set) asset digest without blocking `readFileSync`. */
export async function ensureStaticCacheAsset(
  clip: VisualClip,
  context?: RenderContext,
  strictAssetHash = false,
): Promise<string> {
  const src = resolveStaticAssetSource(clip);
  if (!src) return "";
  const precomputed = context?.session.assetDigests;
  const canonical = canonicalPath(src);
  const preHit = precomputed?.get(src) ?? precomputed?.get(canonical);
  if (preHit !== undefined) return preHit;
  if (src.startsWith("data:") || src.startsWith("http://") || src.startsWith("https://")) {
    return createHash("sha1").update(src).digest("hex");
  }

  const inflight = getSessionInflightMap(context);
  const inflightKey = `${strictAssetHash ? "strict" : "stat"}:${canonical}`;
  const active = inflight.get(inflightKey);
  if (active) return active;

  const task = (async (): Promise<string> => {
    try {
      const info = await stat(src);
      const cached = dynamicDigestCache.get(canonical);
      if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) {
        if (!strictAssetHash || !cached.digest.startsWith("stat:")) return cached.digest;
      }
      const digest = strictAssetHash
        ? await hashFileStreamingSha256(src)
        : `stat:${info.size}:${Math.trunc(info.mtimeMs)}`;
      dynamicDigestCache.set(canonical, { mtimeMs: info.mtimeMs, size: info.size, digest });
      return digest;
    } catch { // Note: handled: unreadable local asset falls back to path marker
      return existsSync(src) ? `unreadable:${src}` : `missing:${src}`;
    } finally {
      inflight.delete(inflightKey);
    }
  })();

  inflight.set(inflightKey, task);
  return task;
}

/** Computes a non-blocking asset fingerprint from precomputed digests or `(size, mtimeMs)` stat metadata. */
export function computeAssetHash(clip: VisualClip, context?: RenderContext): string {
  const src = resolveStaticAssetSource(clip);
  if (!src) return "";
  const precomputed = context?.session.assetDigests;
  const canonical = canonicalPath(src);
  const hit = precomputed?.get(src) ?? precomputed?.get(canonical);
  if (hit !== undefined) return hit;

  if (src.startsWith("data:") || src.startsWith("http://") || src.startsWith("https://")) {
    return createHash("sha1").update(src).digest("hex");
  }
  if (!existsSync(src)) return `missing:${src}`;
  try {
    const info = statSync(src);
    const dynamicHit = dynamicDigestCache.get(canonical);
    if (dynamicHit && dynamicHit.mtimeMs === info.mtimeMs && dynamicHit.size === info.size) {
      return dynamicHit.digest;
    }
    const digest = `stat:${info.size}:${Math.trunc(info.mtimeMs)}`;
    dynamicDigestCache.set(canonical, { mtimeMs: info.mtimeMs, size: info.size, digest });
    return digest;
  } catch { // Note: handled: unreadable local asset falls back to path marker
    return `unreadable:${src}`;
  }
}

export function buildStaticLayerKey(
  clip: VisualClip,
  bounds: Bounds,
  context: RenderContext,
): string {
  const contentProps = omitRecordKeys(clip as unknown as Record<string, unknown>, STATIC_LAYER_OMIT);
  const temporal = buildTemporalSubKey(clip, context);

  const activeEffects = (clip.effects ?? [])
    .filter((effect) => isEffectActive(effect, context))
    .map((effect) => ({ name: effect.name, params: effect.params ?? {} }));

  const payload = serializeStable({
    clip: contentProps,
    ...(temporal ? { temporal } : {}),
    activeEffects,
    fontVersion: getFontRegistryVersion(),
    assetHash: computeAssetHash(clip, context),
    scale: `${context.width}x${context.height}`,
    resolutionScale: context.resolutionScale ?? 1,
    seed: context.seed,
    precision: context.precision ?? "standard",
    dither: context.dither ?? "auto",
    bitDepth: context.bitDepth ?? 8,
    bounds,
  });

  return createHash("sha1").update(payload).digest("hex");
}

export function padBounds1px(bounds: Bounds, maxWidth: number, maxHeight: number): Bounds {
  const bx = Math.max(0, bounds.x - 1);
  const by = Math.max(0, bounds.y - 1);
  return {
    x: bx,
    y: by,
    width: Math.min(maxWidth - bx, bounds.width + (bounds.x - bx) + 1),
    height: Math.min(maxHeight - by, bounds.height + (bounds.y - by) + 1),
  };
}

export async function renderStaticDirectClip(
  targetCtx: SKRSContext2D,
  activeClip: VisualClip,
  opacity: number,
  context: RenderContext,
  seed: number,
  compositeClip: CompositeClipRect | null,
): Promise<boolean> {
  if (context.planner === "legacy" || context.cache?.staticLayers === false) return false;
  if (!isClipStatic(activeClip, context)) return false;

  const { width, height } = context.composition;
  const bounds = measureClipBounds(activeClip, {
    width,
    height,
    frame: context.frame,
    time: context.time,
    session: context.session,
    composition: context.composition,
    componentRegistry: context.componentRegistry,
  });
  if (bounds === null) return false;
  if (bounds.width <= 0 || bounds.height <= 0) return true;

  const paddedBounds = padBounds1px(bounds, width, height);
  const clipped = compositeClip ? intersectBounds(paddedBounds, compositeClip) : paddedBounds;
  if (!clipped || clipped.width <= 0 || clipped.height <= 0) return true;

  await ensureStaticCacheAsset(activeClip, context);
  const key = buildStaticLayerKey(activeClip, paddedBounds, context);
  let cached = context.session.staticLayerCache.get(key);
  if (!cached) {
    const canvas = createCanvas(paddedBounds.width, paddedBounds.height);
    const ctx = createContext(canvas);
    ctx.save();
    ctx.translate(-paddedBounds.x, -paddedBounds.y);
    await drawClip(ctx, activeClip, context, seed, "layer");
    ctx.restore();
    cached = { canvas, bounds: paddedBounds };
    context.session.staticLayerCache.set(key, cached);
  }

  targetCtx.save();
  targetCtx.beginPath();
  targetCtx.rect(clipped.x, clipped.y, clipped.width, clipped.height);
  targetCtx.clip();
  if (opacity < 1) targetCtx.globalAlpha = opacity;
  targetCtx.drawImage(
    cached.canvas,
    0,
    0,
    cached.bounds.width,
    cached.bounds.height,
    cached.bounds.x,
    cached.bounds.y,
    cached.bounds.width,
    cached.bounds.height,
  );
  targetCtx.restore();
  return true;
}

export function computeFrameSignature(
  composition: Composition,
  planned: readonly PlannedClip[],
  context: RenderContext,
  seed: number,
): string | null {
  if (composition.skybox !== undefined) return null;
  if (hasSubtitleTracks(composition)) return null;

  const postEffects = composition.postProcessing?.previewMode === true
    ? []
    : (composition.postProcessing?.effects ?? []).filter((e) => e.enabled !== false);
  for (const effect of postEffects) {
    if (!STATIC_SAFE_EFFECTS.has(effect.name)) return null;
    if (effect.name === "film-border" && effect.params?.mode === "vhs") return null;
  }

  const clipEntries: unknown[] = [];
  for (const item of planned) {
    if (item.reason === "transition" || item.providesUnderlying || item.motionBlurSamples > 1) return null;
    const clip = item.activeClip;
    if (!isClipTreeStaticSafe(clip, context, false, 0)) return null;
    const localFrame = resolveQuantizedClipLocalFrame(clip, context, item.track);
    const resolvedProps = omitRecordKeys(clip as unknown as Record<string, unknown>, STATIC_FRAME_OMIT);
    const temporal = buildTemporalSubKey(clip, context, item.track);
    const activeEffects = (clip.effects ?? [])
      .filter((e) => isEffectActive(e, context))
      .map((e) => ({
        name: e.name,
        params: resolveEffectParams(e.params, e.keyframes, localFrame, composition.fps),
      }));
    clipEntries.push({
      trackIndex: item.trackIndex,
      opacity: item.opacity,
      blend: item.track?.blendMode ?? item.track?.blend,
      props: resolvedProps,
      ...(temporal ? { temporal } : {}),
      activeEffects,
      assetHash: computeAssetHash(clip, context),
    });
  }

  const payload = serializeStable({
    width: context.width,
    height: context.height,
    resolutionScale: context.resolutionScale ?? 1,
    fps: composition.fps,
    background: context.background,
    flatten: context.flatten,
    precision: context.precision ?? "standard",
    dither: context.dither ?? "auto",
    bitDepth: context.bitDepth ?? 8,
    seed,
    cameraKey: resolveFrameCamera2D(composition, context.frame, seed, context.conversion)?.key ?? null,
    fontVersion: getFontRegistryVersion(),
    postEffects: postEffects.map((e) => ({
      name: e.name,
      params: resolveEffectParams(e.params, e.keyframes, context.frame, composition.fps),
    })),
    clips: clipEntries,
  });
  return createHash("sha1").update(payload).digest("hex");
}

export function tryReuseFrameSurface(
  session: RenderContext["session"],
  composition: Composition,
  frame: number,
  targetCanvas: Canvas,
  frameSignature: string | null,
  rects: readonly import("./layout/engine.js").Rect[],
  time: number,
): { canvas: Canvas; frame: number; time: number; reused: true } | null {
  if (
    frameSignature !== null &&
    session.lastFrameSignature === frameSignature &&
    session.lastFrameSurface !== null &&
    session.lastFrameSurface.composition === (composition as unknown as object) &&
    session.lastFrameSurface.canvas === targetCanvas &&
    session.lastFrameSurface.frame === frame - 1
  ) {
    session.lastFrameSurface = { composition: composition as unknown as object, frame, rects, canvas: targetCanvas };
    return { canvas: targetCanvas, frame, time, reused: true };
  }
  return null;
}
