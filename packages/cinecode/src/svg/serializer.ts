import { existsSync, readFileSync } from "node:fs";
import { optimize } from "svgo";
import type { Clip, Composition, VisualClip } from "../core/types/index.js";
import { recordDegradation } from "../errors/degradations.js";
import {
  colorToSvgFill,
  escapeXml,
  inlineRawSvgMarkup,
  isClipActiveAt,
  maskToDef,
  segmentsToSvgPath,
  serializeTransformAttr,
  strokeToAttrs,
  textToPathElement,
} from "./serializer-helpers.js";

export type CssMode = "inline" | "embedded" | "external";
export type FontStrategy = "embed-base64" | "link-webfont" | "convert-to-paths";

export interface SvgSerializerOptions {
  readonly viewBoxPrecision?: number;
  readonly cssMode?: CssMode;
  readonly fontStrategy?: FontStrategy;
  readonly optimize?: boolean;
}

export interface UnsupportedSvgClip {
  readonly id: string;
  readonly type: string;
  readonly track: string;
  readonly start: number;
  readonly duration: number;
}

const VECTOR_TYPES = new Set(["text", "shape", "solid", "svg", "group", "dataViz"]);

function isVectorClip(clip: Clip): boolean {
  if (!VECTOR_TYPES.has(clip.type)) return false;
  if ("effects" in clip && Array.isArray(clip.effects) && clip.effects.length > 0) return false;
  return true;
}

export function unsupportedSvgClips(comp: Composition): readonly UnsupportedSvgClip[] {
  const unsupported: UnsupportedSvgClip[] = [];
  for (const track of comp.rootTimeline?.tracks ?? []) {
    if (track.kind === "audio") continue;
    for (const clip of track.clips) {
      if (clip.type === "group") {
        for (const child of clip.children) {
          if (!isVectorClip(child)) {
            unsupported.push({
              id: "name" in child && typeof child.name === "string" ? child.name : child.type,
              type: child.type,
              track: track.name ?? "unnamed",
              start: Number(child.start ?? 0),
              duration: Number(child.duration ?? 0),
            });
          }
        }
        continue;
      }
      if (!isVectorClip(clip)) {
        unsupported.push({
          id: "name" in clip && typeof clip.name === "string" ? clip.name : clip.type,
          type: clip.type,
          track: track.name ?? "unnamed",
          start: Number(clip.start ?? 0),
          duration: Number(clip.duration ?? 0),
        });
      }
    }
  }
  return unsupported;
}

function renderDataVizSvg(clip: Extract<Clip, { type: "dataViz" }>, fill: string): string {
  const x = clip.transform?.x ?? 40;
  const y = clip.transform?.y ?? 40;
  const w = 320;
  const h = 160;
  const vals = Array.isArray(clip.data) ? clip.data.slice(0, 12).map((d) => (typeof d === "number" ? d : Number((d as { value?: number }).value ?? 1))) : [1, 2, 3];
  const maxVal = Math.max(1, ...vals);
  const bw = Math.max(4, Math.floor((w - 16) / Math.max(1, vals.length)) - 4);
  const bars = vals.map((v, idx) => {
    const bh = Math.max(2, Math.round((v / maxVal) * (h - 20)));
    return `<rect x="${x + 8 + idx * (bw + 4)}" y="${y + h - bh}" width="${bw}" height="${bh}" fill="${escapeXml(clip.colors?.[idx] ?? fill)}" />`;
  });
  return `<g>${bars.join("")}</g>`;
}

interface BuildContext {
  readonly comp: Composition;
  readonly frame: number;
  readonly fps: number;
  readonly time: number;
  readonly precision: number;
  readonly options: SvgSerializerOptions;
  readonly defs: string[];
  readonly counter: { value: number };
  readonly rasterLayers: Map<number, string>;
  readonly hybridClips: string[];
}

