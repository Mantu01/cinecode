import { random } from "../core/random/prng.js";
import {
  alpha,
  linearToSrgb,
  mixColors,
  mixHexColors,
  oklabToLinearRgb,
  oklabToRgbBytes,
  parseColor,
  rgbToHex,
  rgbToOklab,
  srgbToLinear,
  toHexString,
  type Rgba,
} from "../shared/color.js";

export {
  alpha,
  linearToSrgb,
  mixColors,
  mixHexColors,
  oklabToLinearRgb,
  oklabToRgbBytes,
  parseColor,
  rgbToHex,
  rgbToOklab,
  srgbToLinear,
  toHexString,
  type Rgba,
};

export interface Oklch {
  readonly l: number;
  readonly c: number;
  readonly h: number;
  readonly a?: number;
}

export interface RampOptions {
  readonly hueShift?: number;
  readonly chromaScale?: number;
}

export interface ShadeRamp {
  readonly base: string;
  readonly shade: string;
  readonly highlight: string;
}

export interface OutlineRule {
  readonly darken?: number;
  readonly desaturate?: number;
  readonly black?: boolean;
}

export interface ColorJitter {
  readonly hue?: number;
  readonly lightness?: number;
  readonly chroma?: number;
}

export type ContrastLevel = "AA" | "AA-large" | "AAA";

export interface UiColorRoles {
  readonly background?: string;
  readonly foreground?: string;
  readonly primary?: string;
  readonly primaryForeground?: string;
  readonly secondary?: string;
  readonly secondaryForeground?: string;
  readonly muted?: string;
  readonly mutedForeground?: string;
  readonly accent?: string;
  readonly accentForeground?: string;
  readonly destructive?: string;
  readonly destructiveForeground?: string;
  readonly border?: string;
  readonly ring?: string;
}

export type ColorTokenTree = {
  readonly [key: string]: string | ColorTokenTree | undefined;
};

const RAMP_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
const RAMP_LIGHTNESS: Readonly<Record<number, number>> = {
  50: 0.97, 100: 0.93, 200: 0.86, 300: 0.77, 400: 0.67,
  500: 0.56, 600: 0.47, 700: 0.38, 800: 0.30, 900: 0.22, 950: 0.15,
};

function normHue(h: number): number {
  const mod = h % 360;
  return mod < 0 ? mod + 360 : mod;
}

function oklchToLinearRgb(l: number, c: number, h: number): readonly [number, number, number] {
  const rad = (h * Math.PI) / 180;
  return oklabToLinearRgb([l, c * Math.cos(rad), c * Math.sin(rad)]);
}

function inLinearGamut(rgb: readonly [number, number, number], eps = 1e-6): boolean {
  return rgb[0] >= -eps && rgb[0] <= 1 + eps &&
    rgb[1] >= -eps && rgb[1] <= 1 + eps &&
    rgb[2] >= -eps && rgb[2] <= 1 + eps;
}

/** Checks whether an OKLCH color fits inside sRGB without channel clipping. */
export function inGamut(color: Oklch): boolean {
  return inLinearGamut(oklchToLinearRgb(color.l, color.c, color.h));
}

/** Maps an OKLCH color into sRGB gamut by reducing chroma while preserving hue. */
export function gamutMap(color: Oklch): Oklch {
  const l = Math.max(0, Math.min(1, color.l));
  const h = normHue(color.h);
  const c = Math.max(0, color.c);
  if (l <= 0 || l >= 1) return { l, c: 0, h, ...(color.a !== undefined ? { a: color.a } : {}) };
  if (inLinearGamut(oklchToLinearRgb(l, c, h), 0)) {
    return { l, c, h, ...(color.a !== undefined ? { a: color.a } : {}) };
  }
  let lo = 0;
  let hi = c;
  // Note: binary search preserves hue and lightness; clipping RGB shifts hue
  for (let i = 0; i < 20; i += 1) {
    const mid = (lo + hi) * 0.5;
    if (inLinearGamut(oklchToLinearRgb(l, mid, h), 0)) lo = mid;
    else hi = mid;
  }
  return { l, c: lo, h, ...(color.a !== undefined ? { a: color.a } : {}) };
}

