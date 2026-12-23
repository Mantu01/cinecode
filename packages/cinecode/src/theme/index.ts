import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { inGamut, meetsContrast, mixOklch, oklchToHex, outlineColor, shadeRamp, toOklch } from "../color/index.js";
import { scanDeterminism } from "../core/validation/determinism-scan.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { loadUserModuleNamespace } from "../loader/index.js";
import { BUNDLED_FONT_FAMILIES } from "../renderer/text/bundled-fonts.js";
import { deepFreeze } from "../shared/math.js";
import { isPathInside } from "../shared/path-guard.js";
import { DEFAULT_THEME, dbToGain, degToRad, gainToDb, metersToPx, radToDeg } from "./defaults.js";
import type { ThemeDefinition, ThemeDiffEntry, ThemeIssue, ThemeRecord, ThemeResolveOptions, ThemeVars } from "./types.js";

export { mergeMissing } from "./merge.js";
export * from "./types.js";
export { DEFAULT_THEME, dbToGain, degToRad, gainToDb, metersToPx, radToDeg };

const ALIAS_RE = /\{([a-zA-Z0-9_.-]+)\}/g;
const DERIVE_RE = /^(darken|lighten|saturate|desaturate|mix|outline|shade)\((.+)\)$/;
const NUMERIC_GROUPS = new Set(["scale", "camera", "stroke", "shading", "lighting", "motion", "typography", "layout", "look", "mix", "radius"]);
const POSITIVE_KEYS = new Set(["scale.referenceHeight", "camera.lens", "camera.sensorWidth", "motion.mass", "motion.speedScale", "typography.size", "typography.lineHeight"]);
const UNIT_RANGE_KEYS: Readonly<Record<string, readonly [number, number]>> = {
  "camera.headroom": [0, 1],
  "layout.safeArea": [0, 0.5],
  "stroke.minPx": [0, Infinity],
};
const NUMERIC_EXEMPT_KEYS = new Set([
  "camera.projection", "stroke.cap", "stroke.join", "shading.mode", "shading.thresholds",
  "lighting.preset", "motion.ease", "typography.family", "layout.subtitlePosition", "detail.level",
]);
const ENUM_RULES: Readonly<Record<string, readonly string[]>> = {
  "camera.projection": ["perspective", "orthographic"],
  "stroke.cap": ["butt", "round", "square"],
  "stroke.join": ["miter", "round", "bevel"],
  "shading.mode": ["flat", "cel2", "cel3", "soft"],
  "lighting.preset": ["dawn", "day", "golden-hour", "dusk", "night", "overcast"],
  "layout.subtitlePosition": ["bottom", "top"],
  "detail.level": ["low", "medium", "high"],
};
const CONTRAST_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["color.background", "color.foreground"],
  ["color.primary", "color.primaryForeground"],
  ["color.secondary", "color.secondaryForeground"],
  ["color.muted", "color.mutedForeground"],
  ["color.accent", "color.accentForeground"],
  ["color.destructive", "color.destructiveForeground"],
];

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Defines and deep-freezes a Cinecode theme object. */
export function defineTheme<T extends ThemeDefinition>(theme: T): Readonly<T> {
  return deepFreeze(theme);
}

/** Deep-merges theme layers in order (arrays replace, `undefined` ignored). */
export function mergeThemeLayers(...layers: ReadonlyArray<ThemeVars | undefined>): ThemeVars {
  const out: Record<string, unknown> = {};
  for (const layer of layers) {
    if (!layer) continue;
    for (const [key, value] of Object.entries(layer)) {
      if (value === undefined) continue;
      const prev = out[key];
      out[key] = isPlainObject(prev) && isPlainObject(value)
        ? mergeThemeLayers(prev as ThemeVars, value as ThemeVars)
        : Array.isArray(value) ? [...value] : value;
    }
  }
  return out as ThemeVars;
}

