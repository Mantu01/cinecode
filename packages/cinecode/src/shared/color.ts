/** Shared color parsing, transfer functions, Oklab/HSV conversion, and gradient math. */

export type ColorTransferKind = "srgb" | "bt709" | "bt2020" | "linear";
export type RgbColor = readonly [number, number, number];
export type Hsv = readonly [hue: number, saturation: number, value: number];

export interface Rgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

export interface Hsla {
  readonly h: number;
  readonly s: number;
  readonly l: number;
  readonly a: number;
}

export interface GradientStop {
  readonly offset: number;
  readonly color: Rgba;
}

export type GradientType = "linear" | "radial" | "conic";

export interface LinearGradient {
  readonly type: "linear";
  readonly angle: number;
  readonly stops: readonly GradientStop[];
}

export interface RadialGradient {
  readonly type: "radial";
  readonly centerX: number;
  readonly centerY: number;
  readonly radius: number;
  readonly stops: readonly GradientStop[];
}

export interface ConicGradient {
  readonly type: "conic";
  readonly centerX: number;
  readonly centerY: number;
  readonly angle: number;
  readonly stops: readonly GradientStop[];
}

export type Gradient = LinearGradient | RadialGradient | ConicGradient;
export type Paint = Rgba | Gradient;

export function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function linearToSrgb(value: number): number {
  return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
}

export function bt709ToLinear(value: number): number {
  return value < 0.081 ? value / 4.5 : ((value + 0.099) / 1.099) ** (1 / 0.45);
}

export function linearToBt709(value: number): number {
  return value < 0.018 ? value * 4.5 : 1.099 * value ** 0.45 - 0.099;
}

export function bt2020ToLinear(value: number): number {
  return value < 0.0181 ? value / 4.5 : ((value - 0.0181) / 1.0993) ** (1 / 0.45);
}

export function linearToBt2020(value: number): number {
  return value < 0.0181 ? value * 4.5 : 1.0993 * value ** 0.45 - 0.0181;
}

export function decodeTransfer(value: number, transfer: ColorTransferKind): number {
  switch (transfer) {
    case "srgb": return srgbToLinear(value);
    case "bt709": return bt709ToLinear(value);
    case "bt2020": return bt2020ToLinear(value);
    case "linear": return value;
  }
}

export function encodeTransfer(value: number, transfer: ColorTransferKind): number {
  switch (transfer) {
    case "srgb": return linearToSrgb(value);
    case "bt709": return linearToBt709(value);
    case "bt2020": return linearToBt2020(value);
    case "linear": return value;
  }
}

export function parseHexRgb(value: string): [number, number, number] {
  const hex = value.startsWith("#") ? value.slice(1) : value;
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    return [
      parseInt(hex[0]! + hex[0]!, 16),
      parseInt(hex[1]! + hex[1]!, 16),
      parseInt(hex[2]! + hex[2]!, 16),
    ];
  }
  if (/^[0-9a-f]{6}$|^[0-9a-f]{8}$/i.test(hex)) {
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  throw new SyntaxError(`invalid hex color: ${value}`);
}

