import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { createError, ErrorCode } from "../errors/index.js";
import type { AirDocument, AirNode } from "../ir/schema.js";
import { ensureUnifiedModuleHook, setHookProjectContext } from "../loader/ts-hook.js";
import { scanMediaCatalog, type DiscoveredFont, type MediaTree } from "./media-catalog.js";

export {
  scanMediaCatalog,
  toMediaIdentifier,
  type DiscoveredFont,
  type MediaCatalogResult,
  type MediaTree,
} from "./media-catalog.js";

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
  options?: { readonly readOnly?: boolean },
): { readonly dtsPath: string; readonly tree: MediaTree; readonly fonts: readonly DiscoveredFont[] } {
  const { tree, fonts } = scanMediaCatalog(mediaDir);
  const dtsPath = resolve(resolve(dirname(cacheDir), "types"), "media.d.ts");
  if (options?.readOnly) {
    return { dtsPath, tree, fonts };
  }
  const typesDir = dirname(dtsPath);
  mkdirSync(typesDir, { recursive: true });
  writeFileSync(dtsPath, generateMediaDts(tree), "utf8");
  return { dtsPath, tree, fonts };
}

export function validateAirMediaRefs(air: AirDocument, mediaDir: string, projectRoot?: string): void {
  const checkPath = (src: string): void => {
    const candidate = isAbsolute(src) ? src : resolve(mediaDir, src);
    const fromRoot = !isAbsolute(src) && projectRoot ? resolve(projectRoot, src) : candidate;
    if (!existsSync(candidate) && !existsSync(fromRoot)) {
      throw createError(ErrorCode.CC2001, { path: src });
    }
  };
  const checkNode = (node: AirNode): void => {
    if (
      node.type === "image" ||
      node.type === "video" ||
      node.type === "audio" ||
      node.type === "model3d" ||
      node.type === "multiCamera" ||
      node.type === "chromakey" ||
      node.type === "meshwarp"
    ) {
      checkPath(node.src);
    } else if (node.type === "svg" && node.src) {
      checkPath(node.src);
    } else if ("children" in node) {
      for (const child of node.children) checkNode(child);
    }
  };
  for (const tr of air.tracks) {
    for (const clip of tr.clips) checkNode(clip);
  }
}

export function setActiveMediaDir(mediaDir: string): void {
  setHookProjectContext({ mediaDir });
}

export function ensureMediaVirtualModuleHook(): void {
  ensureUnifiedModuleHook();
}