function getAtPath(obj: Record<string, unknown>, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (!isPlainObject(cur) || !(part in cur)) return undefined;
    cur = cur[part];
  }
  return cur;
}

function flattenVars(obj: Record<string, unknown>, prefix = "", out: Record<string, unknown> = {}): Record<string, unknown> {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    const path = prefix ? `${prefix}.${k}` : k;
    if (isPlainObject(v)) flattenVars(v, path, out);
    else out[path] = v;
  }
  return out;
}

function splitArgs(raw: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    else if (ch === "," && depth === 0) {
      args.push(raw.slice(start, i).trim());
      start = i + 1;
    }
  }
  args.push(raw.slice(start).trim());
  return args;
}

function resolveDerived(expr: string, issues: ThemeIssue[], here: string): string | undefined {
  const match = DERIVE_RE.exec(expr.trim());
  if (!match) return undefined;
  const [, op, rawArgs] = match;
  const args = splitArgs(rawArgs!).map((a) => resolveDerived(a, issues, here) ?? a);
  const amt = (fallback: number): number => {
    const raw = args[1] ?? "";
    const n = Number(raw.replace(/%$/, ""));
    return raw.endsWith("%") ? n / 100 : (Number.isFinite(n) && raw !== "" ? n : fallback);
  };
  try {
    if (!args[0]) return undefined;
    if (op === "outline") return outlineColor(args[0]);
    if (op === "shade") return shadeRamp(args[0], amt(0.14)).shade;
    if (op === "mix") {
      if (!args[1]) return undefined;
      const factor = Number(args[2] ?? 0.5);
      if (!Number.isFinite(factor)) throw new SyntaxError(`invalid mix factor "${args[2]}"`);
      return mixOklch(args[0], args[1], factor);
    }
    const ok = toOklch(args[0]);
    if (op === "darken") return oklchToHex({ ...ok, l: Math.max(0, ok.l - amt(0.12)) });
    if (op === "lighten") return oklchToHex({ ...ok, l: Math.min(1, ok.l + amt(0.12)) });
    if (op === "saturate") return oklchToHex({ ...ok, c: Math.max(0, ok.c * (1 + amt(0.15))) });
    if (op === "desaturate") return oklchToHex({ ...ok, c: Math.max(0, ok.c * (1 - amt(0.2))) });
  } catch (err) {
    issues.push({ code: ErrorCode.CC3103, path: here, message: err instanceof Error ? err.message : String(err), severity: "error" });
  }
  return undefined;
}

function resolveRef(
  ref: string,
  root: Record<string, unknown>,
  stack: Set<string>,
  depth: number,
  maxDepth: number,
  issues: ThemeIssue[],
  here: string,
): { readonly hit: boolean; readonly value: unknown } {
  if (stack.has(ref)) {
    issues.push({ code: ErrorCode.CC3102, path: here, message: `Alias cycle detected: ${[...stack, ref].join(" -> ")}`, severity: "error" });
    return { hit: false, value: `{${ref}}` };
  }
  const target = getAtPath(root, ref);
  if (target === undefined) {
    issues.push({ code: ErrorCode.CC3101, path: here, message: `Missing theme reference "{${ref}}"`, severity: "error" });
    return { hit: false, value: `{${ref}}` };
  }
  if (typeof target !== "string") return { hit: true, value: target };
  stack.add(ref);
  const value = resolveString(target, root, stack, depth + 1, maxDepth, issues, ref);
  stack.delete(ref);
  return { hit: true, value };
}

