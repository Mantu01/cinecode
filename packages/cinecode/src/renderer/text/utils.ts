import { Canvas, type SKRSContext2D } from "@napi-rs/canvas";

const graphemeSegmenters = new Map<string, Intl.Segmenter>();
const wordSegmenters = new Map<string, Intl.Segmenter>();

function getGraphemeSegmenter(locale = "und"): Intl.Segmenter {
  let segmenter = graphemeSegmenters.get(locale);
  if (!segmenter) {
    segmenter = new Intl.Segmenter(locale, { granularity: "grapheme" });
    graphemeSegmenters.set(locale, segmenter);
  }
  return segmenter;
}

function getWordSegmenter(locale = "und"): Intl.Segmenter {
  let segmenter = wordSegmenters.get(locale);
  if (!segmenter) {
    segmenter = new Intl.Segmenter(locale, { granularity: "word" });
    wordSegmenters.set(locale, segmenter);
  }
  return segmenter;
}

export function graphemes(text: string, locale?: string): string[] {
  if (text.length === 0) return [];
  const result: string[] = [];
  for (const part of getGraphemeSegmenter(locale).segment(text)) {
    result.push(part.segment);
  }
  return result;
}

export function words(text: string, locale?: string): string[] {
  if (text.length === 0) return [];
  const result: string[] = [];
  for (const part of getWordSegmenter(locale).segment(text)) {
    if (part.isWordLike) {
      result.push(part.segment);
    }
  }
  return result;
}

const CURSIVE_SCRIPT_RE = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Mongolian}]/u;

export function hasCursiveScript(text: string): boolean {
  return CURSIVE_SCRIPT_RE.test(text);
}

type ScriptRange = readonly [number, number];

const DEVANAGARI_RANGES: readonly ScriptRange[] = [[0x0900, 0x097f], [0xa8e0, 0xa8ff]];
const ARABIC_RANGES: readonly ScriptRange[] = [[0x0600, 0x06ff], [0x0750, 0x077f], [0x08a0, 0x08ff], [0xfb50, 0xfdff], [0xfe70, 0xfeff]];
const HEBREW_RANGES: readonly ScriptRange[] = [[0x0590, 0x05ff], [0xfb1d, 0xfb4f]];

function matchesScript(grapheme: string, ranges: readonly ScriptRange[]): boolean {
  for (let i = 0; i < grapheme.length; ) {
    const cp = grapheme.codePointAt(i);
    if (cp === undefined) break;
    for (const [lo, hi] of ranges) {
      if (cp >= lo && cp <= hi) return true;
    }
    i += cp > 0xffff ? 2 : 1;
  }
  return false;
}

export function deriveScriptLang(text: string): string | undefined {
  let hi = 0;
  let ar = 0;
  let he = 0;
  for (const ch of graphemes(text)) {
    if (matchesScript(ch, DEVANAGARI_RANGES)) hi += 1;
    else if (matchesScript(ch, ARABIC_RANGES)) ar += 1;
    else if (matchesScript(ch, HEBREW_RANGES)) he += 1;
  }
  const max = Math.max(hi, ar, he);
  if (max === 0) return undefined;
  const winners: string[] = [];
  if (hi === max) winners.push("hi");
  if (ar === max) winners.push("ar");
  if (he === max) winners.push("he");
  return winners.length === 1 ? winners[0] : undefined;
}

export function resolveTextLang(text: string, clipLang?: string, compositionLang?: string): string {
  const explicit = clipLang?.trim();
  if (explicit) return explicit;
  const derived = deriveScriptLang(text);
  if (derived) return derived;
  const compDefault = compositionLang?.trim();
  if (compDefault) return compDefault;
  return "en";
}

export interface TextMeasureStyle {
  readonly fontFamily?: string;
  readonly fontWeight?: number | string;
  readonly fontStyle?: string;
  readonly fontSize: number;
  readonly letterSpacing?: number;
  readonly lang?: string;
}

export interface TextLetter {
  readonly ch: string;
  readonly x: number;
  readonly width: number;
  readonly center: number;
}

export interface TextLetterLayout {
  readonly totalWidth: number;
  readonly letters: readonly TextLetter[];
}

let measureContext: SKRSContext2D | null = null;

function context(): SKRSContext2D {
  if (!measureContext) {
    measureContext = new Canvas(1, 1).getContext("2d");
  }
  return measureContext;
}

function fontString(style: TextMeasureStyle): string {
  const family = style.fontFamily ?? "Arial";
  const weight = style.fontWeight ?? "normal";
  const posture = style.fontStyle ?? "normal";
  return `${posture} ${weight} ${style.fontSize}px "${family}"`;
}

export function measureTextWidth(text: string, style: TextMeasureStyle): number {
  const ctx = context();
  ctx.font = fontString(style);
  const spacing = style.letterSpacing ?? 0;
  const clusters = graphemes(text, style.lang);
  let width = 0;
  for (const ch of clusters) width += ctx.measureText(ch).width + spacing;
  if (clusters.length > 0) width -= spacing;
  return width;
}

export function layoutTextLetters(word: string, style: TextMeasureStyle): TextLetterLayout {
  const ctx = context();
  ctx.font = fontString(style);
  const spacing = style.letterSpacing ?? 0;
  const letters: TextLetter[] = [];
  let x = 0;
  for (const ch of graphemes(word, style.lang)) {
    const width = ctx.measureText(ch).width;
    letters.push({ ch, x, width, center: x + width / 2 });
    x += width + spacing;
  }
  const totalWidth = letters.length > 0 ? x - spacing : 0;
  return { totalWidth, letters };
}
