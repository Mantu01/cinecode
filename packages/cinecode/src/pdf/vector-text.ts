import { readFileSync } from "node:fs";
import type { PDFPage, rgb } from "pdf-lib";
import { getBundledFontPath } from "../renderer/text/bundled-fonts.js";

let hbPromise: Promise<typeof import("harfbuzzjs")> | null = null;
const fontBytesCache = new Map<string, Uint8Array>();

function loadHarfBuzz(): Promise<typeof import("harfbuzzjs")> {
  if (!hbPromise) hbPromise = import("harfbuzzjs");
  return hbPromise;
}

function readFontBytes(fontPath: string): Uint8Array {
  let bytes = fontBytesCache.get(fontPath);
  if (!bytes) {
    bytes = readFileSync(fontPath);
    fontBytesCache.set(fontPath, bytes);
  }
  return bytes;
}

function resolveUnicodeFontPath(text: string, fontFamily?: string): string | undefined {
  if (fontFamily) {
    const bundled = getBundledFontPath(fontFamily);
    if (bundled) return bundled;
  }
  if (/[\p{Extended_Pictographic}\u200D]/u.test(text)) return getBundledFontPath("Cinecode Emoji");
  if (/\p{Script=Devanagari}/u.test(text)) return getBundledFontPath("Cinecode Sans Devanagari");
  if (/\p{Script=Arabic}/u.test(text)) return getBundledFontPath("Cinecode Sans Arabic");
  return getBundledFontPath("Cinecode Sans") ?? getBundledFontPath("Space Grotesk");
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
  const fontPath = resolveUnicodeFontPath(text, options.fontFamily);
  if (!fontPath) return false;
  try {
    const hb = await loadHarfBuzz();
    const bytes = readFontBytes(fontPath);
    const blob = new hb.Blob(bytes);
    const face = new hb.Face(blob, 0);
    const font = new hb.Font(face);
    const buf = new hb.Buffer();
    const scale = options.size / (face.upem || 1000);
    buf.addText(text);
    buf.guessSegmentProperties();
    hb.shape(font, buf);
    const glyphs = buf.getGlyphInfosAndPositions();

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
    if (pathChunks.length === 0) return false;

    page.drawSvgPath(pathChunks.join(" "), {
      x: options.x + alignOffset,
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

