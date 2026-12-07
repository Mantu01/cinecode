import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { basename, dirname, extname, isAbsolute, resolve } from "node:path";
import { createError, ErrorCode } from "../errors/index.js";
import type { AirDocument, AirNode } from "../ir/schema.js";
import type { MediaRef } from "./types.js";

const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".avif"]);
const VIDEO_EXTS = new Set([".mp4", ".mov", ".webm", ".mkv", ".avi"]);
const AUDIO_EXTS = new Set([".mp3", ".wav", ".ogg", ".aac", ".flac", ".m4a"]);
const FONT_EXTS = new Set([".ttf", ".otf", ".woff", ".woff2"]);

export interface DiscoveredFont {
  readonly family: string;
  readonly path: string;
}

export type MediaTree = { readonly [key: string]: MediaRef | MediaTree };

export interface MediaCatalogResult {
  readonly tree: MediaTree;
  readonly fonts: readonly DiscoveredFont[];
}

export function toMediaIdentifier(filename: string): string {
  const stem = basename(filename, extname(filename));
  const parts = stem.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  if (parts.length === 0) return "_media";
  const camel = parts
    .map((p, i) => (i === 0 ? p.charAt(0).toLowerCase() + p.slice(1) : p.charAt(0).toUpperCase() + p.slice(1)))
    .join("");
  return /^[0-9]/.test(camel) ? `_${camel}` : camel;
}

function classifyKind(ext: string): MediaRef["kind"] {
  const lower = ext.toLowerCase();
  if (IMAGE_EXTS.has(lower)) return "image";
  if (VIDEO_EXTS.has(lower)) return "video";
  if (AUDIO_EXTS.has(lower)) return "audio";
  if (FONT_EXTS.has(lower)) return "font";
  return "other";
}

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === "object") {
    Object.freeze(obj);
    for (const v of Object.values(obj as Record<string, unknown>)) deepFreeze(v);
  }
  return obj;
}

export function scanMediaCatalog(mediaDir: string): MediaCatalogResult {
  const fonts: DiscoveredFont[] = [];
  if (!existsSync(mediaDir)) {
    return { tree: Object.freeze({}), fonts };
  }

  const walk = (dir: string, inFonts: boolean): MediaTree => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    const node: Record<string, MediaRef | MediaTree> = {};
    const seen = new Map<string, string>();

    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "README.md") continue;
      const fullPath = resolve(dir, entry.name);
      const ident = toMediaIdentifier(entry.name);
      const prev = seen.get(ident);
      if (prev) {
        throw createError(
          ErrorCode.CC1305,
          { pointer: "/", reason: `media identifier collision "${ident}" between "${prev}" and "${entry.name}"` },
          { fixHint: `Rename "${entry.name}" or "${prev}" so each maps to a unique identifier.` },
        );
      }
      seen.set(ident, entry.name);

      if (entry.isDirectory()) {
        node[ident] = walk(fullPath, inFonts || entry.name.toLowerCase() === "fonts");
      } else if (entry.isFile()) {
        const ext = extname(entry.name);
        const kind = classifyKind(ext);
        if ((inFonts || kind === "font") && FONT_EXTS.has(ext.toLowerCase())) {
          fonts.push({ family: basename(entry.name, ext), path: fullPath });
        }
        node[ident] = { kind, path: fullPath, name: ident };
      }
    }
    return node;
  };

  return { tree: deepFreeze(walk(mediaDir, false)), fonts };
}

function formatTreeType(tree: MediaTree, indent: string): string {
  const entries = Object.entries(tree);
  if (entries.length === 0) return "Record<string, never>";
  const lines = entries.map(([key, val]) => {
    const safeKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
    if ("kind" in val && "path" in val && typeof val.kind === "string") {
      return `${indent}  readonly ${safeKey}: MediaRef;`;
    }
    return `${indent}  readonly ${safeKey}: ${formatTreeType(val as MediaTree, `${indent}  `)};`;
  });
  return `{\n${lines.join("\n")}\n${indent}}`;
}

export function generateMediaDts(tree: MediaTree): string {
  return [
    'declare module "cinecode:media" {',
    "  export interface MediaRef {",
    '    readonly kind: "image" | "video" | "audio" | "font" | "other";',
    "    readonly path: string;",
    "    readonly name: string;",
    "  }",
    `  const media: ${formatTreeType(tree, "  ")};`,
    "  export default media;",
    "}",
    "",
  ].join("\n");
}

export function syncMediaTypes(
  mediaDir: string,
  cacheDir: string,
): { readonly dtsPath: string; readonly tree: MediaTree; readonly fonts: readonly DiscoveredFont[] } {
  const { tree, fonts } = scanMediaCatalog(mediaDir);
  const typesDir = resolve(dirname(cacheDir), "types");
  mkdirSync(typesDir, { recursive: true });
  const dtsPath = resolve(typesDir, "media.d.ts");
  writeFileSync(dtsPath, generateMediaDts(tree), "utf8");
  return { dtsPath, tree, fonts };
}

export function validateAirMediaRefs(air: AirDocument, mediaDir: string, projectRoot?: string): void {
  const checkNode = (node: AirNode): void => {
    if (node.type === "image" || node.type === "video" || node.type === "audio") {
      const src = node.src;
      const candidate = isAbsolute(src) ? src : resolve(mediaDir, src);
      const fromRoot = !isAbsolute(src) && projectRoot ? resolve(projectRoot, src) : candidate;
      if (!existsSync(candidate) && !existsSync(fromRoot)) {
        throw createError(ErrorCode.CC2001, { path: src });
      }
    } else if ("children" in node) {
      for (const child of node.children) checkNode(child);
    }
  };
  for (const tr of air.tracks) {
    for (const clip of tr.clips) checkNode(clip);
  }
}

let activeMediaDir = resolve(process.cwd(), "media");
let hooksRegistered = false;

export function setActiveMediaDir(mediaDir: string): void {
  activeMediaDir = mediaDir;
}

export function ensureMediaVirtualModuleHook(): void {
  if (hooksRegistered) return;
  hooksRegistered = true;
  registerHooks({
    resolve(specifier, _context, nextResolve) {
      if (specifier === "cinecode:media") {
        return { shortCircuit: true, url: "cinecode-media://virtual" };
      }
      try {
        return nextResolve(specifier);
      } catch (err) {
        if (specifier === "cinecode" && (err as { code?: string }).code === "ERR_MODULE_NOT_FOUND") {
          return { shortCircuit: true, url: new URL("../index.js", import.meta.url).href };
        }
        throw err;
      }
    },
    load(url, _context, nextLoad) {
      if (url === "cinecode-media://virtual") {
        const { tree } = scanMediaCatalog(activeMediaDir);
        const source = `export default Object.freeze(${JSON.stringify(tree)});\n`;
        return { shortCircuit: true, format: "module", source };
      }
      return nextLoad(url);
    },
  });
}
