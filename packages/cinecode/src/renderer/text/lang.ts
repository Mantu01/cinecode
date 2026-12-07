import { graphemes } from "./segment.js";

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
