import { enforceMinimumVisemeDwell } from "./viseme-dwell.js";
export { enforceMinimumVisemeDwell };
export type VisemeCode = "rest" | "AI" | "E" | "U" | "O" | "MBP" | "FV" | "L" | "WQ" | "TH";

export const VISEME_CODES: readonly VisemeCode[] = Object.freeze([
  "rest",
  "AI",
  "E",
  "U",
  "O",
  "MBP",
  "FV",
  "L",
  "WQ",
  "TH",
]);

const VISEME_INDEX: Readonly<Record<VisemeCode, number>> = {
  rest: 0,
  AI: 1,
  E: 2,
  U: 3,
  O: 4,
  MBP: 5,
  FV: 6,
  L: 7,
  WQ: 8,
  TH: 9,
};

const VISEME_OPENNESS: Readonly<Record<VisemeCode, number>> = {
  rest: 0,
  MBP: 0.05,
  FV: 0.25,
  TH: 0.35,
  WQ: 0.4,
  L: 0.45,
  U: 0.5,
  E: 0.65,
  O: 0.85,
  AI: 1,
};

export interface PhonemeToken {
  readonly phoneme: string;
  readonly grapheme: string;
  readonly viseme: VisemeCode;
  readonly weight: number;
  readonly stressed: boolean;
  readonly isPause?: boolean;
}

export interface PhonemeVisemeCue {
  readonly text: string;
  readonly phoneme: string;
  readonly word?: string;
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly viseme: VisemeCode;
  readonly index: number;
  readonly openAmount: number;
}

export interface LipSyncBuildOptions {
  readonly fps?: number;
  readonly minDwellFrames?: number;
  readonly coalesceDuplicates?: boolean;
}

const DIGRAPH_RULES: ReadonlyArray<readonly [string, string, VisemeCode, number, boolean]> = [
  ["tch", "CH", "E", 0.8, false],
  ["dge", "JH", "E", 0.75, false],
  ["igh", "AY", "AI", 1.8, true],
  ["eau", "OW", "O", 1.75, true],
  ["oo", "UW", "U", 1.75, true],
  ["ee", "IY", "E", 1.75, true],
  ["ea", "IY", "E", 1.7, true],
  ["ie", "IY", "E", 1.65, true],
  ["ei", "EY", "E", 1.65, true],
  ["ey", "EY", "E", 1.65, true],
  ["ai", "EY", "AI", 1.7, true],
  ["ay", "EY", "AI", 1.7, true],
  ["oi", "OY", "O", 1.75, true],
  ["oy", "OY", "O", 1.75, true],
  ["ou", "AW", "U", 1.7, true],
  ["ow", "OW", "O", 1.7, true],
  ["au", "AO", "O", 1.7, true],
  ["aw", "AO", "O", 1.7, true],
  ["oa", "OW", "O", 1.75, true],
  ["ue", "UW", "U", 1.65, true],
  ["ui", "UW", "U", 1.65, true],
  ["ew", "UW", "U", 1.65, true],
  ["th", "TH", "TH", 0.85, false],
  ["sh", "SH", "E", 0.8, false],
  ["ch", "CH", "E", 0.8, false],
  ["ph", "F", "FV", 0.8, false],
  ["qu", "KW", "WQ", 0.85, false],
  ["wh", "W", "WQ", 0.85, false],
  ["ng", "NG", "E", 0.7, false],
  ["ck", "K", "E", 0.65, false],
  ["kn", "N", "L", 0.7, false],
  ["wr", "R", "WQ", 0.75, false],
];

