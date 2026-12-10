import { readFileSync } from "node:fs";
import opentype from "opentype.js";
import { parse as parseSvgAst } from "svg-parser";
import type {
  ColorValue,
  MaskProps,
  Paint,
  PathSegment,
  Point,
  Stroke,
  Transform,
} from "../core/types/index.js";
import { getBundledFontPath } from "../renderer/text/bundled-fonts.js";
import { parseSvgSource } from "./parser.js";
import { findRootSvg, type ParsedNode } from "./tree.js";

export function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function parseClipTimeSec(value: number | string | undefined, fps: number, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value === "number") return value;
  const trimmed = value.trim();
  if (trimmed.endsWith("ms")) return (parseFloat(trimmed) || 0) / 1000;
  if (trimmed.endsWith("f")) return (parseFloat(trimmed) || 0) / Math.max(1, fps);
  if (trimmed.endsWith("s")) return parseFloat(trimmed) || 0;
  const parsed = parseFloat(trimmed);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function isClipActiveAt(
  clip: { readonly start?: number | string; readonly duration?: number | string; readonly end?: number | string },
  time: number,
  fps: number,
): boolean {
  const start = parseClipTimeSec(clip.start, fps, 0);
  if (clip.end !== undefined) {
    const end = parseClipTimeSec(clip.end, fps, Infinity);
    return time >= start && time <= end;
  }
  const dur = parseClipTimeSec(clip.duration, fps, Infinity);
  return time >= start && time <= start + dur;
}

export function serializeTransformAttr(transform?: Transform): string {
  if (!transform) return "";
  const parts: string[] = [];
  if (transform.x || transform.y) parts.push(`translate(${transform.x ?? 0}, ${transform.y ?? 0})`);
  if (transform.rotation) parts.push(`rotate(${(transform.rotation * 180) / Math.PI})`);
  if (transform.scaleX !== undefined || transform.scaleY !== undefined) {
    parts.push(`scale(${transform.scaleX ?? 1}, ${transform.scaleY ?? 1})`);
  }
  return parts.length > 0 ? ` transform="${parts.join(" ")}"` : "";
}

export function strokeToAttrs(stroke?: Stroke, precision = 3): string {
  if (!stroke) return "";
  const parts = [
    `stroke="${escapeXml(stroke.color)}"`,
    `stroke-width="${Number(stroke.width).toFixed(precision)}"`,
  ];
  if (stroke.lineCap) parts.push(`stroke-linecap="${stroke.lineCap}"`);
  if (stroke.lineJoin) parts.push(`stroke-linejoin="${stroke.lineJoin}"`);
  if (stroke.dashes && stroke.dashes.length > 0) parts.push(`stroke-dasharray="${stroke.dashes.join(" ")}"`);
  if (stroke.dashOffset !== undefined) parts.push(`stroke-dashoffset="${stroke.dashOffset}"`);
  return ` ${parts.join(" ")}`;
}

export function colorToSvgFill(
  color: ColorValue | undefined,
  defs: string[],
  gradCounter: { value: number },
  fallback = "#000000",
): string {
  if (!color) return fallback;
  if (typeof color === "string") return color;
  const paint = color as Paint;
  if (paint.type === "solid") return paint.color;
  if (paint.type === "linear") {
    const id = `cc-lgrad-${++gradCounter.value}`;
    const rad = ((paint.angle ?? 0) * Math.PI) / 180;
    const x1 = (50 - Math.cos(rad) * 50).toFixed(1);
    const y1 = (50 - Math.sin(rad) * 50).toFixed(1);
    const x2 = (50 + Math.cos(rad) * 50).toFixed(1);
    const y2 = (50 + Math.sin(rad) * 50).toFixed(1);
    const stops = paint.stops
      .map((s) => `<stop offset="${Math.round(s.offset * 100)}%" stop-color="${escapeXml(s.color)}" />`)
      .join("");
    defs.push(`<linearGradient id="${id}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">${stops}</linearGradient>`);
    return `url(#${id})`;
  }
  if (paint.type === "radial") {
    const id = `cc-rgrad-${++gradCounter.value}`;
    const cx = Math.round((paint.center?.x ?? 0.5) * 100);
    const cy = Math.round((paint.center?.y ?? 0.5) * 100);
    const r = Math.round((paint.radius ?? 0.5) * 100);
    const stops = paint.stops
      .map((s) => `<stop offset="${Math.round(s.offset * 100)}%" stop-color="${escapeXml(s.color)}" />`)
      .join("");
    defs.push(`<radialGradient id="${id}" cx="${cx}%" cy="${cy}%" r="${r}%">${stops}</radialGradient>`);
    return `url(#${id})`;
  }
  if (paint.type === "conic") return paint.stops[0]?.color ?? fallback;
  return fallback;
}

