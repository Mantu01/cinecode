import { registerHooks } from "node:module";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { scanMediaCatalog, type MediaTree } from "../authoring/media-catalog.js";
import {
  canonicalPath,
  isInsideDir,
  isInsideNodeModules,
  resolveCinecodeFallback,
  resolveProjectRelativePath,
  splitSpecifier,
} from "./resolve-specifier.js";
import { clearPendingImportWaiters, recordPendingImportWaiter } from "./pending-imports.js";

import {
  bumpModuleVersion,
  clearTrackedModuleState as resetHmrState,
  getHmrSwapCount,
  getModuleVersion,
  getModuleVersionCount,
  getTrackedReverseDeps,
  invalidateModuleTransitive,
  normalizeHmrTarget,
  recordReverseDep,
  resetHmrSwapCount,
  VIRTUAL_MEDIA_URL,
  type TransitiveInvalidationResult,
} from "./hmr-state.js";

export { resolveProjectRelativePath } from "./resolve-specifier.js";
export {
  bumpModuleVersion,
  getHmrSwapCount,
  getModuleVersion,
  getTrackedReverseDeps,
  invalidateModuleTransitive,
  recordReverseDep,
  resetHmrSwapCount,
  VIRTUAL_MEDIA_URL,
  type TransitiveInvalidationResult,
};

export interface HookProjectContext {
  readonly rootDir?: string;
  readonly mediaDir?: string;
  readonly readOnly?: boolean;
}

export interface ModuleHookStats {
  readonly registered: boolean;
  readonly rootDir: string;
  readonly mediaDir: string;
  readonly resolvedRelative: number;
  readonly resolvedVirtualMedia: number;
  readonly resolvedPackageFallback: number;
  readonly trackedEdges: number;
  readonly versionedModules: number;
}

let hooksRegistered = false;
let activeRootDir = process.env.CINECODE_PROJECT_ROOT
  ? canonicalPath(process.env.CINECODE_PROJECT_ROOT)
  : canonicalPath(process.cwd());
let activeMediaExplicit = Boolean(process.env.CINECODE_MEDIA_DIR);
let activeMediaDir = process.env.CINECODE_MEDIA_DIR
  ? canonicalPath(process.env.CINECODE_MEDIA_DIR)
  : canonicalPath(resolve(activeRootDir, "media"));

let activeReadOnly = false;
let virtualMediaDtsCache: string | null = null;
let resolvedRelative = 0;
let resolvedVirtualMedia = 0;
let resolvedPackageFallback = 0;

export function isPathInsideHookRoot(filePath: string): boolean {
  return isInsideDir(activeRootDir, filePath);
}

export function getActiveProjectRoot(): string {
  return activeRootDir;
}

export function isHookReadOnly(): boolean {
  return activeReadOnly;
}

function renderVirtualMediaDts(tree: MediaTree, indent = "  "): string {
  const entries = Object.entries(tree)
    .map(([key, val]) => {
      const safeKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
      if ("kind" in val && typeof val.kind === "string" && "path" in val && typeof val.path === "string") {
        return `${indent}  readonly ${safeKey}: MediaRef & { readonly kind: ${JSON.stringify(val.kind)} };`;
      }
      return `${indent}  readonly ${safeKey}: {\n${renderVirtualMediaDts(val as MediaTree, `${indent}  `)}\n${indent}  };`;
    })
    .join("\n");
  return entries;
}

/** Synthesizes the `cinecode:media` TypeScript declaration strictly in memory. */
export function buildVirtualMediaDts(mediaDir: string = activeMediaDir): string {
  const { tree } = scanMediaCatalog(mediaDir);
  const body = renderVirtualMediaDts(tree);
  const dts = [
    "// Auto-generated virtual declarations for Cinecode media assets.",
    'declare module "cinecode:media" {',
    "  export interface MediaRef {",
    '    readonly kind: "image" | "video" | "audio" | "font" | "other";',
    "    readonly path: string;",
    "    readonly name: string;",
    "  }",
    "  const media: {",
    body,
    "  };",
    "  export default media;",
    "}",
    "",
  ].join("\n");
  virtualMediaDtsCache = dts;
  return dts;
}

export function getCachedVirtualMediaDts(): string | null {
  return virtualMediaDtsCache;
}

export function setHookProjectContext(ctx: HookProjectContext): void {
  if (typeof ctx.readOnly === "boolean") {
    activeReadOnly = ctx.readOnly;
  }
  const prevRoot = activeRootDir;
  if (ctx.rootDir) {
    activeRootDir = canonicalPath(ctx.rootDir);
  }
  if (ctx.mediaDir) {
    activeMediaDir = isAbsolute(ctx.mediaDir)
      ? canonicalPath(ctx.mediaDir)
      : canonicalPath(resolve(activeRootDir, ctx.mediaDir));
    activeMediaExplicit = true;
    virtualMediaDtsCache = null;
  } else if (ctx.rootDir && (canonicalPath(ctx.rootDir) !== prevRoot || !activeMediaExplicit)) {
    activeMediaDir = canonicalPath(resolve(activeRootDir, "media"));
    activeMediaExplicit = false;
    virtualMediaDtsCache = null;
  }
}

