import { readFileSync } from "node:fs";
import { optimize } from "svgo";
import { resolveClipKeyframes } from "../core/keyframes/engine.js";
import type { Clip, Composition, VisualClip } from "../core/types/index.js";
import { ErrorCode, isCinecodeError } from "../errors/index.js";
import { recordDegradation } from "../errors/degradations.js";
import { resolveProjectReadPath } from "../media/paths.js";
import {
  buildScopedRasterComposition,
  concatAncestorMatrix,
  effectiveClipTransform,
  invertMatrix2d,
  resolveRenderableFrameClips,
  transformToMatrix2d,
  type ResolvedFrameClip,
} from "../renderer/frame-eval.js";
import { createRenderSession, type RenderSession } from "../renderer/session.js";
import { IDENTITY_MATRIX, type Matrix2D } from "../renderer/transform-matrix.js";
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
  readonly rootDir?: string;
  readonly mediaDir?: string;
  readonly sourceDir?: string;
  readonly session?: RenderSession;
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

function collectUnsupportedGroupChildren(
  children: readonly Clip[],
  trackName: string,
  out: UnsupportedSvgClip[],
): void {
  for (const child of children) {
    if (!isVectorClip(child)) {
      out.push({
        id: "name" in child && typeof child.name === "string" ? child.name : child.type,
        type: child.type,
        track: trackName,
        start: Number(child.start ?? 0),
        duration: Number(child.duration ?? 0),
      });
      continue;
    }
    if (child.type === "group") {
      collectUnsupportedGroupChildren(child.children, trackName, out);
    }
  }
}

