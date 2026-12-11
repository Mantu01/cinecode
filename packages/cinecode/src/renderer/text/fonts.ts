import { GlobalFonts } from "@napi-rs/canvas";
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, extname, isAbsolute, join, resolve } from "node:path";
import type { FontEntry } from "../../core/types/index.js";
import { isPathInside, isUnsafeWindowsPath, resolveRealPathOrAncestor } from "../../media/paths.js";
import { registerBundledFonts } from "./bundled-fonts.js";
import { clearTextLayoutCache } from "./engine.js";
import { resetFontFallbackResolver } from "./font-fallback.js";

export const SUPPORTED_FONT_EXTENSIONS: readonly string[] = [".ttf", ".otf", ".ttc"];
export const WEB_FONT_EXTENSIONS: readonly string[] = [".woff", ".woff2"];

export interface FontIssue {
  readonly family: string;
  readonly path?: string;
  readonly code: string;
  readonly message: string;
}

export interface RegisteredFont {
  readonly family: string;
  readonly src: string;
  readonly kind: "file" | "platform";
  readonly resolvedPath?: string;
  readonly weight?: number | string;
  readonly style?: string;
}

export interface FontRegistrationResult {
  readonly fonts: readonly RegisteredFont[];
  readonly errors: readonly FontIssue[];
  readonly warnings: readonly FontIssue[];
}

const registered = new Map<string, RegisteredFont>();
let fontRegistryVersion = 0;

export function getFontRegistryVersion(): number {
  return fontRegistryVersion;
}

export function bumpFontRegistryVersion(): void {
  fontRegistryVersion += 1;
}

export function getRegisteredProjectFonts(): readonly RegisteredFont[] {
  return [...registered.values()].sort((a, b) => a.family.localeCompare(b.family) || a.src.localeCompare(b.src));
}

function platformFamilies(): Set<string> {
  return new Set(GlobalFonts.families.map((entry) => entry.family.toLowerCase()));
}

function isPathLike(src: string): boolean {
  return isAbsolute(src) || src.startsWith(".") || /[\\/]/.test(src) || extname(src) !== "";
}

function discoverFontFiles(dirPath: string, realBoundary: string, out: string[] = []): string[] {
  if (!existsSync(dirPath)) return out;
  const realDir = resolveRealPathOrAncestor(dirPath);
  if (!isPathInside(realBoundary, realDir)) return out;
  for (const entry of readdirSync(dirPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      discoverFontFiles(full, realBoundary, out);
    } else if (entry.isFile() && SUPPORTED_FONT_EXTENSIONS.includes(extname(entry.name).toLowerCase())) {
      const realFile = resolveRealPathOrAncestor(full);
      if (isPathInside(realBoundary, realFile)) out.push(full);
    }
  }
  return out;
}

/**
 * Registers bundled and project fonts into the canvas backend. Explicit `fonts`
 * resolve under `mediaDir` (or `.cinecode/fonts`); `<mediaDir>/fonts` and
 * `<projectRoot>/.cinecode/fonts` are also auto-scanned inside project boundaries.
 */
