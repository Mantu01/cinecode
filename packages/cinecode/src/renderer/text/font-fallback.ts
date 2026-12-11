import { Canvas, GlobalFonts } from "@napi-rs/canvas";
import { BUNDLED_FONT_FAMILIES, getRegisteredBundledFonts, registerBundledFonts } from "./bundled-fonts.js";
import type { TextStyle } from "./engine.js";
import { getRegisteredProjectFonts } from "./fonts.js";
import { graphemes } from "./segment.js";

export interface FontRun {
  readonly text: string;
  readonly fontFamily: string;
}

export interface FontFallbackEvent {
  readonly char: string;
  readonly codePoint: number;
  readonly primaryFamily: string;
  readonly resolvedFamily: string;
}

export const SYSTEM_DEVANAGARI_FONTS: readonly string[] = [
  "Noto Sans Devanagari",
  "Kohinoor Devanagari",
  "Nirmala UI",
  "Mangal",
  "Lohit Devanagari",
];

export const SYSTEM_ARABIC_FONTS: readonly string[] = [
  "Noto Sans Arabic",
  "Geeza Pro",
  "Tahoma",
  "Segoe UI",
  "Amiri",
];

export const SYSTEM_CJK_FONTS: readonly string[] = [
  "Noto Sans CJK SC",
  "Noto Sans CJK JP",
  "Noto Sans SC",
  "Noto Sans JP",
  "PingFang SC",
  "Hiragino Sans",
  "Meiryo",
  "Yu Gothic",
  "Microsoft YaHei",
  "Malgun Gothic",
  "SimSun",
];

export const SYSTEM_EMOJI_FONTS: readonly string[] = [
  "Apple Color Emoji",
  "Segoe UI Emoji",
  "Noto Color Emoji",
  "Segoe UI Symbol",
];

export const SYSTEM_GENERIC_FONTS: readonly string[] = ["DejaVu Sans", "Liberation Sans", "Arial", "Helvetica", "sans-serif"];

export const REPLACEMENT_GLYPH = "\uFFFD";

type DetectedScript = "Devanagari" | "Arabic" | "CJK" | "Emoji" | "Latin" | "Other";

const DEVANAGARI_SCRIPT_RE = /\p{Script=Devanagari}/u;
const ARABIC_SCRIPT_RE = /\p{Script=Arabic}/u;
const CJK_SCRIPT_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const EMOJI_CLUSTER_RE = /[\p{Extended_Pictographic}\u200D]/u;
const LATIN_GREEK_CYRILLIC_RE = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u;

const BUNDLED_SCRIPT_MAP: Readonly<Record<string, ReadonlySet<DetectedScript>>> = {
  "cinecode sans": new Set<DetectedScript>(["Latin", "Other"]),
  "space grotesk": new Set<DetectedScript>(["Latin", "Other"]),
  "cinecode mono": new Set<DetectedScript>(["Latin", "Other"]),
  "jetbrains mono": new Set<DetectedScript>(["Latin", "Other"]),
};

const GENERIC_CSS_ALIASES: Readonly<Record<string, string>> = {
  "sans-serif": "Cinecode Sans",
  serif: "Cinecode Sans",
  monospace: "Cinecode Mono",
};

const PUA_RE = /\p{Private_Use}/u;

function detectClusterScript(cluster: string): DetectedScript {
  if (EMOJI_CLUSTER_RE.test(cluster)) return "Emoji";
  if (DEVANAGARI_SCRIPT_RE.test(cluster)) return "Devanagari";
  if (ARABIC_SCRIPT_RE.test(cluster)) return "Arabic";
  if (CJK_SCRIPT_RE.test(cluster)) return "CJK";
  if (LATIN_GREEK_CYRILLIC_RE.test(cluster)) return "Latin";
  return "Other";
}

let measureCanvas: Canvas | null = null;
let measureCtx: ReturnType<Canvas["getContext"]> | null = null;
let systemFontsEnabled = false;

export function setUseSystemFonts(enabled: boolean): void {
  if (systemFontsEnabled !== enabled) {
    systemFontsEnabled = enabled;
    defaultResolver = null;
  }
}

export function getUseSystemFonts(): boolean {
  return systemFontsEnabled;
}

function getMeasureContext(): ReturnType<Canvas["getContext"]> {
  if (!measureCanvas) measureCanvas = new Canvas(8, 8);
  if (!measureCtx) measureCtx = measureCanvas.getContext("2d");
  return measureCtx;
}

function availableFamilySet(useSystemFonts: boolean): Set<string> {
  const available = new Set<string>();
  if (useSystemFonts) {
    for (const family of GlobalFonts.families) {
      available.add(family.family.toLowerCase());
    }
    return available;
  }
  for (const rec of getRegisteredBundledFonts()) available.add(rec.family.toLowerCase());
  for (const name of BUNDLED_FONT_FAMILIES) available.add(name.toLowerCase());
  for (const rec of getRegisteredProjectFonts()) available.add(rec.family.toLowerCase());
  return available;
}