export function unsupportedSvgClips(comp: Composition): readonly UnsupportedSvgClip[] {
  const unsupported: UnsupportedSvgClip[] = [];
  for (const track of comp.rootTimeline?.tracks ?? []) {
    if (track.kind === "audio" || track.kind === "folder") continue;
    collectUnsupportedGroupChildren(track.clips, track.name ?? "unnamed", unsupported);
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
  readonly rasterLayers: Map<string, string>;
  readonly hybridClips: string[];
}

function matrixToSvgAttr(matrix: Matrix2D | undefined, precision: number): string {
  if (!matrix || matrix === IDENTITY_MATRIX) return "";
  const fmt = (n: number): string => {
    const s = n.toFixed(precision);
    return s === `-${(0).toFixed(precision)}` ? (0).toFixed(precision) : s;
  };
  return ` transform="matrix(${matrix.map(fmt).join(" ")})"`;
}

function childEvalFrame(clip: Clip, parentFrame: number, fps: number): number {
  const start = typeof clip.start === "number" ? Math.round(clip.start * fps) : 0;
  return Math.max(0, parentFrame - start);
}

function serializeClipNode(
  clip: VisualClip,
  nodeKey: string,
  bctx: BuildContext,
  svgParentMatrix: Matrix2D = IDENTITY_MATRIX,
  evalFrame = bctx.frame,
): string {
  const { comp, fps, precision, options, defs, counter } = bctx;
  if (clip.muted === true) return "";
  const width = comp.width || 1920;
  const height = comp.height || 1080;

  if (!isVectorClip(clip)) {
    const label = "name" in clip && typeof clip.name === "string" ? clip.name : `${clip.type}-${nodeKey}`;
    bctx.hybridClips.push(label);
    const dataUri = bctx.rasterLayers.get(nodeKey);
    if (!dataUri) return "";
    const invAttr = svgParentMatrix !== IDENTITY_MATRIX ? matrixToSvgAttr(invertMatrix2d(svgParentMatrix), precision) : "";
    const imgEl = `<image href="${dataUri}" x="0" y="0" width="${width}" height="${height}" />`;
    return invAttr ? `<g${invAttr}>${imgEl}</g>` : imgEl;
  }

  const effTransform = effectiveClipTransform(clip);
  const tf = serializeTransformAttr(effTransform);
  const op = clip.opacity !== undefined && clip.opacity < 1 ? ` opacity="${clip.opacity}"` : "";
  const maskAttr = clip.mask ? maskToDef(clip.mask, defs, counter) : "";
  const wrap = (inner: string): string => (tf || op || maskAttr ? `<g${tf}${op}${maskAttr}>${inner}</g>` : inner);
  const localMatrix = concatAncestorMatrix(svgParentMatrix, transformToMatrix2d(effTransform));

  if (clip.type === "group") {
    const groupLocalFrame = childEvalFrame(clip, evalFrame, fps);
    const groupLocalTime = groupLocalFrame / Math.max(1, fps);
    const inner = clip.children
      .map((rawChild, ci) => {
        if (rawChild.type === "audio" || rawChild.type === "sound" || rawChild.type === "tts") return "";
        if (!isClipActiveAt(rawChild, groupLocalTime, fps)) return "";
        const resolvedChild = resolveClipKeyframes(rawChild as VisualClip, groupLocalFrame, fps, bctx.frame);
        return serializeClipNode(resolvedChild, `${nodeKey}/${ci}`, bctx, localMatrix, groupLocalFrame);
      })
      .join("");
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
    if (!raw && clip.src) {
      if (!options.rootDir) {
        recordDegradation({
          code: ErrorCode.CC2002,
          what: `svg source "${clip.src}"`,
          reason: "missing rootDir option required for Four-Roots SVG source resolution",
          instead: "skipped external SVG clip source",
        });
      } else {
        try {
          const safePath = resolveProjectReadPath(clip.src, options.rootDir, {
            mediaDir: options.mediaDir,
            sourceDir: options.sourceDir,
          });
          raw = readFileSync(safePath, "utf8");
        } catch (err) {
          if (isCinecodeError(err) && err.code === ErrorCode.CC1003) throw err;
          recordDegradation({
            code: ErrorCode.CC2002,
            what: `svg source "${clip.src}"`,
            reason: err instanceof Error ? err.message : String(err),
            instead: "skipped missing or unreadable SVG clip source",
          });
        }
      }
    }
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
    const d = segmentsToSvgPath(clip.path, clip.points, clip.closed !== false) || (typeof clip.d === "string" ? clip.d : "");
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

interface RasterLeafSpec {
  readonly nodeKey: string;
  readonly leaf: VisualClip;
  readonly ancestorMatrix: Matrix2D;
  readonly evalFrame: number;
}

function collectRasterLeaves(
  clip: VisualClip,
  nodeKey: string,
  ancestorMatrix: Matrix2D,
  evalFrame: number,
  rootFrame: number,
  fps: number,
  out: RasterLeafSpec[],
): void {
  if (clip.muted === true) return;
  if (!isVectorClip(clip)) {
    out.push({ nodeKey, leaf: clip, ancestorMatrix, evalFrame });
    return;
  }
  if (clip.type !== "group") return;
  const localMatrix = concatAncestorMatrix(ancestorMatrix, transformToMatrix2d(effectiveClipTransform(clip)));
  const groupLocalFrame = childEvalFrame(clip, evalFrame, fps);
  const groupLocalTime = groupLocalFrame / Math.max(1, fps);
  for (let ci = 0; ci < clip.children.length; ci += 1) {
    const rawChild = clip.children[ci]!;
    if (rawChild.type === "audio" || rawChild.type === "sound" || rawChild.type === "tts") continue;
    if (!isClipActiveAt(rawChild, groupLocalTime, fps)) continue;
    const resolvedChild = resolveClipKeyframes(rawChild as VisualClip, groupLocalFrame, fps, rootFrame);
    collectRasterLeaves(resolvedChild, `${nodeKey}/${ci}`, localMatrix, groupLocalFrame, rootFrame, fps, out);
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
  const width = comp.width || 1920;
  const height = comp.height || 1080;
  const fps = comp.fps || 30;
  const ownSession = options.session ? null : createRenderSession({ id: "svg-export" });
  const session = options.session ?? ownSession!;
  const rasterLayers = new Map<string, string>();

  try {
    const resolved = resolveRenderableFrameClips(comp, frame, width, height, undefined, session);
    const leaves: RasterLeafSpec[] = [];
    for (const item of resolved) {
      const parentMat = item.ancestorMatrix ?? IDENTITY_MATRIX;
      const itemFrame = item.effectiveFrame ?? item.trackFrame ?? frame;
      collectRasterLeaves(item.activeClip, item.nodeKey, parentMat, itemFrame, frame, fps, leaves);
    }

    if (leaves.length > 0) {
      const { renderFrame } = await import("../renderer/engine.js");
      for (const spec of leaves) {
        const scoped = buildScopedRasterComposition(comp, spec.leaf, spec.ancestorMatrix, 1);
        const rendered = await renderFrame(scoped, spec.evalFrame, 0, { alpha: true, session });
        const png = rendered.canvas.toBuffer("image/png");
        rasterLayers.set(spec.nodeKey, `data:image/png;base64,${png.toString("base64")}`);
        recordDegradation({
          code: "CC2002",
          what: `svg layer "${spec.leaf.type}"`,
          reason: "clip cannot be expressed purely as vector paths",
          instead: "embedded rasterized PNG <image> fallback",
        });
      }
    }

    return buildSvgDocument(comp, frame, options, rasterLayers, resolved);
  } finally {
    ownSession?.dispose();
  }
}

function buildSvgDocument(
  comp: Composition,
  frame: number,
  options: SvgSerializerOptions,
  rasterLayers: Map<string, string>,
  preResolved?: readonly ResolvedFrameClip[],
): { readonly svg: string; readonly hybridClips: readonly string[] } {
  const width = comp.width || 1920;
  const height = comp.height || 1080;
  const precision = options.viewBoxPrecision ?? 3;
  const fps = comp.fps || 30;
  const defs: string[] = [];
  const counter = { value: 0 };
  const bg = colorToSvgFill(comp.background, defs, counter, "#000000");

  const resolved = preResolved ?? resolveRenderableFrameClips(comp, frame, width, height, undefined, options.session);
  const bctx: BuildContext = { comp, frame, fps, time: frame / fps, precision, options, defs, counter, rasterLayers, hybridClips: [] };
  const elements = [`<rect width="${width}" height="${height}" fill="${bg}" />`];
  for (const item of resolved) {
    const ancestor = item.ancestorMatrix ?? IDENTITY_MATRIX;
    const itemFrame = item.effectiveFrame ?? item.trackFrame ?? frame;
    const body = serializeClipNode(item.activeClip, item.nodeKey, bctx, ancestor, itemFrame);
    if (!body) continue;
    const ancAttr = matrixToSvgAttr(item.ancestorMatrix, precision);
    const trackOpAttr = item.trackOpacity < 1 ? ` opacity="${item.trackOpacity}"` : "";
    elements.push(ancAttr || trackOpAttr ? `<g${ancAttr}${trackOpAttr}>${body}</g>` : body);
  }
  const defsBlock = defs.length > 0 ? `\n  <defs>${defs.join("")}</defs>` : "";
  const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${defsBlock}\n  ${elements.join("\n  ")}\n</svg>`;
  return { svg: finalizeSvg(rawSvg, options, precision), hybridClips: bctx.hybridClips };
}
