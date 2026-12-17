import { getTextRenderer, GlobalFonts, setTextRenderer } from "@napi-rs/canvas";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface BundledFontRecord {
  readonly family: string;
  readonly path: string;
  readonly weight?: number;
  readonly style?: string;
  readonly scripts: readonly string[];
  readonly pack: string;
}

interface FontManifestEntry {
  readonly family: string;
  readonly file: string;
  readonly weight?: number;
  readonly style?: string;
  readonly scripts?: readonly string[];
}

interface FontManifest {
  readonly version: number;
  readonly fonts: readonly FontManifestEntry[];
}

export const BUNDLED_FONT_FAMILIES: readonly string[] = [
  "Space Grotesk",
  "JetBrains Mono",
  "Cinecode Sans",
  "Cinecode Mono",
];

const FAMILY_ALIASES: Readonly<Record<string, string>> = {
  "Space Grotesk": "Cinecode Sans",
  "JetBrains Mono": "Cinecode Mono",
};

let initialized = false;
const bundledRecords: BundledFontRecord[] = [];
const familyToPath = new Map<string, string>();
const bundledFamiliesLower = new Set<string>(BUNDLED_FONT_FAMILIES.map((f) => f.toLowerCase()));

function findFontsDir(): string | null {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    const candidate = join(dir, "assets", "fonts", "manifest.json");
    if (existsSync(candidate)) return join(dir, "assets", "fonts");
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function registerFace(family: string, fontPath: string, entry: FontManifestEntry): void {
  GlobalFonts.registerFromPath(fontPath, family);
  const record: BundledFontRecord = {
    family,
    path: fontPath,
    weight: entry.weight,
    style: entry.style,
    scripts: entry.scripts ?? ["Latin", "Other"],
    pack: "cinecode/assets/fonts",
  };
  bundledRecords.push(record);
  const key = family.toLowerCase();
  bundledFamiliesLower.add(key);
  if (!familyToPath.has(key)) familyToPath.set(key, fontPath);
}

export function registerBundledFonts(): readonly BundledFontRecord[] {
  if (initialized) return bundledRecords;
  initialized = true;

  const fontsDir = findFontsDir();
  if (!fontsDir) return bundledRecords;

  const manifestPath = join(fontsDir, "manifest.json");
  let manifest: FontManifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as FontManifest;
  } catch {
    return bundledRecords;
  }

  for (const entry of manifest.fonts ?? []) {
    const fontPath = join(fontsDir, entry.file);
    if (!existsSync(fontPath)) continue;
    registerFace(entry.family, fontPath, entry);
    const alias = FAMILY_ALIASES[entry.family];
    if (alias) registerFace(alias, fontPath, entry);
  }
  return bundledRecords;
}

export function bundledFontPath(family: string): string | undefined {
  registerBundledFonts();
  return familyToPath.get(family.toLowerCase().trim());
}

export function bundledFonts(): readonly BundledFontRecord[] {
  registerBundledFonts();
  return bundledRecords;
}

export function hasBundledFont(family: string): boolean {
  registerBundledFonts();
  return bundledFamiliesLower.has(family.toLowerCase().trim());
}

let canvasInitialized = false;

export function initCanvasBackend(): void {
  if (canvasInitialized) return;
  setTextRenderer("portable");
  registerBundledFonts();
  canvasInitialized = true;
}

export function textRenderer(): "portable" | "system" {
  initCanvasBackend();
  return getTextRenderer();
}
