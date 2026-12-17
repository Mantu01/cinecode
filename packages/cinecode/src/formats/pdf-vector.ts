import { existsSync, readFileSync } from "node:fs";
import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { resolveProjectReadPath } from "../media/paths.js";
import { resolveClipKeyframes } from "../core/keyframes/engine.js";
import type {
  Clip,
  ColorValue,
  Composition,
  PathSegment,
  Point,
  Stroke,
  Transform,
  VisualClip,
} from "../core/types/index.js";
import {
  decomposeMatrix2d,
  effectiveClipTransform,
  resolveRenderableFrameClips,
} from "../renderer/frame-eval.js";
import { parseSvgSource } from "./svg-parser.js";
import { findRootSvg, type ParsedNode } from "./svg-tree.js";
import { isClipActiveAt, segmentsToSvgPath } from "./svg-helpers.js";
import {
  drawUnicodeTextAsVectorPath,
  getEmbeddedFont,
  hexToRgb,
  hexToRgba,
  resolvePdfColorHex,
  standardFont,
} from "./pdf-text.js";

export { hexToRgb, hexToRgba, resolvePdfColorHex, standardFont };

export interface PdfVectorOptions {
  readonly width: number;
  readonly height: number;
  readonly offsetX?: number;
  readonly offsetY?: number;
  readonly rootDir?: string;
  readonly mediaDir?: string;
  readonly sourceDir?: string;
}

export interface ShapeStyle {
  readonly fill?: ColorValue;
  readonly stroke?: Stroke;
  readonly opacity?: number;
  readonly rotation?: number;
}

const VECTOR_PDF_CLIP_TYPES = new Set(["solid", "shape", "text", "svg", "group"]);

export function isPdfVector(clip: Clip): boolean {
  if (!VECTOR_PDF_CLIP_TYPES.has(clip.type)) return false;
  if ("effects" in clip && Array.isArray(clip.effects) && clip.effects.length > 0) return false;
  if (clip.type === "group") return clip.children.every(isPdfVector);
  return true;
}

/** Checks whether every active visual clip in the composition can render purely as vector primitives. */
export function isVectorOnly(composition: Composition): boolean {
  for (const track of composition.rootTimeline.tracks) {
    if (track.kind === "audio") continue;
    for (const clip of track.clips) {
      if (!isPdfVector(clip)) return false;
    }
  }
  return true;
}

export async function vectorPdf(
  composition: Composition,
  frame: number,
  options: PdfVectorOptions,
): Promise<Buffer | null> {
  if (!isVectorOnly(composition)) return null;
  const pdfDoc = await PDFDocument.create();
  await appendVectorPage(pdfDoc, composition, frame, options);
  return Buffer.from(await pdfDoc.save());
}

export async function appendVectorPage(
  pdfDoc: PDFDocument,
  composition: Composition,
  frame: number,
  options: PdfVectorOptions,
): Promise<void> {
  const page = pdfDoc.addPage([options.width, options.height]);
  if (typeof composition.background === "string" && composition.background !== "transparent") {
    page.drawRectangle({ x: 0, y: 0, width: options.width, height: options.height, color: hexToRgb(composition.background) });
  }
  const font = await getEmbeddedFont(pdfDoc, StandardFonts.Helvetica);
  const fps = composition.fps || 30;
  const resolved = resolveRenderableFrameClips(composition, frame, options.width, options.height);
  for (const item of resolved) {
    const itemFrame = item.effectiveFrame ?? item.trackFrame ?? frame;
    const itemTime = itemFrame / fps;
    const dec = item.ancestorMatrix ? decomposeMatrix2d(item.ancestorMatrix) : undefined;
    const parentTransform: Transform | undefined = dec
      ? { x: dec.x, y: dec.y, scaleX: dec.scaleX, scaleY: dec.scaleY, rotation: dec.rotation }
      : undefined;
    const adjustedClip =
      item.trackOpacity < 1
        ? ({ ...item.activeClip, opacity: (item.activeClip.opacity ?? 1) * item.trackOpacity } as VisualClip)
        : item.activeClip;
    await renderVectorClip(page, adjustedClip, itemTime, fps, options, font, pdfDoc, parentTransform, itemFrame);
  }
}