export function segmentsToSvgPath(segments?: readonly PathSegment[], points?: readonly Point[], closed = true): string {
  if (segments && segments.length > 0) {
    const cmds: string[] = [];
    for (const seg of segments) {
      if (seg.command === "move" && seg.points[0]) cmds.push(`M ${seg.points[0].x} ${seg.points[0].y}`);
      else if (seg.command === "line" && seg.points[0]) cmds.push(`L ${seg.points[0].x} ${seg.points[0].y}`);
      else if (seg.command === "quad" && seg.points[0] && seg.points[1]) {
        cmds.push(`Q ${seg.points[0].x} ${seg.points[0].y} ${seg.points[1].x} ${seg.points[1].y}`);
      } else if (seg.command === "cubic" && seg.points[0] && seg.points[1] && seg.points[2]) {
        cmds.push(`C ${seg.points[0].x} ${seg.points[0].y} ${seg.points[1].x} ${seg.points[1].y} ${seg.points[2].x} ${seg.points[2].y}`);
      } else if (seg.command === "close") cmds.push("Z");
    }
    return cmds.join(" ");
  }
  if (!points || points.length < 2) return "";
  const body = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
  return closed ? `${body} Z` : body;
}

export function maskToDef(mask: MaskProps, defs: string[], idCounter: { value: number }): string {
  const id = `cc-clip-${++idCounter.value}`;
  const s = mask.shape;
  const inner = s.kind === "rectangle"
    ? `<rect x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}" />`
    : s.kind === "ellipse"
      ? `<ellipse cx="${s.cx}" cy="${s.cy}" rx="${s.radiusX}" ry="${s.radiusY}" />`
      : `<path d="${segmentsToSvgPath(s.segments, undefined, true)}" />`;
  defs.push(`<clipPath id="${id}">${inner}</clipPath>`);
  return ` clip-path="url(#${id})"`;
}

export function serializeParsedSvgNode(node: ParsedNode): string {
  if (node.type === "text") return escapeXml(node.value ?? "");
  if (node.type !== "element" || !node.tagName) return "";
  const attrs = Object.entries(node.properties ?? {})
    .map(([k, v]) => ` ${k}="${escapeXml(String(v))}"`)
    .join("");
  const inner = (node.children ?? []).map(serializeParsedSvgNode).join("");
  return inner.length > 0 ? `<${node.tagName}${attrs}>${inner}</${node.tagName}>` : `<${node.tagName}${attrs} />`;
}

export function inlineRawSvgMarkup(svgMarkup: string, x = 0, y = 0): string {
  try {
    parseSvgSource(svgMarkup);
    const parsed = parseSvgAst(svgMarkup);
    const root = findRootSvg(parsed);
    if (!root) return "";
    const childrenMarkup = (root.children ?? []).map(serializeParsedSvgNode).join("");
    return `<g transform="translate(${x}, ${y})">${childrenMarkup}</g>`;
  // Note: handled: invalid inline SVG falls back to empty layer
  } catch {
    return "";
  }
}

export function textToPathElement(
  content: string,
  x: number,
  y: number,
  fontSize: number,
  fontFamily: string | undefined,
  fill: string,
): string | null {
  try {
    const fontPath = getBundledFontPath(fontFamily ?? "Space Grotesk") ?? getBundledFontPath("Cinecode Sans");
    if (!fontPath) return null;
    const buf = readFileSync(fontPath);
    const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const path = font.getPath(content, x, y, fontSize);
    const d = path.toPathData(3);
    return d ? `<path d="${d}" fill="${escapeXml(fill)}" />` : null;
  // Note: handled: font path unavailable falls back to <text>
  } catch {
    return null;
  }
}

