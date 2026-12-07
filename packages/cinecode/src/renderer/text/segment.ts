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