function serializeClipNode(clip: VisualClip, idx: number, bctx: BuildContext): string {
  const { comp, fps, time, precision, options, defs, counter } = bctx;
  if (!isClipActiveAt(clip, time, fps)) return "";
  const width = comp.width || 1920;
  const height = comp.height || 1080;

  if (!isVectorClip(clip)) {
    const label = "name" in clip && typeof clip.name === "string" ? clip.name : `${clip.type}-${idx}`;
    bctx.hybridClips.push(label);
    const dataUri = bctx.rasterLayers.get(idx);
    if (!dataUri) return "";
    return `<image href="${dataUri}" x="0" y="0" width="${width}" height="${height}" />`;
  }

  const tf = serializeTransformAttr(clip.transform);
  const op = clip.opacity !== undefined && clip.opacity < 1 ? ` opacity="${clip.opacity}"` : "";
  const maskAttr = clip.mask ? maskToDef(clip.mask, defs, counter) : "";
  const wrap = (inner: string): string => (tf || op || maskAttr ? `<g${tf}${op}${maskAttr}>${inner}</g>` : inner);

  if (clip.type === "group") {
    const inner = clip.children.map((c, ci) => serializeClipNode(c as VisualClip, idx * 1000 + ci + 1, bctx)).join("");
    return wrap(inner);
  }
  if (clip.type === "solid") {
    const fill = colorToSvgFill(clip.color, defs, counter, "#000000");
    return wrap(`<rect x="0" y="0" width="${clip.width ?? width}" height="${clip.height ?? height}" fill="${fill}" />`);
  }
  if (clip.type === "text") {
    const fill = colorToSvgFill(clip.fill, defs, counter, "#ffffff");
    const fontSize = clip.fontSize || 48;
    const x = clip.transform?.x ?? width * 0.5;
    const y = clip.transform?.y ?? height * 0.5;
    if (options.fontStrategy === "convert-to-paths") {
      const pathEl = textToPathElement(clip.content, x, y, fontSize, clip.fontFamily, fill);
      if (pathEl) return op || maskAttr ? `<g${op}${maskAttr}>${pathEl}</g>` : pathEl;
    }
    const anchor = clip.align === "left" ? "start" : clip.align === "right" ? "end" : "middle";
    const family = clip.fontFamily ? ` font-family="${escapeXml(clip.fontFamily)}"` : "";
    const spacing = clip.letterSpacing !== undefined ? ` letter-spacing="${clip.letterSpacing}"` : "";
    const stroke = strokeToAttrs(clip.stroke, precision);
    return wrap(
      `<text x="${Number(x).toFixed(precision)}" y="${Number(y).toFixed(precision)}" font-size="${fontSize}"${family}${spacing} fill="${fill}"${stroke} text-anchor="${anchor}">${escapeXml(clip.content)}</text>`,
    );
  }
  if (clip.type === "svg") {
    let raw = clip.content;
    if (!raw && clip.src && existsSync(clip.src)) raw = readFileSync(clip.src, "utf8");
    return raw ? wrap(inlineRawSvgMarkup(raw, clip.transform?.x ?? 0, clip.transform?.y ?? 0)) : "";
  }
  if (clip.type === "dataViz") {
    return wrap(renderDataVizSvg(clip, "#38bdf8"));
  }
  if (clip.type !== "shape") return "";
  const fill = colorToSvgFill(clip.fill, defs, counter, "none");
  const stroke = strokeToAttrs(clip.stroke, precision);
  const w = clip.width ?? 200;
  const h = clip.height ?? 200;
  if (clip.shapeType === "ellipse") {
    return wrap(`<ellipse cx="${(w * 0.5).toFixed(precision)}" cy="${(h * 0.5).toFixed(precision)}" rx="${(w * 0.5).toFixed(precision)}" ry="${(h * 0.5).toFixed(precision)}" fill="${fill}"${stroke} />`);
  }
  if (clip.shapeType === "line") {
    const p1 = clip.points?.[0] ?? { x: 0, y: 0 };
    const p2 = clip.points?.[1] ?? { x: w, y: 0 };
    return wrap(`<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}"${stroke || ' stroke="#ffffff" stroke-width="2"'} />`);
  }
  if (clip.shapeType === "polygon" || clip.shapeType === "path") {
    const d = segmentsToSvgPath(clip.path, clip.points, clip.closed !== false);
    return d ? wrap(`<path d="${d}" fill="${fill}"${stroke} />`) : "";
  }
  const rx = clip.shapeType === "rounded-rectangle" && clip.radius ? ` rx="${clip.radius}" ry="${clip.radius}"` : "";
  return wrap(`<rect x="0" y="0" width="${w}" height="${h}"${rx} fill="${fill}"${stroke} />`);
}