const SINGLE_PHONEME_RULES: Readonly<Record<string, readonly [string, VisemeCode, number, boolean]>> = {
  a: ["AA", "AI", 1.5, true],
  e: ["EH", "E", 1.4, true],
  i: ["IH", "E", 1.35, true],
  o: ["OW", "O", 1.55, true],
  u: ["UH", "U", 1.45, true],
  y: ["IY", "E", 1.25, true],
  p: ["P", "MBP", 0.75, false],
  b: ["B", "MBP", 0.75, false],
  m: ["M", "MBP", 0.8, false],
  f: ["F", "FV", 0.8, false],
  v: ["V", "FV", 0.8, false],
  l: ["L", "L", 0.85, false],
  r: ["R", "L", 0.85, false],
  w: ["W", "WQ", 0.85, false],
  q: ["K", "WQ", 0.75, false],
  c: ["K", "E", 0.65, false],
  d: ["D", "E", 0.65, false],
  g: ["G", "E", 0.65, false],
  h: ["HH", "E", 0.6, false],
  j: ["JH", "E", 0.7, false],
  k: ["K", "E", 0.65, false],
  n: ["N", "L", 0.7, false],
  s: ["S", "E", 0.7, false],
  t: ["T", "TH", 0.65, false],
  x: ["KS", "E", 0.75, false],
  z: ["Z", "E", 0.7, false],
};

const PAUSE_WEIGHT_BY_PUNCTUATION: Readonly<Record<string, number>> = {
  ",": 1.35,
  ";": 1.6,
  ":": 1.6,
  ".": 2.2,
  "!": 2.2,
  "?": 2.3,
  "—": 1.5,
};

const VOWEL_LETTER_RE = /[aeiouy]/;

/** Maps a viseme code (or legacy single-letter code) onto the Preston Blair set `0..9`. */
export function normalizeVisemeCode(viseme: string): VisemeCode {
  if ((VISEME_CODES as readonly string[]).includes(viseme)) {
    return viseme as VisemeCode;
  }
  const upper = viseme.toUpperCase();
  if (upper === "AA" || upper === "AY" || upper === "AI" || upper === "AE") return "AI";
  if (upper === "PP" || upper === "MBP" || upper === "P" || upper === "B" || upper === "M") return "MBP";
  if (upper === "FF" || upper === "FV" || upper === "F" || upper === "V") return "FV";
  if (upper === "NN" || upper === "RR" || upper === "L" || upper === "R") return "L";
  if (upper === "WQ" || upper === "W" || upper === "Q") return "WQ";
  if (upper === "TH" || upper === "DH" || upper === "DD") return "TH";
  if (upper === "O" || upper === "OW" || upper === "AO" || upper === "OY") return "O";
  if (upper === "U" || upper === "UW" || upper === "UH" || upper === "AW") return "U";
  if (upper === "E" || upper === "EH" || upper === "IY" || upper === "I" || upper === "SS" || upper === "KK" || upper === "JJ" || upper === "HH" || upper === "KS") return "E";
  return "rest";
}

export function visemeIndex(viseme: string): number {
  return VISEME_INDEX[normalizeVisemeCode(viseme)];
}

export function visemeOpenAmount(viseme: string): number {
  return VISEME_OPENNESS[normalizeVisemeCode(viseme)];
}

export function phonemeToViseme(phoneme: string): VisemeCode {
  return normalizeVisemeCode(phoneme);
}