/** Converts a CSS color string, RGBA object, or OKLCH value into OKLCH. */
export function toOklch(color: string | Rgba | Oklch): Oklch {
  if (typeof color === "object" && "l" in color && "c" in color && "h" in color) {
    if (!Number.isFinite(color.l) || !Number.isFinite(color.c) || !Number.isFinite(color.h)) {
      throw new SyntaxError("invalid OKLCH color: non-finite channel");
    }
    return color;
  }
  const parsed = typeof color === "string" ? parseOklchOrCss(color) : color;
  if ("l" in parsed) return parsed;
  const [L, a, b] = rgbToOklab(parsed.r, parsed.g, parsed.b);
  const c = Math.hypot(a, b);
  const h = c < 1e-6 ? 0 : normHue((Math.atan2(b, a) * 180) / Math.PI);
  return { l: L, c, h, ...(parsed.a < 1 ? { a: parsed.a } : {}) };
}

const OKLCH_NUM = "(?:none|[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?)";
const OKLCH_RE = new RegExp(
  `^oklch\\(\\s*(${OKLCH_NUM})(%?)\\s+(${OKLCH_NUM})\\s+(${OKLCH_NUM})(deg|rad|turn|grad)?(?:\\s*\\/\\s*(${OKLCH_NUM})(%?))?\\s*\\)$`,
  "i",
);

function parseOklchNum(raw: string, pct: boolean): number {
  if (raw.toLowerCase() === "none") return 0;
  const n = Number(raw);
  return pct ? n / 100 : n;
}

function parseOklchOrCss(input: string): Rgba | Oklch {
  const m = input.trim().match(OKLCH_RE);
  if (m) {
    const l = parseOklchNum(m[1]!, m[2] === "%");
    const c = parseOklchNum(m[3]!, false);
    const rawH = parseOklchNum(m[4]!, false);
    const unit = m[5]?.toLowerCase();
    const deg = unit === "rad" ? (rawH * 180) / Math.PI : unit === "turn" ? rawH * 360 : unit === "grad" ? rawH * 0.9 : rawH;
    const h = normHue(deg);
    const a = m[6] !== undefined ? parseOklchNum(m[6], m[7] === "%") : 1;
    if (![l, c, h, a].every(Number.isFinite)) throw new SyntaxError(`invalid oklch color: ${input}`);
    return a < 1 ? { l, c, h, a } : { l, c, h };
  }
  return parseColor(input);
}

/** Converts an OKLCH color to an RGBA object after chroma-preserving gamut mapping. */
export function fromOklch(color: Oklch): Rgba {
  if (!Number.isFinite(color.l) || !Number.isFinite(color.c) || !Number.isFinite(color.h)) {
    throw new SyntaxError("invalid OKLCH color: non-finite channel");
  }
  const mapped = gamutMap(color);
  const [lr, lg, lb] = oklchToLinearRgb(mapped.l, mapped.c, mapped.h);
  const clamp = (v: number): number => Math.round(Math.max(0, Math.min(1, linearToSrgb(v))) * 255);
  return { r: clamp(lr), g: clamp(lg), b: clamp(lb), a: mapped.a ?? 1 };
}

/** Converts any supported color or OKLCH value to gamut-mapped sRGB hex. */
export function oklchToHex(color: string | Rgba | Oklch): string {
  return toHexString(fromOklch(toOklch(color)));
}

/** Interpolates two colors in OKLCH along the shortest hue arc and maps to sRGB hex. */
export function mixOklch(from: string | Rgba | Oklch, to: string | Rgba | Oklch, t: number): string {
  const k = Math.max(0, Math.min(1, t));
  const a = toOklch(from);
  const b = toOklch(to);
  let dh = b.h - a.h;
  if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const ah = a.c < 1e-4 ? b.h : b.c < 1e-4 ? a.h : a.h + dh * k;
  const aa = a.a ?? 1;
  const ba = b.a ?? 1;
  return oklchToHex({
    l: a.l + (b.l - a.l) * k,
    c: a.c + (b.c - a.c) * k,
    h: normHue(ah),
    a: aa + (ba - aa) * k,
  });
}

/** Computes WCAG relative luminance on linearized sRGB channels. */
export function relativeLuminance(color: string | Rgba | Oklch): number {
  const rgba = typeof color === "string"
    ? (() => {
        const parsed = parseOklchOrCss(color);
        return "r" in parsed ? parsed : fromOklch(parsed);
      })()
    : "r" in color
      ? color
      : fromOklch(color);
  return (
    0.2126 * srgbToLinear(rgba.r / 255) +
    0.7152 * srgbToLinear(rgba.g / 255) +
    0.0722 * srgbToLinear(rgba.b / 255)
  );
}

