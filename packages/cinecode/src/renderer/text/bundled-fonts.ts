import { GlobalFonts } from "@napi-rs/canvas";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";

export interface BundledFontRecord {
  readonly family: string;
  readonly path: string;
  readonly scripts: readonly string[];
  readonly pack: string;
}

export const BUNDLED_FONT_FAMILIES: readonly string[] = [
  "Cinecode Sans",
  "Cinecode Sans Devanagari",
  "Cinecode Sans Arabic",
  "Cinecode Emoji",
];

const PACK_NAMES = ["@cinecode/fonts-core", "@cinecode/fonts-cjk"] as const;

let initialized = false;
const bundledRecords: BundledFontRecord[] = [];
const familyToPath = new Map<string, string>();

function loadPackFaces(pack: string): readonly { family: string; path: string; scripts: readonly string[] }[] {
  const require = createRequire(import.meta.url);
  try {
    const mod = require(pack) as {
      BUNDLED_FONT_FACES?: readonly { family: string; path: string; scripts: readonly string[] }[];
    };
    return Array.isArray(mod.BUNDLED_FONT_FACES) ? mod.BUNDLED_FONT_FACES : [];
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "MODULE_NOT_FOUND" || code === "ERR_MODULE_NOT_FOUND") {
      return [];
    }
    throw error;
  }
}

export function registerBundledFonts(): readonly BundledFontRecord[] {
  if (initialized) return bundledRecords;
  initialized = true;

  for (const pack of PACK_NAMES) {
    for (const face of loadPackFaces(pack)) {
      if (!existsSync(face.path)) continue;
      GlobalFonts.registerFromPath(face.path, face.family);
      const record: BundledFontRecord = {
        family: face.family,
        path: face.path,
        scripts: face.scripts ?? [],
        pack,
      };
      bundledRecords.push(record);
      familyToPath.set(face.family.toLowerCase(), face.path);
    }
  }
  return bundledRecords;
}

export function getBundledFontPath(family: string): string | undefined {
  registerBundledFonts();
  return familyToPath.get(family.toLowerCase().trim());
}

export function getRegisteredBundledFonts(): readonly BundledFontRecord[] {
  registerBundledFonts();
  return bundledRecords;
}