export function parseHexColor(value: string): RgbColor {
  const [r, g, b] = parseHexRgb(value);
  return [r / 255, g / 255, b / 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const byteHex = (v: number): string =>
    Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${byteHex(r)}${byteHex(g)}${byteHex(b)}`;
}

export function toHexString(rgba: Rgba): string {
  const base = rgbToHex(rgba.r, rgba.g, rgba.b);
  if (rgba.a >= 1) return base;
  const a = Math.round(Math.max(0, Math.min(255, rgba.a * 255))).toString(16).padStart(2, "0");
  return `${base}${a}`;
}

export function rgbToOklab(rByte: number, gByte: number, bByte: number): readonly [number, number, number] {
  const lr = srgbToLinear(rByte / 255);
  const lg = srgbToLinear(gByte / 255);
  const lb = srgbToLinear(bByte / 255);
  const l3 = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459282 * lb);
  const m3 = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s3 = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l3 + 0.793617785 * m3 - 0.0040720468 * s3,
    1.9779984951 * l3 - 2.428592205 * m3 + 0.4505937099 * s3,
    0.0259040371 * l3 + 0.7827717662 * m3 - 0.808675766 * s3,
  ];
}

export function oklabToLinearRgb(lab: readonly [number, number, number]): readonly [number, number, number] {
  const [L, A, B] = lab;
  const l = (L! + 0.3963377774 * A! + 0.2158037573 * B!) ** 3;
  const m = (L! - 0.1055613458 * A! - 0.0638541728 * B!) ** 3;
  const s = (L! - 0.0894841775 * A! - 1.291485548 * B!) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function oklabToRgbBytes(lab: readonly [number, number, number]): readonly [number, number, number] {
  const [r, g, b] = oklabToLinearRgb(lab);
  const clampByte = (c: number): number => Math.round(Math.min(1, Math.max(0, linearToSrgb(c))) * 255);
  return [clampByte(r), clampByte(g), clampByte(b)];
}

export function rgbToHsv(r: number, g: number, b: number): Hsv {
  const rn = r / 255; const gn = g / 255; const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  let hue = 0;
  if (delta > 0) {
    if (max === rn) hue = ((gn - bn) / delta) % 6;
    else if (max === gn) hue = (bn - rn) / delta + 2;
    else hue = (rn - gn) / delta + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }
  return [hue, max === 0 ? 0 : delta / max, max];
}

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = v - c;
  let rn = 0; let gn = 0; let bn = 0;
  if (hue < 60) { rn = c; gn = x; }
  else if (hue < 120) { rn = x; gn = c; }
  else if (hue < 180) { gn = c; bn = x; }
  else if (hue < 240) { gn = x; bn = c; }
  else if (hue < 300) { rn = x; bn = c; }
  else { rn = c; bn = x; }
  return [Math.round((rn + m) * 255), Math.round((gn + m) * 255), Math.round((bn + m) * 255)];
}

export function hueDifference(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return Math.min(diff, 360 - diff);
}

export function colorDistanceHsv(a: Hsv, b: Hsv): number {
  return 0.6 * (hueDifference(a[0], b[0]) / 180) + 0.25 * Math.abs(a[1] - b[1]) + 0.15 * Math.abs(a[2] - b[2]);
}

const HEX_PATTERN = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_PATTERN = /^rgba?\(([^)]+)\)$/i;
const HSL_PATTERN = /^hsla?\(([^)]+)\)$/i;

const NAMED_COLORS: Record<string, string> = {
  aliceblue: "#f0f8ff", antiquewhite: "#faebd7", aqua: "#00ffff", aquamarine: "#7fffd4",
  azure: "#f0ffff", beige: "#f5f5dc", bisque: "#ffe4c4", black: "#000000",
  blanchedalmond: "#ffebcd", blue: "#0000ff", blueviolet: "#8a2be2", brown: "#a52a2a",
  burlywood: "#deb887", cadetblue: "#5f9ea0", chartreuse: "#7fff00", chocolate: "#d2691e",
  coral: "#ff7f50", cornflowerblue: "#6495ed", cornsilk: "#fff8dc", crimson: "#dc143c",
  cyan: "#00ffff", darkblue: "#00008b", darkcyan: "#008b8b", darkgoldenrod: "#b8860b",
  darkgray: "#a9a9a9", darkgreen: "#006400", darkkhaki: "#bdb76b", darkmagenta: "#8b008b",
  darkolivegreen: "#556b2f", darkorange: "#ff8c00", darkorchid: "#9932cc", darkred: "#8b0000",
  darksalmon: "#e9967a", darkseagreen: "#8fbc8f", darkslateblue: "#483d8b", darkslategray: "#2f4f4f",
  darkturquoise: "#00ced1", darkviolet: "#9400d3", deeppink: "#ff1493", deepskyblue: "#00bfff",
  dimgray: "#696969", dodgerblue: "#1e90ff", firebrick: "#b22222", floralwhite: "#fffaf0",
  forestgreen: "#228b22", fuchsia: "#ff00ff", gainsboro: "#dcdcdc", ghostwhite: "#f8f8ff",
  gold: "#ffd700", goldenrod: "#daa520", gray: "#808080", green: "#008000",
  greenyellow: "#adff2f", honeydew: "#f0fff0", hotpink: "#ff69b4", indianred: "#cd5c5c",
  indigo: "#4b0082", ivory: "#fffff0", khaki: "#f0e68c", lavender: "#e6e6fa",
  lavenderblush: "#fff0f5", lawngreen: "#7cfc00", lemonchiffon: "#fffacd", lightblue: "#add8e6",
  lightcoral: "#f08080", lightcyan: "#e0ffff", lightgoldenrodyellow: "#fafad2", lightgray: "#d3d3d3",
  lightgreen: "#90ee90", lightpink: "#ffb6c1", lightsalmon: "#ffa07a", lightseagreen: "#20b2aa",
  lightskyblue: "#87cefa", lightslategray: "#778899", lightsteelblue: "#b0c4de", lightyellow: "#ffffe0",
  lime: "#00ff00", limegreen: "#32cd32", linen: "#faf0e6", magenta: "#ff00ff",
  maroon: "#800000", mediumaquamarine: "#66cdaa", mediumblue: "#0000cd", mediumorchid: "#ba55d3",
  mediumpurple: "#9370db", mediumseagreen: "#3cb371", mediumslateblue: "#7b68ee", mediumspringgreen: "#00fa9a",
  mediumturquoise: "#48d1cc", mediumvioletred: "#c71585", midnightblue: "#191970", mintcream: "#f5fffa",
  mistyrose: "#ffe4e1", moccasin: "#ffe4b5", navajowhite: "#ffdead", navy: "#000080",
  oldlace: "#fdf5e6", olive: "#808000", olivedrab: "#6b8e23", orange: "#ffa500",
  orangered: "#ff4500", orchid: "#da70d6", palegoldenrod: "#eee8aa", palegreen: "#98fb98",
  paleturquoise: "#afeeee", palevioletred: "#db7093", papayawhip: "#ffefd5", peachpuff: "#ffdab9",
  peru: "#cd853f", pink: "#ffc0cb", plum: "#dda0dd", powderblue: "#b0e0e6",
  purple: "#800080", rebeccapurple: "#663399", red: "#ff0000", rosybrown: "#bc8f8f",
  royalblue: "#4169e1", saddlebrown: "#8b4513", salmon: "#fa8072", sandybrown: "#f4a460",
  seagreen: "#2e8b57", seashell: "#fff5ee", sienna: "#a0522d", silver: "#c0c0c0",
  skyblue: "#87ceeb", slateblue: "#6a5acd", slategray: "#708090", snow: "#fffafa",
  springgreen: "#00ff7f", steelblue: "#4682b4", tan: "#d2b48c", teal: "#008080",
  thistle: "#d8bfd8", tomato: "#ff6347", turquoise: "#40e0d0", violet: "#ee82ee",
  wheat: "#f5deb3", white: "#ffffff", whitesmoke: "#f5f5f5", yellow: "#ffff00",
  yellowgreen: "#9acd32", transparent: "#00000000",
};

export function parseColor(input: string): Rgba {
  const trimmed = input.trim().toLowerCase();
  if (HEX_PATTERN.test(trimmed)) {
    const body = trimmed.slice(1);
    const [r, g, b] = parseHexRgb(body);
    const a = body.length === 8 ? parseInt(body.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }
  const rgbMatch = RGB_PATTERN.exec(trimmed);
  if (rgbMatch) {
    const parts = rgbMatch[1]!.split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) throw new SyntaxError(`unsupported color: ${input}`);
    const ch = (raw: string): number => parseFloat(raw) * (raw.endsWith("%") ? 2.55 : 1);
    const al = (raw: string): number => parseFloat(raw) * (raw.endsWith("%") ? 0.01 : 1);
    const r = ch(parts[0]!);
    const g = ch(parts[1]!);
    const b = ch(parts[2]!);
    const a = parts[3] ? al(parts[3]) : 1;
    if (![r, g, b, a].every(Number.isFinite)) throw new SyntaxError(`unsupported color: ${input}`);
    return { r, g, b, a };
  }
  const hslMatch = HSL_PATTERN.exec(trimmed);
  if (hslMatch) {
    const parts = hslMatch[1]!.split(/[\s,/]+/).filter(Boolean);
    const h = parseFloat(parts[0]!) / 360;
    const s = parseFloat(parts[1]!) / 100;
    const l = parseFloat(parts[2]!) / 100;
    const a = parts[3] ? parseFloat(parts[3]) / (parts[3].endsWith("%") ? 100 : 1) : 1;
    const hueToRgb = (p: number, q: number, t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = s === 0 ? l : (l < 0.5 ? l * (1 + s) : l + s - l * s);
    const p = 2 * l - q;
    return {
      r: Math.round((s === 0 ? l : hueToRgb(p, q, h + 1 / 3)) * 255),
      g: Math.round((s === 0 ? l : hueToRgb(p, q, h)) * 255),
      b: Math.round((s === 0 ? l : hueToRgb(p, q, h - 1 / 3)) * 255),
      a,
    };
  }
  const named = NAMED_COLORS[trimmed];
  if (named) return parseColor(named);
  throw new SyntaxError(`unsupported color: ${input}`);
}

export function mixColors(from: string | Rgba, to: string | Rgba, t: number): Rgba {
  const clamped = Math.min(1, Math.max(0, t));
  const f = typeof from === "string" ? parseColor(from) : from;
  const tColor = typeof to === "string" ? parseColor(to) : to;
  const labA = rgbToOklab(f.r, f.g, f.b);
  const labB = rgbToOklab(tColor.r, tColor.g, tColor.b);
  const [r, g, b] = oklabToRgbBytes([
    labA[0] + (labB[0] - labA[0]) * clamped,
    labA[1] + (labB[1] - labA[1]) * clamped,
    labA[2] + (labB[2] - labA[2]) * clamped,
  ]);
  return { r, g, b, a: f.a + (tColor.a - f.a) * clamped };
}

export function mixHexColors(from: string, to: string, t: number): string {
  return toHexString(mixColors(from, to, t));
}

export function lighten(color: string | Rgba, amount: number): Rgba {
  const c = typeof color === "string" ? parseColor(color) : color;
  return { ...c, r: Math.min(255, c.r + amount * 255), g: Math.min(255, c.g + amount * 255), b: Math.min(255, c.b + amount * 255) };
}

export function darken(color: string | Rgba, amount: number): Rgba {
  const c = typeof color === "string" ? parseColor(color) : color;
  return { ...c, r: Math.max(0, c.r - amount * 255), g: Math.max(0, c.g - amount * 255), b: Math.max(0, c.b - amount * 255) };
}

export function alpha(color: string | Rgba, a: number): Rgba {
  const c = typeof color === "string" ? parseColor(color) : color;
  return { ...c, a: Math.max(0, Math.min(1, a)) };
}

export function interpolateGradient(from: Gradient, to: Gradient, t: number): Gradient {
  if (from.type !== to.type) return t < 0.5 ? from : to;
  const stops = from.stops.map((stop, i) => {
    const toStop = to.stops[i] ?? to.stops[to.stops.length - 1]!;
    return { offset: stop.offset + (toStop.offset - stop.offset) * t, color: mixColors(stop.color, toStop.color, t) };
  }) as GradientStop[];
  if (from.type === "linear") {
    const f = from as LinearGradient; const t2 = to as LinearGradient;
    return { ...f, angle: f.angle + (t2.angle - f.angle) * t, stops };
  }
  if (from.type === "radial") {
    const f = from as RadialGradient; const t2 = to as RadialGradient;
    return { ...f, centerX: f.centerX + (t2.centerX - f.centerX) * t, centerY: f.centerY + (t2.centerY - f.centerY) * t, radius: f.radius + (t2.radius - f.radius) * t, stops };
  }
  const f = from as ConicGradient; const t2 = to as ConicGradient;
  return { ...f, angle: f.angle + (t2.angle - f.angle) * t, centerX: f.centerX + (t2.centerX - f.centerX) * t, centerY: f.centerY + (t2.centerY - f.centerY) * t, stops };
}
