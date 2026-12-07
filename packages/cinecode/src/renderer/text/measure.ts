import { Canvas } from "@napi-rs/canvas";
import type { SKRSContext2D } from "@napi-rs/canvas";
import { graphemes } from "./segment.js";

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