function fontSpec(style: Pick<TextStyle, "fontStyle" | "fontWeight" | "fontSize">, family: string): string {
  return `${style.fontStyle} ${style.fontWeight} ${style.fontSize}px "${family}"`;
}

function isPlainSpace(cluster: string): boolean {
  return cluster.trim().length === 0;
}

const MAX_GLYPH_CACHE_ENTRIES = 4096;
const MAX_FAMILY_CACHE_ENTRIES = 4096;

function setBoundedLru<V>(map: Map<string, V>, key: string, value: V, limit: number): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

export class FontFallbackResolver {
  private readonly fallbackFamilies: readonly string[];
  private readonly emojiFamilies: readonly string[];
  private readonly availability: Set<string>;
  private readonly glyphCache = new Map<string, boolean>();
  private readonly familyCache = new Map<string, string>();
  private readonly events: FontFallbackEvent[] = [];
  private readonly warnOnFallback: boolean;
  private readonly useSystemFonts: boolean;
  private warnedFamilies = new Set<string>();

  constructor(
    options: {
      fallbackFamilies?: readonly string[];
      emojiFamilies?: readonly string[];
      warnOnFallback?: boolean;
      useSystemFonts?: boolean;
    } = {},
  ) {
    registerBundledFonts();
    this.useSystemFonts = options.useSystemFonts ?? systemFontsEnabled;
    const projectFamilies = getRegisteredProjectFonts().map((f) => f.family);
    const defaultFallbacks = this.useSystemFonts
      ? ["Cinecode Sans", "Space Grotesk", "Cinecode Mono", "JetBrains Mono", ...projectFamilies, ...SYSTEM_CJK_FONTS, ...SYSTEM_GENERIC_FONTS]
      : ["Cinecode Sans", "Space Grotesk", "Cinecode Mono", "JetBrains Mono", ...projectFamilies];
    this.fallbackFamilies = [...(options.fallbackFamilies ?? defaultFallbacks)];
    this.emojiFamilies = [...(options.emojiFamilies ?? (this.useSystemFonts ? [...SYSTEM_EMOJI_FONTS] : []))];
    this.availability = availableFamilySet(this.useSystemFonts);
    this.warnOnFallback = options.warnOnFallback !== false;
  }

  isAvailable(family: string): boolean {
    const normalized = family.toLowerCase().trim();
    if (normalized === "sans-serif" || normalized === "serif" || normalized === "monospace") return true;
    return this.availability.has(normalized);
  }

  private hasGlyph(family: string, cluster: string, style: Pick<TextStyle, "fontStyle" | "fontWeight" | "fontSize">): boolean {
    if (PUA_RE.test(cluster)) return false;
    const normalized = family.toLowerCase().trim();
    const script = detectClusterScript(cluster);
    const bundledScripts = BUNDLED_SCRIPT_MAP[normalized];
    if (bundledScripts && !bundledScripts.has(script)) return false;
    if ((normalized === "sans-serif" || normalized === "serif" || normalized === "monospace") && script !== "Latin" && script !== "Other") {
      return false;
    }

    const measureFamily = !this.useSystemFonts && GENERIC_CSS_ALIASES[normalized] ? GENERIC_CSS_ALIASES[normalized]! : family;
    const key = `${normalized}|${style.fontWeight}|${style.fontStyle}|${cluster}`;
    const cached = this.glyphCache.get(key);
    if (cached !== undefined) {
      setBoundedLru(this.glyphCache, key, cached, MAX_GLYPH_CACHE_ENTRIES);
      return cached;
    }
    const ctx = getMeasureContext();
    ctx.font = fontSpec(style, measureFamily);
    const width = ctx.measureText(cluster).width;
    const result = Number.isFinite(width) && width > 0;
    setBoundedLru(this.glyphCache, key, result, MAX_GLYPH_CACHE_ENTRIES);
    return result;
  }

  private chainFor(cluster: string, primary: string): readonly string[] {
    const script = detectClusterScript(cluster);
    const chain: string[] = [primary];
    if (script === "Emoji") {
      chain.push(...this.emojiFamilies);
    } else if (script === "Devanagari" && this.useSystemFonts) {
      chain.push(...SYSTEM_DEVANAGARI_FONTS);
    } else if (script === "Arabic" && this.useSystemFonts) {
      chain.push(...SYSTEM_ARABIC_FONTS);
    } else if (script === "CJK" && this.useSystemFonts) {
      chain.push(...SYSTEM_CJK_FONTS);
    } else {
      chain.push("Cinecode Sans", "Space Grotesk");
    }
    chain.push(...this.fallbackFamilies);
    return chain;
  }