export function registerProjectFonts(
  fonts: readonly FontEntry[] | undefined,
  options: { readonly projectRoot: string; readonly mediaDir: string },
): FontRegistrationResult {
  registerBundledFonts();
  const errors: FontIssue[] = [];
  const warnings: FontIssue[] = [];
  const accepted: RegisteredFont[] = [];
  const families = new Set<string>();
  const available = platformFamilies();
  const projectRoot = resolve(options.projectRoot);
  const mediaRoot = resolve(projectRoot, options.mediaDir);
  const dotFontsRoot = resolve(projectRoot, ".cinecode", "fonts");
  const realProjectRoot = resolveRealPathOrAncestor(projectRoot);
  const realMediaRoot = resolveRealPathOrAncestor(mediaRoot);
  const realDotFontsRoot = resolveRealPathOrAncestor(dotFontsRoot);

  for (const font of [...(fonts ?? [])].sort((a, b) => a.family.localeCompare(b.family) || a.src.localeCompare(b.src))) {
    const family = font.family.trim();
    if (families.has(family.toLowerCase())) {
      warnings.push({
        family,
        path: font.src,
        code: "CC3006",
        message: `Duplicate font family "${family}" ignored; the first configured face wins`,
      });
      continue;
    }

    if (!isPathLike(font.src)) {
      if (available.has(font.src.toLowerCase()) || available.has(family.toLowerCase())) {
        families.add(family.toLowerCase());
        accepted.push({ family, src: font.src, kind: "platform", weight: font.weight, style: font.style });
        continue;
      }
      errors.push({
        family,
        path: font.src,
        code: "CC3006",
        message: `Platform font family "${font.src}" is not installed for "${family}"`,
      });
      continue;
    }

    const extension = extname(font.src).toLowerCase();
    if (WEB_FONT_EXTENSIONS.includes(extension)) {
      errors.push({
        family,
        path: font.src,
        code: "CC1003",
        message: `Font "${family}" uses unsupported web format "${extension}"; convert it to .ttf, .otf or .ttc`,
      });
      continue;
    }
    if (!SUPPORTED_FONT_EXTENSIONS.includes(extension)) {
      errors.push({
        family,
        path: font.src,
        code: "CC1003",
        message: `Font "${family}" has unsupported extension "${extension || "none"}"; supported: ${SUPPORTED_FONT_EXTENSIONS.join(", ")}`,
      });
      continue;
    }
    if (isUnsafeWindowsPath(font.src)) {
      errors.push({ family, path: font.src, code: "CC1003", message: `Font "${family}" uses an unsafe path "${font.src}"` });
      continue;
    }
    const resolvedPath = resolve(projectRoot, font.src);
    if (!existsSync(resolvedPath) || !statSync(resolvedPath).isFile()) {
      errors.push({ family, path: resolvedPath, code: "CC2001", message: `Font file not found for "${family}": ${resolvedPath}` });
      continue;
    }
    const realFontPath = resolveRealPathOrAncestor(resolvedPath);
    const inMedia = isPathInside(realMediaRoot, realFontPath);
    const inDotFonts = isPathInside(realProjectRoot, realDotFontsRoot) && isPathInside(realDotFontsRoot, realFontPath);
    if (!inMedia && !inDotFonts) {
      errors.push({ family, path: resolvedPath, code: "CC1003", message: `Font "${family}" must live inside the media root: ${mediaRoot}` });
      continue;
    }

    try {
      const key = GlobalFonts.registerFromPath(resolvedPath, family);
      if (!key) throw new Error("the backend rejected the font file");
    } catch (error) {
      errors.push({
        family,
        path: resolvedPath,
        code: "CC3006",
        message: `Font "${family}" could not be registered: ${error instanceof Error ? error.message : String(error)}`,
      });
      continue;
    }

    families.add(family.toLowerCase());
    const record: RegisteredFont = {
      family,
      src: font.src,
      kind: "file",
      resolvedPath,
      weight: font.weight,
      style: font.style,
    };
    registered.set(resolvedPath, record);
    fontRegistryVersion += 1;
    accepted.push(record);
  }

  const autoDirs: Array<{ dir: string; boundary: string }> = [
    { dir: join(mediaRoot, "fonts"), boundary: realMediaRoot },
    { dir: dotFontsRoot, boundary: realProjectRoot },
  ];
  for (const { dir, boundary } of autoDirs) {
    for (const fontPath of discoverFontFiles(dir, boundary)) {
      if (registered.has(fontPath)) continue;
      const family = basename(fontPath, extname(fontPath));
      if (families.has(family.toLowerCase())) continue;
      try {
        const key = GlobalFonts.registerFromPath(fontPath, family);
        if (!key) continue;
        families.add(family.toLowerCase());
        const record: RegisteredFont = { family, src: fontPath, kind: "file", resolvedPath: fontPath };
        registered.set(fontPath, record);
        fontRegistryVersion += 1;
        accepted.push(record);
      } catch {
        // Note: unreadable auto-discovered font is ignored to keep explicit config diagnostics clean
      }
    }
  }

  if (accepted.length > 0) {
    resetFontFallbackResolver();
    clearTextLayoutCache();
  }
  return { fonts: accepted, errors, warnings };
}

export {
  BUNDLED_FONT_FAMILIES,
  getBundledFontPath,
  getRegisteredBundledFonts,
  registerBundledFonts,
  type BundledFontRecord,
} from "./bundled-fonts.js";

export function describeRegisteredFonts(): { count: number; families: readonly string[] } {
  const fonts = getRegisteredProjectFonts();
  return { count: fonts.length, families: fonts.map((font) => font.family) };
}