export function updateLoaderMediaDir(mediaDir: string, rootDir?: string): void {
  setHookProjectContext({ ...(rootDir ? { rootDir } : {}), mediaDir });
}

export function clearTrackedModuleState(): void {
  resetHmrState();
  clearPendingImportWaiters();
  virtualMediaDtsCache = null;
  activeReadOnly = false;
  activeMediaExplicit = false;
  resolvedRelative = 0;
  resolvedVirtualMedia = 0;
  resolvedPackageFallback = 0;
}

export function getModuleHookStats(): ModuleHookStats {
  let trackedEdges = 0;
  for (const parents of getTrackedReverseDeps().values()) trackedEdges += parents.size;
  return {
    registered: hooksRegistered,
    rootDir: activeRootDir,
    mediaDir: activeMediaDir,
    resolvedRelative,
    resolvedVirtualMedia,
    resolvedPackageFallback,
    trackedEdges,
    versionedModules: getModuleVersionCount(),
  };
}

function buildVersionedFileUrl(resolvedPath: string, suffix = ""): string {
  const canonical = normalizeHmrTarget(resolvedPath);
  const url = new URL(`${pathToFileURL(canonical).href}${suffix}`);
  url.searchParams.delete("hmr");
  const gen = getModuleVersion(canonical);
  if (gen > 0) url.searchParams.set("hmr", String(gen));
  return url.href;
}

export function ensureUnifiedModuleHook(options?: HookProjectContext): void {
  if (options) setHookProjectContext(options);
  if (hooksRegistered) return;
  hooksRegistered = true;

  registerHooks({
    resolve(specifier, context, nextResolve) {
      const parentURL = context.parentURL;
      const parentFile = parentURL?.startsWith("file://")
        ? fileURLToPath(parentURL.split(/[?#]/, 1)[0]!)
        : null;
      const parentInProject = parentFile !== null && !isInsideNodeModules(parentFile) && isInsideDir(activeRootDir, parentFile);

      if (specifier === "cinecode:media") {
        if (parentInProject && parentFile) {
          recordReverseDep(VIRTUAL_MEDIA_URL, parentFile);
        }
        const gen = getModuleVersion(VIRTUAL_MEDIA_URL);
        return { shortCircuit: true, url: gen > 0 ? `${VIRTUAL_MEDIA_URL}?hmr=${gen}` : VIRTUAL_MEDIA_URL };
      }

      if (
        parentInProject &&
        parentFile &&
        (specifier.startsWith("./") || specifier.startsWith("../") || specifier === "." || specifier === "..")
      ) {
        const resolved = resolveProjectRelativePath(parentFile, specifier);
        if (resolved && !isInsideNodeModules(resolved) && isInsideDir(activeRootDir, resolved)) {
          recordReverseDep(resolved, parentFile);
          resolvedRelative += 1;
          const { suffix } = splitSpecifier(specifier);
          return nextResolve(buildVersionedFileUrl(resolved, suffix), context);
        }
        recordPendingImportWaiter(parentFile, specifier);
      }

      if (parentInProject && parentFile && specifier.startsWith("file://")) {
        const targetFile = fileURLToPath(specifier.split(/[?#]/, 1)[0]!);
        if (!isInsideNodeModules(targetFile) && isInsideDir(activeRootDir, targetFile)) {
          recordReverseDep(targetFile, parentFile);
          const { suffix } = splitSpecifier(specifier);
          return nextResolve(buildVersionedFileUrl(targetFile, suffix), context);
        }
      }

      try {
        return nextResolve(specifier, context);
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === "ERR_MODULE_NOT_FOUND" || code === "ERR_PACKAGE_PATH_NOT_EXPORTED") {
          const fallback = resolveCinecodeFallback(specifier);
          if (fallback) {
            resolvedPackageFallback += 1;
            return { shortCircuit: true, url: pathToFileURL(fallback).href };
          }
        }
        throw error;
      }
    },
    load(url, context, nextLoad) {
      if (url === VIRTUAL_MEDIA_URL || url.startsWith(`${VIRTUAL_MEDIA_URL}?`)) {
        resolvedVirtualMedia += 1;
        const { tree } = scanMediaCatalog(activeMediaDir);
        const source = `export default Object.freeze(${JSON.stringify(tree)});\n`;
        return { shortCircuit: true, format: "module", source };
      }
      return nextLoad(url, context);
    },
  });
}
