import { existsSync, readdirSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import { createError, ErrorCode } from "../errors/index.js";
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