function finalizeSvg(rawSvg: string, options: SvgSerializerOptions, precision: number): string {
  if (options.optimize === false) return rawSvg;
  try {
    return optimize(rawSvg, {
      multipass: true,
      floatPrecision: precision,
      plugins: [{ name: "preset-default", params: { overrides: { cleanupIds: false, removeHiddenElems: false } } }],
    }).data;
  // Note: handled: SVGO failure falls back to unminified valid SVG
  } catch {
    return rawSvg;
  }
}

export function serializeFrameToSvg(comp: Composition, frame: number, options: SvgSerializerOptions = {}): string {
  return buildSvgDocument(comp, frame, options, new Map()).svg;
}

export async function serializeFrameToSvgAsync(
  comp: Composition,
  frame: number,
  options: SvgSerializerOptions = {},
): Promise<{ readonly svg: string; readonly hybridClips: readonly string[] }> {
  const visualClips: VisualClip[] = comp.rootTimeline?.tracks
    ? comp.rootTimeline.tracks.filter((t) => t.kind !== "audio").flatMap((t) => t.clips as readonly VisualClip[])
    : [];
  const rasterLayers = new Map<number, string>();
  const { renderFrame } = await import("../renderer/engine.js");
  const fps = comp.fps || 30;
  const time = frame / fps;

  for (let i = 0; i < visualClips.length; i += 1) {
    const clip = visualClips[i]!;
    if (!isClipActiveAt(clip, time, fps) || isVectorClip(clip)) continue;
    const isolated: Composition = {
      ...comp,
      background: "#00000000",
      rootTimeline: { tracks: [{ name: "isolated", kind: "visual", clips: [clip] }] },
    };
    const rendered = await renderFrame(isolated, frame, 0, { alpha: true });
    const png = rendered.canvas.toBuffer("image/png");
    rasterLayers.set(i, `data:image/png;base64,${png.toString("base64")}`);
    recordDegradation({
      code: "CC2002",
      what: `svg layer "${clip.type}"`,
      reason: "clip cannot be expressed purely as vector paths",
      instead: "embedded rasterized PNG <image> fallback",
    });
  }

  return buildSvgDocument(comp, frame, options, rasterLayers);
}

function buildSvgDocument(
  comp: Composition,
  frame: number,
  options: SvgSerializerOptions,
  rasterLayers: Map<number, string>,
): { readonly svg: string; readonly hybridClips: readonly string[] } {
  const width = comp.width || 1920;
  const height = comp.height || 1080;
  const precision = options.viewBoxPrecision ?? 3;
  const fps = comp.fps || 30;
  const defs: string[] = [];
  const counter = { value: 0 };
  const bg = colorToSvgFill(comp.background, defs, counter, "#000000");

  const visualClips: readonly VisualClip[] = comp.rootTimeline?.tracks
    ? comp.rootTimeline.tracks.filter((t) => t.kind !== "audio").flatMap((t) => t.clips as readonly VisualClip[])
    : ((comp as unknown as { clips?: readonly VisualClip[] }).clips ?? []);

  const ctx: BuildContext = { comp, frame, fps, time: frame / fps, precision, options, defs, counter, rasterLayers, hybridClips: [] };
  const elements = [`<rect width="${width}" height="${height}" fill="${bg}" />`];
  for (let i = 0; i < visualClips.length; i += 1) {
    const out = serializeClipNode(visualClips[i]!, i, ctx);
    if (out) elements.push(out);
  }
  const defsBlock = defs.length > 0 ? `\n  <defs>${defs.join("")}</defs>` : "";
  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${defsBlock}\n  ${elements.join("\n  ")}\n</svg>`;
  return { svg: finalizeSvg(rawSvg, options, precision), hybridClips: ctx.hybridClips };
}