export async function renderVectorClip(
  page: PDFPage,
  clip: Clip,
  time: number,
  fps: number,
  options: PdfVectorOptions,
  defaultFont: PDFFont,
  pdfDoc?: PDFDocument,
  parentTransform?: Transform,
  evalFrame?: number,
): Promise<void> {
  if ("muted" in clip && clip.muted === true) return;
  if (!isClipActiveAt(clip, time, fps)) return;
  const eff = effectiveClipTransform(clip as VisualClip);
  const ox = (options.offsetX ?? 0) + (parentTransform?.x ?? 0);
  const oy = (options.offsetY ?? 0) + (parentTransform?.y ?? 0);
  const tx = ox + (eff?.x ?? 0);
  const ty = oy + (eff?.y ?? 0);
  const sx = (eff?.scaleX ?? 1) * (parentTransform?.scaleX ?? 1);
  const sy = (eff?.scaleY ?? 1) * (parentTransform?.scaleY ?? 1);
  const rotDeg = (eff?.rotation ?? 0) + (parentTransform?.rotation ?? 0);
  const opacity = "opacity" in clip && clip.opacity !== undefined ? clip.opacity : 1;

  if (clip.type === "group") {
    const startSec = typeof clip.start === "number" ? clip.start : 0;
    const groupLocalTime = Math.max(0, time - startSec);
    const baseF = evalFrame ?? Math.round(time * fps);
    const localF = Math.max(0, baseF - Math.round(startSec * fps));
    for (const rawChild of clip.children) {
      if (rawChild.type === "audio" || rawChild.type === "sound" || rawChild.type === "tts") continue;
      const activeChild = resolveClipKeyframes(rawChild as VisualClip, localF, fps, baseF);
      const childWithOpacity =
        opacity < 1 ? ({ ...activeChild, opacity: (activeChild.opacity ?? 1) * opacity } as VisualClip) : activeChild;
      await renderVectorClip(page, childWithOpacity, groupLocalTime, fps, options, defaultFont, pdfDoc, { x: tx, y: ty, scaleX: sx, scaleY: sy, rotation: rotDeg }, localF);
    }
    return;
  }
  if (clip.type === "solid") {
    const hex = resolvePdfColorHex(clip.color);
    drawRect(page, { x: tx, y: ty, width: (clip.width ?? options.width) * sx, height: (clip.height ?? options.height) * sy }, { fill: hex, opacity, rotation: rotDeg }, options.height);
    return;
  }
  if (clip.type === "text") {
    if (!clip.content) return;
    const fillHex = resolvePdfColorHex(clip.fill) ?? "#ffffff";
    const parsedFill = hexToRgba(fillHex);
    const effectiveOpacity = opacity * parsedFill.alpha;
    const size = clip.fontSize || 24;
    let font = defaultFont;
    if (pdfDoc && (clip.fontFamily || clip.fontWeight)) {
      font = await getEmbeddedFont(pdfDoc, standardFont(clip.fontFamily, clip.fontWeight));
    }
    const rotOpt = rotDeg !== 0 ? { rotate: degrees(-rotDeg) } : {};
    try {
      font.encodeText(clip.content);
      const textW = font.widthOfTextAtSize(clip.content, size);
      const drawX = clip.align === "center" ? tx - textW * 0.5 : clip.align === "right" ? tx - textW : tx;
      page.drawText(clip.content, {
        x: drawX,
        y: flipY(ty + size, options.height),
        size,
        font,
        color: parsedFill.color,
        opacity: effectiveOpacity,
        ...rotOpt,
      });
    } catch {
      const drawn = await drawUnicodeTextAsVectorPath(page, clip.content, {
        x: tx,
        topY: ty,
        size,
        pageHeight: options.height,
        fontFamily: clip.fontFamily,
        align: clip.align,
        color: parsedFill.color,
        opacity: effectiveOpacity,
      });
      if (!drawn) {
        const sanitized = clip.content.replace(/[^\x20-\x7e\u00a0-\u00ff]/g, "?");
        const textW = font.widthOfTextAtSize(sanitized, size);
        const drawX = clip.align === "center" ? tx - textW * 0.5 : clip.align === "right" ? tx - textW : tx;
        page.drawText(sanitized, {
          x: drawX,
          y: flipY(ty + size, options.height),
          size,
          font,
          color: parsedFill.color,
          opacity: effectiveOpacity,
          ...rotOpt,
        });
      }
    }
    return;
  }
  if (clip.type === "svg") {
    let raw = clip.content;
    if (!raw && clip.src) {
      const resolvedPath = options.rootDir
        ? resolveProjectReadPath(clip.src, options.rootDir, { mediaDir: options.mediaDir, sourceDir: options.sourceDir })
        : clip.src;
      if (existsSync(resolvedPath)) raw = readFileSync(resolvedPath, "utf8");
    }
    if (raw) drawParsedSvgPaths(page, raw, tx, ty, options.height, opacity);
    return;
  }
  if (clip.type !== "shape") return;

  const w = (clip.width ?? 100) * sx;
  const h = (clip.height ?? 100) * sy;
  const style: ShapeStyle = { fill: resolvePdfColorHex(clip.fill), stroke: clip.stroke, opacity, rotation: rotDeg };
  if (clip.shapeType === "rectangle" || clip.shapeType === "rounded-rectangle") {
    drawRect(page, { x: tx, y: ty, width: w, height: h }, style, options.height, clip.shapeType === "rounded-rectangle" ? clip.radius : undefined);
    return;
  }
  if (clip.shapeType === "ellipse") {
    drawCircle(page, { cx: tx + w * 0.5, cy: ty + h * 0.5, radiusX: w * 0.5, radiusY: h * 0.5 }, style, options.height);
    return;
  }
  const segments = clip.path ?? polygonToSegments(clip.points, clip.closed !== false);
  if (segments.length > 0) drawPath(page, segments, style, options.height, { x: tx, y: ty });
  else if (typeof clip.d === "string" && clip.d.trim().length > 0) {
    drawSvgPathString(page, clip.d, style, options.height, { x: tx, y: ty });
  }
}

