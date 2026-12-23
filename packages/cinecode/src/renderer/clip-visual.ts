import { readFileSync, statSync } from "node:fs";
import type { SKRSContext2D } from "@napi-rs/canvas";
import type { VisualClip, SvgClip } from "../core/types/index.js";
import type { Rect, ShapeDrawParams } from "./shapes/index.js";
import { createDefaultTransform, applyTransform } from "./shapes/index.js";
import { createError, ErrorCode } from "../errors/index.js";
import { parseSvgSource } from "../formats/svg-parser.js";
import { drawSvg } from "../formats/svg-renderer.js";
import type { SvgElement } from "../formats/svg-types.js";
import type { RenderContext } from "./engine-types.js";
import { loadCachedImage, extractVideoFrameCanvas } from "./video-cache.js";
import { LruCache } from "../shared/lru-cache.js";
import { fitRect, type RectFitMode } from "../shared/math2d.js";

const MAX_SVG_CACHE = 64;
const svgCache = new LruCache<string, { readonly element: SvgElement; readonly signature?: string }>({
  maxEntries: MAX_SVG_CACHE,
});

export function hasSvgCached(src: string): boolean {
  return svgCache.has(src);
}

export function storePreloadedSvg(src: string, source: string): SvgElement {
  const element = parseSvgSource(source, src);
  svgCache.set(src, { element });
  return element;
}

export function clearSvgSourceCache(): void {
  svgCache.clear();
}

function clipRoundedRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.clip();
}

export async function drawImageClip(
  ctx: SKRSContext2D,
  clip: VisualClip & {
    src: string;
    fit?: string;
    crop?: { x: number; y: number; width: number; height: number };
    flipped?: boolean;
    roundedCorners?: number;
  },
  bounds: Rect,
  params: ShapeDrawParams,
  context: RenderContext,
): Promise<void> {
  const imgCanvas = await loadCachedImage(clip.src, context.session);
  const imgWidth = imgCanvas.width;
  const imgHeight = imgCanvas.height;

  let sx = 0,
    sy = 0,
    sw = imgWidth,
    sh = imgHeight;
  if (clip.crop) {
    sx = clip.crop.x;
    sy = clip.crop.y;
    sw = clip.crop.width;
    sh = clip.crop.height;
  }

  const { x: dx, y: dy, width: dw, height: dh } = fitRect(sw, sh, bounds.width, bounds.height, (clip.fit ?? "cover") as RectFitMode);

  ctx.save();
  if (params.transform)
    applyTransform(
      ctx,
      { ...createDefaultTransform(), ...params.transform },
      bounds.width,
      bounds.height,
    );
  if (clip.flipped) {
    ctx.translate(bounds.width, 0);
    ctx.scale(-1, 1);
  }
  if (clip.roundedCorners && clip.roundedCorners > 0) {
    clipRoundedRect(ctx, dx, dy, dw, dh, clip.roundedCorners);
  }
  ctx.drawImage(imgCanvas, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.restore();
}

export async function drawVideoClip(
  ctx: SKRSContext2D,
  clip: VisualClip & {
    src: string;
    fit?: string;
    crop?: { x: number; y: number; width: number; height: number };
    roundedCorners?: number;
  },
  bounds: Rect,
  params: ShapeDrawParams,
  context: RenderContext,
): Promise<void> {
  const src = clip.src;
  if (!context.session.mediaCache) {
    throw createError(ErrorCode.CC4010, {
      frame: context.frame,
      reason: `Video clip "${src}" requires a media cache — call setMediaCacheForRenderer() before rendering.`,
    });
  }

  const extracted = await extractVideoFrameCanvas(
    src,
    context,
    clip as VisualClip & import("../core/types/clips.js").MediaProps,
  );
  const frameCanvas = extracted.canvas;

  let sx = 0,
    sy = 0,
    sw = extracted.width,
    sh = extracted.height;
  if (clip.crop) {
    sx = clip.crop.x;
    sy = clip.crop.y;
    sw = clip.crop.width;
    sh = clip.crop.height;
  }

  const { x: dx, y: dy, width: dw, height: dh } = fitRect(sw, sh, bounds.width, bounds.height, (clip.fit ?? "cover") as RectFitMode);

  ctx.save();
  if (params.transform)
    applyTransform(
      ctx,
      { ...createDefaultTransform(), ...params.transform },
      bounds.width,
      bounds.height,
    );
  const bw = bounds.width;
  const bh = bounds.height;
  if (clip.roundedCorners && clip.roundedCorners > 0) {
    clipRoundedRect(ctx, 0, 0, bw, bh, clip.roundedCorners);
  } else {
    ctx.beginPath();
    ctx.rect(0, 0, bw, bh);
    ctx.clip();
  }
  ctx.drawImage(frameCanvas, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.restore();
}

export async function drawSvgClip(
  ctx: SKRSContext2D,
  clip: SvgClip,
  bounds: Rect,
  params: ShapeDrawParams,
): Promise<void> {
  let element: SvgElement;
  if (clip.content !== undefined) {
    element = parseSvgSource(clip.content, clip.src ?? clip.name ?? "SVG source");
  } else if (clip.src !== undefined) {
    try {
      const info = statSync(clip.src);
      const signature = `${info.mtimeMs}:${info.size}`;
      const cached = svgCache.get(clip.src);
      if (cached && (cached.signature === signature || cached.signature === undefined)) {
        element = cached.element;
      } else {
        const source = readFileSync(clip.src, "utf8");
        element = parseSvgSource(source, clip.src);
        svgCache.set(clip.src, { element, signature });
      }
    } catch (error) {
      const cached = svgCache.get(clip.src);
      if (cached && cached.signature === undefined) {
        element = cached.element;
      } else {
        throw createError(ErrorCode.CC2003, {
          path: clip.src,
          reason: error instanceof Error ? error.message : String(error),
        }, {
          location: { clip: clip.name ?? "svg" },
          fixHint: "Check the SVG path resolves inside the media root.",
        });
      }
    }
  } else {
    throw createError(ErrorCode.CC3007, {
      kind: "SVG clip property",
      id: clip.name ?? "unnamed",
      available: "content or src",
    }, { fixHint: "Set either `content` (inline SVG) or `src` (SVG file) on the clip." });
  }
  drawSvg(
    ctx,
    element,
    bounds,
    { ...createDefaultTransform(), ...params.transform },
    params.opacity ?? 1,
  );
}