function resolveString(
  raw: string,
  root: Record<string, unknown>,
  stack: Set<string>,
  depth: number,
  maxDepth: number,
  issues: ThemeIssue[],
  here: string,
): unknown {
  if (depth > maxDepth) {
    issues.push({ code: ErrorCode.CC3102, path: here, message: `Alias depth exceeded ${maxDepth} at ${here}`, severity: "error" });
    return raw;
  }
  const exact = raw.match(/^\{([a-zA-Z0-9_.-]+)\}$/);
  if (exact) return resolveRef(exact[1]!, root, stack, depth, maxDepth, issues, here).value;
  const interpolated = raw.replace(ALIAS_RE, (_, ref: string) => {
    const res = resolveRef(ref, root, stack, depth, maxDepth, issues, here).value;
    if (res !== null && typeof res === "object") {
      issues.push({ code: ErrorCode.CC3101, path: here, message: `Cannot interpolate object token "{${ref}}" into string`, severity: "error" });
      return `{${ref}}`;
    }
    return String(res);
  });
  const derived = resolveDerived(interpolated, issues, here);
  if (derived !== undefined) return derived;
  if (/^oklch\(/i.test(interpolated.trim())) {
    try {
      return oklchToHex(interpolated);
    } catch (err) {
      issues.push({ code: ErrorCode.CC3103, path: here, message: err instanceof Error ? err.message : String(err), severity: "error" });
      return interpolated;
    }
  }
  return interpolated;
}

function resolveNode(
  node: unknown,
  root: Record<string, unknown>,
  maxDepth: number,
  issues: ThemeIssue[],
  prefix: string,
): unknown {
  if (typeof node === "string") return resolveString(node, root, new Set(prefix ? [prefix] : []), 0, maxDepth, issues, prefix);
  if (Array.isArray(node)) return node.map((item, i) => resolveNode(item, root, maxDepth, issues, `${prefix}[${i}]`));
  if (isPlainObject(node)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      if (v === undefined) continue;
      out[k] = resolveNode(v, root, maxDepth, issues, prefix ? `${prefix}.${k}` : k);
    }
    return out;
  }
  return node;
}

/** Resolves cascade layers, `{token}` aliases, derived expressions, and OKLCH colors into a frozen object. */
export function resolveTheme(theme: ThemeDefinition = DEFAULT_THEME, options: ThemeResolveOptions = {}): Readonly<ThemeVars> {
  const lookLayer = options.look ? theme.looks?.[options.look] : undefined;
  const merged = mergeThemeLayers(DEFAULT_THEME.base, options.componentDefaults, theme.base, lookLayer, options.scene, options.variant, options.instance, options.override);
  const issues: ThemeIssue[] = [];
  const resolved = resolveNode(merged, merged as Record<string, unknown>, options.maxDepth ?? 16, issues, "") as ThemeVars;
  if (issues.length > 0 && options.strict !== false) {
    const first = issues[0]!;
    const suffix = issues.length > 1 ? ` (+${issues.length - 1} more)` : "";
    throw createError(first.code as ErrorCode, { path: first.path, reason: `${first.message}${suffix}`, value: first.message, key: "theme" });
  }
  return deepFreeze(resolved);
}