/** Rule-based English grapheme-to-phoneme tokenizer with silent `-e` and vowel stress weights. */
export function tokenizeGraphemes(word: string): readonly PhonemeToken[] {
  const clean = word.toLowerCase().replace(/[^a-z0-9']/g, "");
  if (clean.length === 0) return [];
  const hasInternalVowel = clean.length > 2 && VOWEL_LETTER_RE.test(clean.slice(0, -1));
  const tokens: PhonemeToken[] = [];
  let i = 0;

  while (i < clean.length) {
    if (clean[i] === "'") {
      i += 1;
      continue;
    }
    if (i === clean.length - 1 && clean[i] === "e" && hasInternalVowel && !clean.endsWith("ee") && !clean.endsWith("le")) {
      break;
    }
    const digit = clean[i]!;
    if (digit >= "0" && digit <= "9") {
      tokens.push({ phoneme: "AH", grapheme: digit, viseme: "AI", weight: 1.2, stressed: true });
      i += 1;
      continue;
    }
    let matchedDigraph = false;
    for (const [pattern, phoneme, viseme, weight, stressed] of DIGRAPH_RULES) {
      if (clean.startsWith(pattern, i)) {
        tokens.push({ phoneme, grapheme: pattern, viseme, weight, stressed });
        i += pattern.length;
        matchedDigraph = true;
        break;
      }
    }
    if (matchedDigraph) continue;

    const ch = clean[i]!;
    if (ch === clean[i + 1]) {
      i += 1;
      continue;
    }
    if (ch === "y" && i === clean.length - 1 && clean.length <= 3 && !VOWEL_LETTER_RE.test(clean.slice(0, -1))) {
      tokens.push({ phoneme: "AY", grapheme: "y", viseme: "AI", weight: 1.65, stressed: true });
      i += 1;
      continue;
    }
    const single = SINGLE_PHONEME_RULES[ch];
    if (single) {
      tokens.push({ phoneme: single[0], grapheme: ch, viseme: single[1], weight: single[2], stressed: single[3] });
    }
    i += 1;
  }
  return tokens;
}

export function dominantVisemeForWord(word: string): VisemeCode {
  const tokens = tokenizeGraphemes(word);
  if (tokens.length === 0) return "rest";
  let best = tokens[0]!;
  for (const token of tokens) {
    if (token.stressed && (!best.stressed || token.weight > best.weight)) {
      best = token;
    }
  }
  return best.viseme;
}

interface RawPiece {
  readonly text: string;
  readonly word: string;
  readonly token: PhonemeToken;
}

function splitWordAndPause(chunk: string): { readonly word: string; readonly pauseWeight: number; readonly punct: string } {
  const match = /^(.*?)([,;:.!?—]+)$/.exec(chunk);
  if (!match) return { word: chunk, pauseWeight: 0, punct: "" };
  const punct = match[2]!;
  const pauseWeight = PAUSE_WEIGHT_BY_PUNCTUATION[punct[punct.length - 1]!] ?? 0;
  return { word: match[1]!, pauseWeight, punct };
}

/** Expands phrase text into stress-weighted G2P phoneme/viseme boundaries with punctuation holds. */
export function buildPhonemeBoundaries(
  text: string,
  startSeconds: number,
  durationSeconds: number,
  options: LipSyncBuildOptions = {},
): readonly PhonemeVisemeCue[] {
  const chunks = text.trim().split(/\s+/).filter(Boolean);
  if (chunks.length === 0 || durationSeconds <= 0) return [];

  const pieces: RawPiece[] = [];
  for (const chunk of chunks) {
    const { word, pauseWeight, punct } = splitWordAndPause(chunk);
    const tokens = tokenizeGraphemes(word);
    for (const token of tokens) {
      pieces.push({ text: token.grapheme, word, token });
    }
    if (pauseWeight > 0) {
      pieces.push({
        text: punct,
        word: word || chunk,
        token: { phoneme: "SIL", grapheme: punct, viseme: "rest", weight: pauseWeight, stressed: false, isPause: true },
      });
    }
  }
  if (pieces.length === 0) return [];

  const totalWeight = pieces.reduce((acc, item) => acc + item.token.weight, 0) || 1;
  const rawCues: PhonemeVisemeCue[] = [];
  let cursor = startSeconds;
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]!;
    const span = i === pieces.length - 1
      ? Math.max(0, startSeconds + durationSeconds - cursor)
      : durationSeconds * (piece.token.weight / totalWeight);
    const viseme = piece.token.viseme;
    rawCues.push({
      text: piece.text,
      phoneme: piece.token.phoneme,
      word: piece.word,
      startSeconds: cursor,
      endSeconds: cursor + span,
      viseme,
      index: visemeIndex(viseme),
      openAmount: visemeOpenAmount(viseme),
    });
    cursor += span;
  }

  return enforceMinimumVisemeDwell(
    rawCues,
    options.fps ?? 24,
    options.minDwellFrames ?? 2,
    options.coalesceDuplicates ?? true,
  );
}
