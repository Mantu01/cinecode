import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import { canonicalPath } from "../loader/resolve-specifier.js";
import type { Composition, VisualClip } from "../core/types/index.js";
import { serializeStable } from "../core/clips/serialize.js";
import { intersectBounds, measureClipBounds } from "./bounds/index.js";
import type { Bounds } from "./bounds/types.js";
import { drawClip } from "./clip-dispatch.js";
import { isEffectActive } from "./clip-effects.js";
import { createCanvas, createContext, type CompositeClipRect } from "./composite/engine.js";
import type { RenderContext } from "./engine-types.js";
import type { PlannedClip } from "./render-plan.js";
import { hasSubtitleTracks } from "./shapes-render.js";
import { getFontRegistryVersion } from "./text/fonts.js";

export interface StaticLayerEntry {
  readonly canvas: Canvas;
  readonly bounds: Bounds;
}

const NON_STATIC_CLIP_TYPES = new Set([
  "video",
  "noise",
  "particle",
  "audioVisualizer",
  "model3d",
  "multiCamera",
  "scene",
  "group",
  "subtitle",
  "dataViz",
  "meshwarp",
  "text3d",
  "canvas",
]);

const STATIC_SAFE_EFFECTS = new Set([
  "box-blur",
  "gaussian-blur",
  "neon-glow",
  "bloom",
  "vignette",
  "color-grading",
  "sharpen",
  "denoise",
  "chromatic-aberration",
  "depth-of-field",
  "lut",
  "rgb-curves",
  "chroma-key",
  "film-border",
]);

export function isClipStatic(clip: VisualClip, context: RenderContext): boolean {
  if (NON_STATIC_CLIP_TYPES.has(clip.type)) return false;
  if (clip.transitionIn || clip.transitionOut) return false;
  if (clip.matte !== undefined) return false;
  if (clip.keyframes && Object.keys(clip.keyframes).length > 0) return false;

  if (clip.type === "text") {
    const textClip = clip as VisualClip & {
      characterAccess?: boolean;
      wordAccess?: boolean;
      lineAccess?: boolean;
    };
    if (textClip.characterAccess || textClip.wordAccess || textClip.lineAccess) {
      return false;
    }
  }

  if (clip.effects && clip.effects.length > 0) {
    for (const effect of clip.effects) {
      if (!isEffectActive(effect, context)) continue;
      if (!STATIC_SAFE_EFFECTS.has(effect.name)) return false;
      if (effect.name === "film-border" && effect.params?.mode === "vhs") return false;
    }
  }

  return true;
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

const dynamicDigestCache = new Map<string, { readonly mtimeMs: number; readonly size: number; readonly digest: string }>();

function computeAssetHash(clip: VisualClip, context?: RenderContext): string {
  const src = (clip as { src?: unknown }).src;
  if (typeof src !== "string" || src.length === 0) return "";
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
    const bytes = readFileSync(src);
    const digest = createHash("sha1").update(bytes).digest("hex");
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

  const activeEffects = (clip.effects ?? [])
    .filter((effect) => isEffectActive(effect, context))
    .map((effect) => ({ name: effect.name, params: effect.params ?? {} }));

  const payload = serializeStable({
    clip: contentProps,
    activeEffects,
    fontVersion: getFontRegistryVersion(),
    assetHash: computeAssetHash(clip, context),
    scale: `${context.width}x${context.height}`,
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
  });
  if (bounds === null) return false;
  if (bounds.width <= 0 || bounds.height <= 0) return true;

  const paddedBounds = padBounds1px(bounds, width, height);
  const clipRect = compositeClip ? intersectBounds(paddedBounds, compositeClip) : paddedBounds;
  if (!clipRect || clipRect.width <= 0 || clipRect.height <= 0) return true;

  const key = buildStaticLayerKey(activeClip, paddedBounds, context);
  let cached = context.session.staticLayerCache.get(key);
  if (!cached) {
    const canvas = createCanvas(paddedBounds.width, paddedBounds.height);
    const ctx = createContext(canvas);
    ctx.save();
    ctx.translate(-paddedBounds.x, -paddedBounds.y);
    await drawClip(ctx, activeClip, context, seed);
    ctx.restore();
    cached = { canvas, bounds: paddedBounds };
    context.session.staticLayerCache.set(key, cached);
  }

  targetCtx.save();
  targetCtx.beginPath();
  targetCtx.rect(clipRect.x, clipRect.y, clipRect.width, clipRect.height);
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
    if (NON_STATIC_CLIP_TYPES.has(clip.type)) return null;
    if (clip.type === "text") {
      const textClip = clip as VisualClip & {
        characterAccess?: boolean;
        wordAccess?: boolean;
        lineAccess?: boolean;
      };
      if (textClip.characterAccess || textClip.wordAccess || textClip.lineAccess) return null;
    }
    if (clip.effects && clip.effects.length > 0) {
      for (const effect of clip.effects) {
        if (!isEffectActive(effect, context)) continue;
        if (!STATIC_SAFE_EFFECTS.has(effect.name)) return null;
        if (effect.name === "film-border" && effect.params?.mode === "vhs") return null;
      }
    }
    const resolvedProps = omitRecordKeys(clip as unknown as Record<string, unknown>, STATIC_FRAME_OMIT);
    const activeEffects = (clip.effects ?? [])
      .filter((e) => isEffectActive(e, context))
      .map((e) => ({ name: e.name, params: e.params ?? {} }));
    clipEntries.push({
      trackIndex: item.trackIndex,
      opacity: item.opacity,
      blend: item.track?.blend,
      props: resolvedProps,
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
    fontVersion: getFontRegistryVersion(),
    postEffects: postEffects.map((e) => ({ name: e.name, params: e.params ?? {} })),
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