/** Validates theme aliases, cycles, contrast pairs, color syntax, registered fonts, and determinism. */
export function validateTheme(
  theme: ThemeDefinition,
  options: { readonly look?: string; readonly fonts?: readonly string[]; readonly source?: string; readonly file?: string } = {},
): readonly ThemeIssue[] {
  const issues: ThemeIssue[] = [];
  const lookLayer = options.look ? theme.looks?.[options.look] : undefined;
  if (options.look && !lookLayer) issues.push({ code: ErrorCode.CC3101, path: `looks.${options.look}`, message: `Unknown look "${options.look}"`, severity: "error" });
  const merged = mergeThemeLayers(DEFAULT_THEME.base, theme.base, lookLayer);
  const resolved = resolveNode(merged, merged as Record<string, unknown>, 16, issues, "") as ThemeRecord;
  const colors = flattenVars((merged.color ?? {}) as Record<string, unknown>, "color");
  for (const [path, val] of Object.entries(colors)) {
    if (typeof val !== "string") {
      issues.push({ code: ErrorCode.CC3101, path, message: `Color token "${path}" must be a string`, severity: "error" });
    } else if (/^oklch\(/i.test(val.trim())) {
      try {
        if (!inGamut(toOklch(val))) issues.push({ code: ErrorCode.CC3103, path, message: `Color "${val}" is outside sRGB gamut; chroma will be reduced`, severity: "warning" });
      } catch {
        // Note: syntax error reported on resolved pass
      }
    }
  }
  const resolvedColors = flattenVars((resolved.color ?? {}) as Record<string, unknown>, "color");
  for (const [path, val] of Object.entries(resolvedColors)) {
    if (typeof val !== "string" || issues.some((i) => i.path === path && i.code === ErrorCode.CC3103)) continue;
    try {
      toOklch(val);
    } catch {
      issues.push({ code: ErrorCode.CC3103, path, message: `Invalid color value "${val}"`, severity: "error" });
    }
  }
  for (const [bg, fg] of CONTRAST_PAIRS) {
    const [bgVal, fgVal] = [resolvedColors[bg], resolvedColors[fg]];
    if (typeof bgVal !== "string" || typeof fgVal !== "string") continue;
    try {
      if (!meetsContrast(bgVal, fgVal, "AA")) issues.push({ code: ErrorCode.CC3104, path: fg, message: `Contrast ${bg} vs ${fg} is below WCAG AA (4.5:1)`, severity: "warning" });
    } catch {
      // Note: invalid color syntax already reported above
    }
  }
  const flatResolved = flattenVars(resolved as Record<string, unknown>);
  for (const [path, val] of Object.entries(flatResolved)) {
    const group = path.split(".")[0]!;
    const allowed = ENUM_RULES[path];
    if (allowed && (typeof val !== "string" || !allowed.includes(val))) {
      issues.push({ code: ErrorCode.CC3101, path, message: `Theme token "${path}" must be one of: ${allowed.join(", ")}`, severity: "error" });
    } else if (path === "shading.thresholds") {
      if (!Array.isArray(val) || val.some((n) => typeof n !== "number" || !Number.isFinite(n))) {
        issues.push({ code: ErrorCode.CC3101, path, message: 'Theme token "shading.thresholds" must be a finite number array', severity: "error" });
      }
    } else if (path === "motion.hold" && val !== 1 && val !== 2 && val !== 3) {
      issues.push({ code: ErrorCode.CC3101, path, message: 'Theme token "motion.hold" must be 1, 2, or 3', severity: "error" });
    } else if ((NUMERIC_GROUPS.has(group) || group === "material") && !NUMERIC_EXEMPT_KEYS.has(path)) {
      const range = UNIT_RANGE_KEYS[path];
      if (typeof val !== "number" || !Number.isFinite(val)) issues.push({ code: ErrorCode.CC3101, path, message: `Theme token "${path}" must be a finite number`, severity: "error" });
      else if (POSITIVE_KEYS.has(path) && val <= 0) issues.push({ code: ErrorCode.CC3101, path, message: `Theme token "${path}" must be > 0`, severity: "error" });
      else if (range && (val < range[0] || val > range[1])) issues.push({ code: ErrorCode.CC3101, path, message: `Theme token "${path}" must be in [${range[0]}, ${range[1]}]`, severity: "error" });
    }
  }
  const [minPx, maxPx] = [flatResolved["stroke.minPx"], flatResolved["stroke.maxPx"]];
  if (typeof minPx === "number" && typeof maxPx === "number" && maxPx < minPx) issues.push({ code: ErrorCode.CC3101, path: "stroke.maxPx", message: "stroke.maxPx must be >= stroke.minPx", severity: "error" });
  const allowedFonts = options.fonts ?? BUNDLED_FONT_FAMILIES;
  const family = (resolved.typography as { family?: unknown } | undefined)?.family;
  if (typeof family === "string" && !["sans-serif", "serif", "monospace"].includes(family) && !allowedFonts.includes(family)) issues.push({ code: ErrorCode.CC3011, path: "typography.family", message: `Font "${family}" is not registered`, severity: "error" });
  if (options.source) {
    for (const det of scanDeterminism(options.source, options.file ?? "cinecode.theme.ts")) issues.push({ code: det.code, path: options.file ?? "cinecode.theme.ts", message: det.message, severity: "error" });
  }
  return issues;
}

/** Diffs two resolved themes and returns changed dot paths. */
export function diffThemes(before: ThemeVars, after: ThemeVars): readonly ThemeDiffEntry[] {
  const flatA = flattenVars(before as Record<string, unknown>);
  const flatB = flattenVars(after as Record<string, unknown>);
  const keys = [...new Set([...Object.keys(flatA), ...Object.keys(flatB)])].sort();
  const diffs: ThemeDiffEntry[] = [];
  for (const path of keys) {
    if (JSON.stringify(flatA[path]) !== JSON.stringify(flatB[path])) {
      diffs.push({ path, before: flatA[path], after: flatB[path] });
    }
  }
  return diffs;
}

/** Pre-samples a transition between two named looks into keyframe arrays (OKLCH for colors). */
export function sampleLook(theme: ThemeDefinition, fromLook: string | undefined, toLook: string, steps: number): Record<string, Array<string | number>> {
  const count = Math.max(2, Math.floor(steps));
  const a = flattenVars(resolveTheme(theme, { look: fromLook }) as Record<string, unknown>);
  const b = flattenVars(resolveTheme(theme, { look: toLook }) as Record<string, unknown>);
  const out: Record<string, Array<string | number>> = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const va = a[key];
    const vb = b[key];
    if (typeof va === "number" && typeof vb === "number" && va !== vb) {
      out[key] = Array.from({ length: count }, (_, i) => va + (vb - va) * (i / (count - 1)));
    } else if (typeof va === "string" && typeof vb === "string" && va !== vb && key.startsWith("color.")) {
      out[key] = Array.from({ length: count }, (_, i) => mixOklch(va, vb, i / (count - 1)));
    }
  }
  return out;
}

