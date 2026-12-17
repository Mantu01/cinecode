import { readFileSync } from "node:fs";
import { bundledFontPath } from "../renderer/text/bundled-fonts.js";

let hbPromise: Promise<typeof import("harfbuzzjs")> | null = null;
const fontBytesCache = new Map<string, Uint8Array>();

export function loadHarfBuzz(): Promise<typeof import("harfbuzzjs")> {
  if (!hbPromise) hbPromise = import("harfbuzzjs");
  return hbPromise;
}

export function readFontBytes(fontPath: string): Uint8Array {
  let bytes = fontBytesCache.get(fontPath);
  if (!bytes) {
    bytes = readFileSync(fontPath);
    fontBytesCache.set(fontPath, bytes);
  }
  return bytes;
}

export function resolveUnicodeFontPath(
  text: string,
  fontFamily?: string,
  fallbackSans = false,
): string | undefined {
  if (fontFamily) {
    const bundled = bundledFontPath(fontFamily);
    if (bundled) return bundled;
  }
  if (/[\p{Extended_Pictographic}\u200D]/u.test(text)) return bundledFontPath("Cinecode Emoji");
  if (/\p{Script=Devanagari}/u.test(text)) return bundledFontPath("Cinecode Sans Devanagari");
  if (/\p{Script=Arabic}/u.test(text)) return bundledFontPath("Cinecode Sans Arabic");
  return fallbackSans
    ? bundledFontPath("Cinecode Sans") ?? bundledFontPath("Space Grotesk")
    : bundledFontPath("Cinecode Sans");
}

export interface HarfBuzzShapeGlyph {
  readonly codepoint: number;
  readonly xAdvance?: number;
  readonly yAdvance?: number;
  readonly xOffset?: number;
  readonly yOffset?: number;
}

export interface HarfBuzzShapeFont {
  glyphToJson(glyphId: number): readonly { type: string; values: readonly number[] }[];
}

const fontHandleCache = new Map<string, { readonly blob: unknown; readonly face: unknown; readonly font: unknown; readonly upem: number }>();

/** Shapes text cleanly with cached HarfBuzz font handles across calls. */
export async function withHarfBuzzShapedText<T>(
  text: string,
  fontPath: string,
  callback: (glyphs: readonly HarfBuzzShapeGlyph[], font: HarfBuzzShapeFont, upem: number) => T,
): Promise<T> {
  const hb = await loadHarfBuzz();
  let cached = fontHandleCache.get(fontPath);
  if (!cached) {
    const bytes = readFontBytes(fontPath);
    const blob = new hb.Blob(bytes);
    const face = new hb.Face(blob, 0);
    const font = new hb.Font(face);
    cached = { blob, face, font, upem: face.upem || 1000 };
    fontHandleCache.set(fontPath, cached);
  }
  const buf = new hb.Buffer();
  buf.addText(text);
  buf.guessSegmentProperties();
  hb.shape(cached.font as InstanceType<typeof hb.Font>, buf);
  const glyphs = buf.getGlyphInfosAndPositions() as readonly HarfBuzzShapeGlyph[];
  return callback(glyphs, cached.font as HarfBuzzShapeFont, cached.upem);
}