/** Computes WCAG contrast ratio `(L1 + 0.05) / (L2 + 0.05)`. */
export function contrastRatio(a: string | Rgba | Oklch, b: string | Rgba | Oklch): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

/** Checks WCAG contrast threshold (`AA`: 4.5, `AA-large`: 3, `AAA`: 7). */
export function meetsContrast(a: string | Rgba | Oklch, b: string | Rgba | Oklch, level: ContrastLevel = "AA"): boolean {
  const threshold = level === "AAA" ? 7 : level === "AA-large" ? 3 : 4.5;
  return contrastRatio(a, b) >= threshold;
}

/** Generates a 50-950 OKLCH tonal ramp from a base color. */
export function colorRamp(base: string | Rgba | Oklch, options: RampOptions = {}): Record<number, string> {
  const ok = toOklch(base);
  const shift = options.hueShift ?? 6;
  const cScale = options.chromaScale ?? 1;
  const out: Record<number, string> = {};
  for (const step of RAMP_STEPS) {
    const targetL = RAMP_LIGHTNESS[step]!;
    const rel = targetL - 0.56;
    const chromaFactor = Math.max(0.18, 1 - Math.abs(rel) * 1.45);
    out[step] = oklchToHex({
      l: targetL,
      c: ok.c * cScale * chromaFactor,
      h: normHue(ok.h + (rel < 0 ? -shift : shift) * Math.abs(rel)),
    });
  }
  return out;
}

function shiftHueToward(h: number, target: number, amount: number): number {
  let delta = ((target - h + 540) % 360) - 180;
  if (Math.abs(delta) > amount) delta = Math.sign(delta) * amount;
  return normHue(h + delta);
}

/** Derives cool-shifted shade and warm-shifted highlight colors around a base fill. */
export function shadeRamp(base: string | Rgba | Oklch, amount = 0.14): ShadeRamp {
  const ok = toOklch(base);
  const baseHex = oklchToHex(ok);
  const shadeHex = oklchToHex({ l: ok.l - amount, c: ok.c * 1.08, h: shiftHueToward(ok.h, 250, 8) });
  const highlightHex = oklchToHex({ l: ok.l + amount, c: ok.c * 0.92, h: shiftHueToward(ok.h, 60, 8) });
  return { base: baseHex, shade: shadeHex, highlight: highlightHex };
}

/** Derives an outline color from fill (darker and less saturated unless `black: true`). */
export function outlineColor(fill: string | Rgba | Oklch, rule: OutlineRule = {}): string {
  if (rule.black) return "#000000";
  const ok = toOklch(fill);
  const darkenAmt = rule.darken ?? 0.28;
  const desat = rule.desaturate ?? 0.25;
  return oklchToHex({ l: Math.max(0.06, ok.l * (1 - darkenAmt)), c: ok.c * (1 - desat), h: ok.h });
}

/** Applies seeded bounded OKLCH jitter for deterministic crowd/prop variation. */
export function varyColor(color: string | Rgba | Oklch, seed: number, jitter: ColorJitter = {}): string {
  const ok = toOklch(color);
  const rng = random(seed >>> 0);
  const dh = rng.range(-(jitter.hue ?? 8), jitter.hue ?? 8);
  const dl = rng.range(-(jitter.lightness ?? 0.05), jitter.lightness ?? 0.05);
  const dc = rng.range(-(jitter.chroma ?? 0.02), jitter.chroma ?? 0.02);
  return oklchToHex({
    l: Math.max(0, Math.min(1, ok.l + dl)),
    c: Math.max(0, ok.c + dc),
    h: normHue(ok.h + dh),
    ...(ok.a !== undefined ? { a: ok.a } : {}),
  });
}

/** Pre-samples an animated OKLCH transition into hex keyframes. */
export function samplePalette(
  from: string | Rgba | Oklch,
  to: string | Rgba | Oklch,
  steps: number,
): string[] {
  const count = Math.max(2, Math.floor(steps));
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(mixOklch(from, to, i / (count - 1)));
  }
  return out;
}

/** Flattens nested color tokens into dot paths (e.g. `color.skin.base`). */
export function flattenTokens(tokens: ColorTokenTree, prefix = "color"): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(tokens)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out[key] = v;
    else if (v && typeof v === "object") Object.assign(out, flattenTokens(v, key));
  }
  return out;
}

/** Formats a dot-path token name as a CSS custom property (`--color-skin-base`). */
export function toCssVar(tokenPath: string): string {
  return `--${tokenPath.replaceAll(".", "-")}`;
}