function drawParsedSvgPaths(page: PDFPage, svgMarkup: string, x: number, y: number, pageHeight: number, opacity: number): void {
  try {
    const root = findRootSvg(parseSvgSource(svgMarkup) as unknown as { readonly children?: readonly ParsedNode[] });
    const visit = (node: ParsedNode): void => {
      if (node.tagName === "path" && typeof node.properties?.d === "string") {
        let fill: ReturnType<typeof hexToRgb> | undefined;
        if (typeof node.properties.fill === "string" && node.properties.fill !== "none") {
          try {
            fill = hexToRgb(node.properties.fill);
          } catch {
            // Note: ignore non-hex/paint-server fill references in fallback SVG vector pass
          }
        }
        page.drawSvgPath(node.properties.d, { x, y: flipY(y, pageHeight), color: fill, opacity });
      }
      for (const child of node.children ?? []) visit(child);
    };
    if (root) visit(root);
  } catch {
    // Note: handled: invalid inline SVG falls back cleanly
  }
}

function polygonToSegments(points: readonly Point[] | undefined, closed: boolean): readonly PathSegment[] {
  if (!points || points.length < 2) return [];
  const segs: PathSegment[] = [{ command: "move", points: [points[0]!] }];
  for (let i = 1; i < points.length; i += 1) segs.push({ command: "line", points: [points[i]!] });
  if (closed && points.length > 2) segs.push({ command: "close", points: [] });
  return segs;
}

function flipY(y: number, pageHeight: number | undefined): number {
  return (pageHeight ?? 792) - y;
}

