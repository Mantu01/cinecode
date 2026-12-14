import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type { CinecodeConfig, ManifestEntryBase } from "../core/types/index.js";
import { createError, ErrorCode, type CinecodeError } from "../errors/index.js";
import { checkEntryExport } from "./brands.js";
import { validateEntryDuration } from "./duration.js";
import { loadModuleFile } from "./loader.js";

export async function validateManifestEntryFile(params: {
  readonly kind: "image" | "audio" | "scene" | "timeline" | "character" | "motion";
  readonly index: number;
  readonly entry: ManifestEntryBase & { readonly file: string };
  readonly root: string;
  readonly manifestPath: string;
  readonly fps: number;
  readonly config: CinecodeConfig;
  readonly moduleCache?: Map<string, unknown>;
  readonly errors: CinecodeError[];
}): Promise<void> {
  const { kind, index, entry, root, manifestPath, fps, config, moduleCache, errors } = params;
  if (isAbsolute(entry.file)) {
    errors.push(createError(
      ErrorCode.CC1003,
      {
        key: `${kind}s[${index}].file`,
        path: entry.file,
        reason: `entry "${entry.id}" declared path "${entry.file}" must be relative to the manifest`,
      },
      { location: { file: manifestPath, clip: entry.id } },
    ));
    return;
  }

  const manifestDir = resolve(manifestPath, "..");
  const resolvedFile = resolve(manifestDir, entry.file);
  const sourceDir = resolve(root, config.project?.sourceDir ?? config.sourceDir ?? "./src");
  let realFile: string;
  // Note: handled: default value used when optional input is unreadable
  try { realFile = realpathSync.native(resolvedFile); } catch { realFile = resolvedFile; }
  let realSource: string;
  // Note: handled: default value used when optional input is unreadable
  try { realSource = realpathSync.native(sourceDir); } catch { realSource = sourceDir; }

  const relToSource = relative(realSource, realFile);
  const outsideSource = relToSource.startsWith("..") || isAbsolute(relToSource);
  const relToRoot = relative(root, realFile);
  const outsideRoot = relToRoot.startsWith("..") || isAbsolute(relToRoot);

  if (outsideRoot || (outsideSource && (config.project?.sourceDir !== undefined || config.sourceDir !== undefined))) {
    errors.push(createError(
      ErrorCode.CC1003,
      {
        key: `${kind}s[${index}].file`,
        path: entry.file,
        reason: `entry "${entry.id}" declared path "${entry.file}" resolves outside source directory "${realSource}" (resolved: "${realFile}")`,
      },
      { location: { file: manifestPath, clip: entry.id } },
    ));
    return;
  }

  if (!existsSync(resolvedFile)) {
    errors.push(createError(
      ErrorCode.CC1009,
      { path: `${resolvedFile} (entry "${entry.id}", declared: "${entry.file}")` },
      {
        location: { file: resolvedFile, clip: entry.id },
        fixHint: `Create file "${resolvedFile}" for entry "${entry.id}" or update declared path "${entry.file}" in ${manifestPath}`,
      },
    ));
    return;
  }

  let moduleExports: unknown;
  try {
    if (moduleCache?.has(resolvedFile)) {
      moduleExports = moduleCache.get(resolvedFile);
    } else {
      moduleExports = await loadModuleFile<unknown>(resolvedFile, manifestDir, {});
      moduleCache?.set(resolvedFile, moduleExports);
      moduleCache?.set(entry.file, moduleExports);
    }
  } catch (error) {
    errors.push(createError(
      ErrorCode.CC1010,
      { path: entry.file, reason: `failed to load module for entry "${entry.id}": ${error instanceof Error ? error.message : String(error)}` },
      { location: { file: resolvedFile, clip: entry.id }, cause: error },
    ));
    return;
  }

  const exported = checkEntryExport(kind, moduleExports);
  if (!exported.ok) {
    errors.push(createError(
      ErrorCode.CC3008,
      {
        path: entry.file,
        expected: `${exported.expected} for entry "${entry.id}"; received ${exported.received}`,
      },
      {
        location: { file: resolvedFile, clip: entry.id },
        fixHint: `Export ${exported.expected} from "${entry.file}" for entry "${entry.id}"`,
      },
    ));
  } else if (kind === "scene" || kind === "timeline") {
    errors.push(...validateEntryDuration(entry, kind, moduleExports, fps, manifestPath));
  }
}