  resolveFamily(style: Pick<TextStyle, "fontFamily" | "fontStyle" | "fontWeight" | "fontSize">, cluster: string): string {
    const primary = style.fontFamily;
    if (isPlainSpace(cluster) || cluster === "\n") return primary;
    const cacheKey = `${primary}|${style.fontWeight}|${style.fontStyle}|${cluster}`;
    const cached = this.familyCache.get(cacheKey);
    if (cached !== undefined) {
      setBoundedLru(this.familyCache, cacheKey, cached, MAX_FAMILY_CACHE_ENTRIES);
      return cached;
    }

    let resolved = primary;
    if (!this.isAvailable(primary) || !this.hasGlyph(primary, cluster, style)) {
      resolved = REPLACEMENT_GLYPH;
      for (const candidate of this.chainFor(cluster, primary)) {
        if (candidate === primary) continue;
        if (!this.isAvailable(candidate)) continue;
        if (!this.hasGlyph(candidate, cluster, style)) continue;
        resolved = candidate;
        break;
      }
      const codePoint = cluster.codePointAt(0) ?? 0;
      this.events.push({ char: cluster, codePoint, primaryFamily: primary, resolvedFamily: resolved });
      if (this.warnOnFallback) this.warnedFamilies.add(primary);
    }
    setBoundedLru(this.familyCache, cacheKey, resolved, MAX_FAMILY_CACHE_ENTRIES);
    return resolved;
  }

  segment(text: string, style: Pick<TextStyle, "fontFamily" | "fontStyle" | "fontWeight" | "fontSize" | "lang">): FontRun[] {
    const runs: { text: string; fontFamily: string }[] = [];
    for (const cluster of graphemes(text, style.lang)) {
      const family = this.resolveFamily(style, cluster);
      const last = runs[runs.length - 1];
      if (last && last.fontFamily === family) {
        runs[runs.length - 1] = { text: last.text + cluster, fontFamily: family };
      } else {
        runs.push({ text: cluster, fontFamily: family });
      }
    }
    return runs;
  }

  private renderFamily(family: string): string {
    if (!this.useSystemFonts) {
      const alias = GENERIC_CSS_ALIASES[family.toLowerCase().trim()];
      if (alias) return alias;
    }
    return family;
  }

  measure(style: Pick<TextStyle, "fontFamily" | "fontStyle" | "fontWeight" | "fontSize" | "lang">, text: string): number {
    const ctx = getMeasureContext();
    let width = 0;
    for (const run of this.segment(text, style)) {
      ctx.font = fontSpec(style, this.renderFamily(run.fontFamily));
      width += ctx.measureText(run.text).width;
    }
    return width;
  }

  missingGlyphs(style: Pick<TextStyle, "fontFamily" | "fontStyle" | "fontWeight" | "fontSize" | "lang">, text: string): string[] {
    const missing: string[] = [];
    for (const cluster of graphemes(text, style.lang)) {
      if (isPlainSpace(cluster)) continue;
      if (!this.isAvailable(style.fontFamily) || this.resolveFamily(style, cluster) === REPLACEMENT_GLYPH) {
        if (!missing.includes(cluster)) missing.push(cluster);
      }
    }
    return missing;
  }

  getEvents(): readonly FontFallbackEvent[] {
    return this.events;
  }

  clearEvents(): void {
    this.events.length = 0;
    this.warnedFamilies.clear();
  }

  flushWarnings(): string | null {
    if (this.events.length === 0) return null;
    const families = [...this.warnedFamilies];
    const sample = this.events.slice(0, 6).map((event) => `U+${event.codePoint.toString(16).toUpperCase().padStart(4, "0")} -> ${event.resolvedFamily}`);
    const summary = [
      `[CC3006] ${this.events.length} glyph fallback event(s) across ${families.length} font family(ies) this render`,
      families.length > 0 ? `families: ${families.join(", ")}` : "",
      sample.length > 0 ? `samples: ${sample.join(", ")}` : "",
      this.events.length > sample.length ? `... ${this.events.length - sample.length} more` : "",
    ].filter((line) => line.length > 0);
    this.clearEvents();
    return summary.join("\n");
  }
}

let defaultResolver: FontFallbackResolver | null = null;

export function getDefaultFontFallbackResolver(): FontFallbackResolver {
  if (!defaultResolver) defaultResolver = new FontFallbackResolver();
  return defaultResolver;
}

export function flushFontFallbackWarnings(): string | null {
  return defaultResolver ? defaultResolver.flushWarnings() : null;
}

export function resetFontFallbackResolver(): void {
  defaultResolver = null;
}
