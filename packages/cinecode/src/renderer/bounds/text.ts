import { Canvas } from "@napi-rs/canvas";
import type { SKRSContext2D } from "@napi-rs/canvas";
import type { TextClip } from "../../core/types/index.js";
import { prepareText, type TextStyle } from "../text/engine.js";
import { resolveTextLang } from "../text/lang.js";
import { strokeMargin } from "./margins.js";
import type { BoundsContext, ContentBox } from "./types.js";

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
