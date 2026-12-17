import { Canvas } from "@napi-rs/canvas";
import type { SKRSContext2D } from "@napi-rs/canvas";
import { svgSegments } from "../../core/geometry/path-morph.js";
import { fitRect as fitRectShared, type RectFitMode } from "../../shared/math2d.js";
import type { ChromaKeyClip, ImageClip, ShapeClip, SolidClip, SvgClip, TextClip, VideoClip } from "../../core/types/index.js";
import { getFallbackSession } from "../session.js";
import { prepareText, type TextStyle } from "../text/engine.js";
import { resolveTextLang } from "../text/utils.js";
import { MITER_LIMIT, strokeMargin, ZERO_MARGIN, type Bounds, type BoundsContext, type ContentBox } from "./types.js";

interface Size {
  readonly width: number;
  readonly height: number;
}

function drawSize(clip: { width?: number; height?: number }, context: BoundsContext): Size {
  if (clip.width !== undefined && clip.height !== undefined) {
    return { width: clip.width, height: clip.height };
  }
  return { width: context.width, height: context.height };
}

function contentBox(bounds: Bounds, anchor: Size): ContentBox {
  return {
    bounds,
    anchorWidth: anchor.width,
    anchorHeight: anchor.height,
    drawWidth: anchor.width,
    drawHeight: anchor.height,
    margin: ZERO_MARGIN,
  };
}

/** Mirrors the draw path's fit math so cover overflow is included. */
function fitRect(
  bounds: Size,
  source: Size,
  fit: string,
): { dx: number; dy: number; dw: number; dh: number } {
  const mode: RectFitMode = fit === "contain" || fit === "cover" || fit === "fill" || fit === "none" || fit === "scale-down" ? fit : "fill";
  const r = fitRectShared(source.width, source.height, bounds.width, bounds.height, mode);
  return { dx: r.x, dy: r.y, dw: r.width, dh: r.height };
}

export function measureImageClip(
  clip: ImageClip,
  context: BoundsContext,
): ContentBox | null {
  const session = context.session ?? getFallbackSession();
  const natural = session.imageCache.get(clip.src);
  if (!natural) return null;
  const anchor = drawSize(clip, context);
  const source = {
    width: clip.crop?.width ?? natural.width,
    height: clip.crop?.height ?? natural.height,
  };
  if (source.width <= 0 || source.height <= 0) return null;
  const rect = fitRect(anchor, source, clip.fit ?? "cover");
  if (clip.flipped) {
    rect.dx = anchor.width - (rect.dx + rect.dw);
  }
  // Note: rounded corners follow the fitted image rect, not the clip box
  return contentBox({ x: rect.dx, y: rect.dy, width: rect.dw, height: rect.dh }, anchor);
}

/** Video natural size is async metadata; without it the box is unknown. */
export function measureVideoClip(
  _clip: VideoClip,
  _context: BoundsContext,
): ContentBox | null {
  return null;
}

export function measureSvgClip(clip: SvgClip, context: BoundsContext): ContentBox {
  const anchor = drawSize(clip, context);
  return contentBox({ x: 0, y: 0, ...anchor }, anchor);
}

/** Chroma-key drawing is clipped to its box, so the box is exact regardless of fit. */
export function measureChromaKeyClip(
  clip: ChromaKeyClip,
  context: BoundsContext,
): ContentBox {
  const anchor = drawSize(clip, context);
  return contentBox({ x: 0, y: 0, ...anchor }, anchor);
}

function frameBox(context: BoundsContext): Bounds {
  return { x: 0, y: 0, width: context.width, height: context.height };
}