/** Computes a deterministic short SHA-256 hash for resolved theme values used by clip caches. */
export function hashTheme(vars: ThemeVars): string {
  const flat = flattenVars(vars as Record<string, unknown>);
  const canonical = Object.keys(flat).sort().map((k) => `${k}=${JSON.stringify(flat[k])}`).join("\n");
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

/** Loads a project `cinecode.theme.ts` module inside project boundaries; otherwise returns `DEFAULT_THEME`. */
export async function loadTheme(projectRoot: string, themePath = "./cinecode.theme.ts"): Promise<{
  readonly theme: ThemeDefinition;
  readonly path: string | null;
  readonly source?: string;
}> {
  const full = isAbsolute(themePath) ? resolve(themePath) : resolve(projectRoot, themePath);
  if (!isPathInside(projectRoot, full)) {
    throw createError(ErrorCode.CC1003, { key: "theme", path: themePath, reason: "theme path must stay inside project root" });
  }
  if (!existsSync(full)) return { theme: DEFAULT_THEME, path: null };
  // Note: realpath check blocks symlinks inside the project escaping outside
  if (!isPathInside(realpathSync.native(projectRoot), realpathSync.native(full))) {
    throw createError(ErrorCode.CC1003, { key: "theme", path: themePath, reason: "theme symlink escapes project root" });
  }
  const source = readFileSync(full, "utf8");
  const mod = await loadUserModuleNamespace<{ default?: ThemeDefinition; theme?: ThemeDefinition }>(full, projectRoot, { fresh: true });
  const candidate = mod.default ?? mod.theme;
  if (!candidate || typeof candidate !== "object" || !("base" in candidate)) {
    throw createError(ErrorCode.CC1003, { key: "theme", path: themePath, reason: "theme module must export default defineTheme({ base: ... })" });
  }
  return { theme: defineTheme(candidate), path: full, source };
}