export function drawRect(
  page: PDFPage,
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  style: ShapeStyle,
  pageHeight?: number,
  cornerRadius?: number,
): void {
  if (cornerRadius && cornerRadius > 0) {
    const opacity = style.opacity ?? 1;
    const r = Math.min(cornerRadius, rect.width / 2, rect.height / 2);
    const { x, y, width: w, height: h } = rect;
    const path = `M ${x + r} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${y + r} V ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} H ${x + r} A ${r} ${r} 0 0 1 ${x} ${y + h - r} V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
    const fillHex = resolvePdfColorHex(style.fill);
    page.drawSvgPath(path, {
      x: 0,
      y: pageHeight ?? 792,
      color: fillHex ? hexToRgb(fillHex) : undefined,
      borderColor: style.stroke ? hexToRgb(style.stroke.color) : undefined,
      borderWidth: style.stroke?.width ?? 0,
      opacity,
    });
    return;
  }
  const opacity = style.opacity ?? 1;
  const fillHex = resolvePdfColorHex(style.fill);
  const paint = fillHex ? hexToRgb(fillHex) : undefined;
  page.drawRectangle({
    x: rect.x,
    y: flipY(rect.y + rect.height, pageHeight),
    width: rect.width,
    height: rect.height,
    color: paint,
    opacity: paint ? opacity : 0,
    borderColor: style.stroke ? hexToRgb(style.stroke.color) : undefined,
    borderWidth: style.stroke?.width ?? 0,
    borderOpacity: style.stroke ? opacity : 0,
    ...(style.rotation ? { rotate: degrees(-style.rotation) } : {}),
  });
}

export function drawCircle(
  page: PDFPage,
  circle: { readonly cx: number; readonly cy: number; readonly radiusX: number; readonly radiusY: number },
  style: ShapeStyle,
  pageHeight?: number,
): void {
  const opacity = style.opacity ?? 1;
  const fillHex = resolvePdfColorHex(style.fill);
  const paint = fillHex ? hexToRgb(fillHex) : undefined;
  page.drawEllipse({
    x: circle.cx,
    y: flipY(circle.cy, pageHeight),
    xScale: Math.max(0.01, circle.radiusX),
    yScale: Math.max(0.01, circle.radiusY),
    color: paint,
    opacity: paint ? opacity : 0,
    borderColor: style.stroke ? hexToRgb(style.stroke.color) : undefined,
    borderWidth: style.stroke?.width ?? 0,
    borderOpacity: style.stroke ? opacity : 0,
  });
}

/** Draws an SVG path data string `d` on a PDF page cleanly with top-left coordinate flip. */
export function drawSvgPathString(
  page: PDFPage,
  d: string,
  style: ShapeStyle,
  pageHeight?: number,
  offset?: { readonly x: number; readonly y: number },
): void {
  if (!d) return;
  const opacity = style.opacity ?? 1;
  const fillHex = resolvePdfColorHex(style.fill);
  const fill = fillHex ? hexToRgba(fillHex) : undefined;
  const stroke = style.stroke ? hexToRgba(style.stroke.color) : undefined;
  const strokeWidth = style.stroke?.width ?? (fill ? 0 : 1);
  const effectiveStroke = stroke ?? (!fill ? { color: rgb(1, 1, 1), alpha: 1 } : undefined);
  page.drawSvgPath(d, {
    x: offset?.x ?? 0,
    y: flipY(offset?.y ?? 0, pageHeight),
    ...(fill ? { color: fill.color, opacity: fill.alpha * opacity } : {}),
    ...(effectiveStroke && strokeWidth > 0
      ? {
          borderColor: effectiveStroke.color,
          borderWidth: strokeWidth,
          borderOpacity: effectiveStroke.alpha * opacity,
        }
      : {}),
  });
}

export function drawPath(
  page: PDFPage,
  segments: readonly PathSegment[],
  style: ShapeStyle,
  pageHeight?: number,
  offset?: { readonly x: number; readonly y: number },
): void {
  const d = segmentsToSvgPath(segments, undefined, false);
  drawSvgPathString(page, d, style, pageHeight, offset);
}