function pointsBox(points: readonly { readonly x: number; readonly y: number }[]): Bounds | null {
  if (points.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function pathBox(path: NonNullable<ShapeClip["path"]>): Bounds | null {
  // Note: arc radius is not part of the core path type, so arcs make the box unknown
  if (path.some((segment) => segment.command === "arc")) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const segment of path) {
    for (const point of segment.points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** A solid or sized shape draws its own box; an unsized one fills the frame. */
export function measureShapeClip(
  clip: SolidClip | ShapeClip,
  context: BoundsContext,
): ContentBox | null {
  let bounds: Bounds;
  if (clip.type === "shape" && clip.shapeType === "polygon" && clip.points) {
    bounds = pointsBox(clip.points) ?? frameBox(context);
  } else if (clip.type === "shape" && clip.shapeType === "path" && (clip.path || clip.d)) {
    const segs = clip.path ?? svgSegments(clip.d!);
    bounds = pathBox(segs) ?? frameBox(context);
  } else if (clip.width !== undefined && clip.height !== undefined) {
    bounds = { x: 0, y: 0, width: clip.width, height: clip.height };
  } else {
    bounds = frameBox(context);
  }
  // Note: drawLine passes only the line length as its transform anchor height
  const anchorHeight = clip.type === "shape" && clip.shapeType === "line" ? 1 : bounds.height;
  // Note: open polygons and paths can form arbitrarily sharp miter joins
  const openJoints = clip.type === "shape" && (clip.shapeType === "polygon" || clip.shapeType === "path");
  const stroke = clip.type === "shape" ? strokeMargin(clip.stroke, openJoints ? MITER_LIMIT : undefined) : ZERO_MARGIN;
  return {
    bounds,
    anchorWidth: bounds.width,
    anchorHeight,
    drawWidth: bounds.width,
    drawHeight: bounds.height,
    margin: stroke,
  };
}

let measureCtx: SKRSContext2D | null = null;
function context(): SKRSContext2D {
  if (!measureCtx) measureCtx = new Canvas(1, 1).getContext("2d");
  return measureCtx;
}

function textStyle(clip: TextClip, compositionLang?: string): TextStyle {
  const autoWidth = (clip as TextClip & { width?: number }).width;
  const maxWidth = clip.autoFit && autoWidth ? autoWidth : clip.maxWidth;
  return {
    fontFamily: clip.fontFamily ?? "sans-serif",
    fontWeight: clip.fontWeight ?? "normal",
    fontStyle: clip.fontStyle ?? "normal",
    fontSize: clip.fontSize,
    lineHeight: clip.lineHeight ?? 1.2,
    letterSpacing: clip.letterSpacing ?? 0,
    align: clip.align ?? "left",
    lang: resolveTextLang(clip.content, clip.lang, compositionLang),
    maxWidth,
    autoFit: clip.autoFit,
  };
}

/** Uses real line layout and glyph ink extents, not the advance box. */
export function measureTextClip(
  clip: TextClip,
  context_: BoundsContext,
): ContentBox | null {
  const style = textStyle(clip, context_.composition?.lang);
  let prepared;
  try {
    prepared = prepareText({ style, text: clip.content });
  // Note: handled: measurement must yield unknown rather than a wrong box
  } catch {
    return null;
  }

  const ctx = context();
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize}px "${style.fontFamily}"`;
  ctx.letterSpacing = `${style.letterSpacing}px`;
  ctx.textBaseline = "alphabetic";

  let minX = 0;
  let minY = 0;
  let maxX = 0;
  let maxY = 0;
  let sawInk = false;
  for (const line of prepared.lines) {
    const measured = ctx.measureText(line.text);
    if (measured.width > 0) sawInk = true;
    const left = line.x - (measured.actualBoundingBoxLeft || 0);
    const right = line.x + (measured.actualBoundingBoxRight || measured.width);
    const top = line.y - (measured.actualBoundingBoxAscent || style.fontSize);
    const bottom = line.y + (measured.actualBoundingBoxDescent || 0);
    minX = Math.min(minX, left);
    minY = Math.min(minY, top);
    maxX = Math.max(maxX, Math.max(right, line.x + line.width));
    maxY = Math.max(maxY, bottom);
  }

  if (!sawInk && clip.content.trim().length > 0) return null;

  const bounds = {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
  return {
    bounds,
    anchorWidth: bounds.width,
    anchorHeight: bounds.height,
    drawWidth: bounds.width,
    drawHeight: bounds.height,
    margin: strokeMargin(clip.stroke),
  };
}
