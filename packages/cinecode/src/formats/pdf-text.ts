import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { parseColor } from "../renderer/color/parse.js";
import type { ColorValue, Paint } from "../core/types/index.js";
import { resolveUnicodeFontPath, withHarfBuzzShapedText } from "../shared/harfbuzz.js";

const pdfFontCache = new WeakMap<PDFDocument, Map<StandardFonts, PDFFont>>();

export async function getEmbeddedFont(pdfDoc: PDFDocument, name: StandardFonts): Promise<PDFFont> {
  let perDoc = pdfFontCache.get(pdfDoc);
  if (!perDoc) {
    perDoc = new Map();
    pdfFontCache.set(pdfDoc, perDoc);
  }
  let font = perDoc.get(name);
  if (!font) {
    font = await pdfDoc.embedFont(name);
    perDoc.set(name, font);
  }
  return font;
}

export function resolvePdfColorHex(color: ColorValue | undefined): string | undefined {
  if (!color) return undefined;
  if (typeof color === "string") return color;
  const paint = color as Paint;
  if (paint.type === "solid") return paint.color;
  if ("stops" in paint && paint.stops.length > 0) return paint.stops[0]?.color;
  return undefined;
}

export function standardFont(family?: string, weight?: number | string): StandardFonts {
  const f = (family ?? "").toLowerCase();
  const isBold = weight === "bold" || (typeof weight === "number" && weight >= 600);
  if (f.includes("mono") || f.includes("courier") || f.includes("jetbrains")) {
    return isBold ? StandardFonts.CourierBold : StandardFonts.Courier;
  }
  if (f.includes("serif") || f.includes("times")) {
    return isBold ? StandardFonts.TimesRomanBold : StandardFonts.TimesRoman;
  }
  return isBold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica;
}

export function hexToRgba(hex: string): { readonly color: ReturnType<typeof rgb>; readonly alpha: number } {
  const color = parseColor(hex);
  return { color: rgb(color.r / 255, color.g / 255, color.b / 255), alpha: color.a };
}

export function hexToRgb(hex: string): ReturnType<typeof rgb> {
  return hexToRgba(hex).color;
}

function formatGlyphCommands(
  commands: readonly { type: string; values: readonly number[] }[],
  offsetX: number,
  baselineY: number,
  scale: number,
): string {
  const parts: string[] = [];
  const px = (vx: number): string => (offsetX + vx * scale).toFixed(3);
  const py = (vy: number): string => (baselineY - vy * scale).toFixed(3);
  for (const cmd of commands) {
    const v = cmd.values;
    if ((cmd.type === "M" || cmd.type === "L") && v.length >= 2) {
      parts.push(`${cmd.type} ${px(v[0]!)} ${py(v[1]!)}`);
    } else if (cmd.type === "Q" && v.length >= 4) {
      parts.push(`Q ${px(v[0]!)} ${py(v[1]!)} ${px(v[2]!)} ${py(v[3]!)}`);
    } else if (cmd.type === "C" && v.length >= 6) {
      parts.push(`C ${px(v[0]!)} ${py(v[1]!)} ${px(v[2]!)} ${py(v[3]!)} ${px(v[4]!)} ${py(v[5]!)}`);
    } else if (cmd.type === "Z") {
      parts.push("Z");
    }
  }
  return parts.join(" ");
}

/** Shapes text with HarfBuzz using a bundled TrueType font and draws vector glyph outlines into PDF. */
export async function drawUnicodeTextAsVectorPath(
  page: PDFPage,
  text: string,
  options: {
    readonly x: number;
    readonly topY: number;
    readonly size: number;
    readonly pageHeight: number;
    readonly fontFamily?: string;
    readonly align?: "left" | "center" | "right";
    readonly color: ReturnType<typeof rgb>;
    readonly opacity: number;
  },
): Promise<boolean> {
  const fontPath = resolveUnicodeFontPath(text, options.fontFamily, true);
  if (!fontPath) return false;
  try {
    const built = await withHarfBuzzShapedText(text, fontPath, (glyphs, font, upem) => {
      const scale = options.size / upem;
      let totalAdvance = 0;
      for (const g of glyphs) totalAdvance += (g.xAdvance ?? 0) * scale;
      const alignOffset =
        options.align === "center" ? -totalAdvance * 0.5 : options.align === "right" ? -totalAdvance : 0;

      let cursorX = 0;
      let cursorY = 0;
      const pathChunks: string[] = [];
      for (const g of glyphs) {
        const gx = cursorX + (g.xOffset ?? 0) * scale;
        const gy = options.size - (cursorY + (g.yOffset ?? 0) * scale);
        const json = font.glyphToJson(g.codepoint);
        if (json.length > 0) {
          const d = formatGlyphCommands(json, gx, gy, scale);
          if (d.length > 0) pathChunks.push(d);
        }
        cursorX += (g.xAdvance ?? 0) * scale;
        cursorY += (g.yAdvance ?? 0) * scale;
      }
      return pathChunks.length > 0 ? { d: pathChunks.join(" "), alignOffset } : null;
    });
    if (!built) return false;

    page.drawSvgPath(built.d, {
      x: options.x + built.alignOffset,
      y: options.pageHeight - options.topY,
      color: options.color,
      opacity: options.opacity,
    });
    return true;
  // Note: handled: if font shaping fails for a broken font, caller handles error
  } catch {
    return false;
  }
}

