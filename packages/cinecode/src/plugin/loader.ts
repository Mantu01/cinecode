import { pathToFileURL } from "node:url";
import { dirname, isAbsolute, resolve } from "node:path";
import { existsSync } from "node:fs";
import { ensureUnifiedModuleHook, getModuleVersion, isPathInsideHookRoot } from "../loader/ts-hook.js";
import { isPathInside, resolveRealPathOrAncestor } from "../media/paths.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { degradationCode, recordDegradation } from "../errors/degradations.js";
import type { CinecodeConfig } from "../core/types/index.js";
import type { CinecodePlugin, PluginManifest } from "./types.js";
import { PluginRegistry } from "./registry.js";
import { checkPluginDeprecation, formatDeprecationNotice } from "./sdk.js";
import { CINECODE_VERSION } from "../version.js";
import { PLUGIN_API_VERSION } from "./sdk.js";
import {
  assertDependencies,
  checkDependencies,
  readPluginPkg,
  isCompatibleVersion,
  type PackagePluginInfo,
  type PluginDependencyIssue,
} from "./loader-manifest.js";

export {
  assertDependencies,
  checkDependencies,
  readPluginPkg,
  isCompatibleVersion,
  type PackagePluginInfo,
  type PluginDependencyIssue,
};

export interface LoadPluginOptions {
  readonly options?: Record<string, unknown>;
  readonly registry?: PluginRegistry;
  readonly rootDir?: string;
  readonly enforceBoundary?: boolean;
  readonly unsafeAllowExternalPaths?: boolean;
}

function validatePlugin(plugin: unknown, source: string): CinecodePlugin {
  if (!plugin || typeof plugin !== "object") {
    throw createError(ErrorCode.CC8001, { plugin: source, reason: "module does not export a plugin object" });
  }
  const candidate = plugin as Partial<CinecodePlugin> & { default?: Partial<CinecodePlugin> };
  const resolved = (candidate.manifest ? candidate : candidate.default && candidate.default.manifest ? candidate.default : candidate) as Partial<CinecodePlugin>;
  if (!resolved.manifest || typeof resolved.manifest !== "object") {
    throw createError(ErrorCode.CC8001, { plugin: source, reason: "plugin is missing a manifest" });
  }
  if (typeof resolved.manifest.name !== "string" || resolved.manifest.name.length === 0) {
    throw createError(ErrorCode.CC8001, { plugin: source, reason: "manifest.name must be a non-empty string" });
  }
  if (typeof resolved.manifest.version !== "string") {
    throw createError(ErrorCode.CC8001, { plugin: source, reason: "manifest.version must be a semver string" });
  }
  if (typeof resolved.manifest.kind !== "string") {
    throw createError(ErrorCode.CC8001, { plugin: source, reason: "manifest.kind must be a plugin kind" });
  }
  if (resolved.hooks && typeof resolved.hooks !== "object") {
    throw createError(ErrorCode.CC8001, { plugin: resolved.manifest.name, reason: "hooks must be an object" });
  }

  if (resolved.manifest.permissions && !Array.isArray(resolved.manifest.permissions)) {
    throw createError(ErrorCode.CC8001, { plugin: resolved.manifest.name, reason: "manifest.permissions must be an array of strings" });
  }
  if (resolved.manifest.apiVersion && !isCompatibleVersion(resolved.manifest.apiVersion, PLUGIN_API_VERSION)) {
    throw createError(ErrorCode.CC8001, {
      plugin: resolved.manifest.name,
      reason: `targets plugin API ${resolved.manifest.apiVersion}, which is incompatible with ${PLUGIN_API_VERSION}`,
    });
  }
  if (resolved.manifest.minEngineVersion && !isCompatibleVersion(`>=${resolved.manifest.minEngineVersion}`, CINECODE_VERSION)) {
    throw createError(ErrorCode.CC8001, {
      plugin: resolved.manifest.name,
      reason: `requires Cinecode >=${resolved.manifest.minEngineVersion}, but running ${CINECODE_VERSION}`,
    });
  }

  const deprecation = checkPluginDeprecation(resolved.manifest as PluginManifest);
  if (deprecation.isDeprecated || deprecation.isIncompatible) {
    recordDegradation({
      code: "CC8006",
      what: "deprecated or incompatible plugin",
      reason: formatDeprecationNotice(resolved.manifest as PluginManifest, deprecation),
      instead: "plugin loaded with deprecation notice",
    });
  }

  return resolved as CinecodePlugin;
}

export function parsePluginModule(mod: unknown, source: string): CinecodePlugin {
  const ns = (mod ?? {}) as Record<string, unknown>;
  const candidates = [ns.default, ns.plugin, ns];
  for (const candidate of candidates) {
    if (candidate && typeof candidate === "object" && (candidate as Record<string, unknown>).manifest) {
      return validatePlugin(candidate, source);
    }
  }
  throw createError(ErrorCode.CC8001, { plugin: source, reason: "no plugin export found (expected default export with a manifest)" });
}

export async function loadPluginFromFile(filePath: string, options: LoadPluginOptions = {}): Promise<CinecodePlugin> {
  const base = options.rootDir ?? process.cwd();
  const resolved = isAbsolute(filePath) ? filePath : resolve(base, filePath);
  if (options.enforceBoundary && options.rootDir && options.unsafeAllowExternalPaths !== true) {
    const realRoot = resolveRealPathOrAncestor(options.rootDir);
    const realTarget = resolveRealPathOrAncestor(resolved);
    if (!isPathInside(realRoot, realTarget)) {
      throw createError(ErrorCode.CC1003, {
        key: "plugins",
        path: filePath,
        reason: `plugin path escapes projectRoot (${options.rootDir}); set project.unsafeAllowExternalPaths: true to allow external plugins`,
      });
    }
  }
  if (!existsSync(resolved)) {
    throw createError(ErrorCode.CC8001, { plugin: filePath, reason: `file not found: ${resolved}` });
  }
  // Note: preserve wider active project root when already containing resolved plugin; otherwise scope to plugin dir
  if (options.rootDir) {
    ensureUnifiedModuleHook({ rootDir: options.rootDir });
  } else if (!isPathInsideHookRoot(resolved)) {
    ensureUnifiedModuleHook({ rootDir: dirname(resolved) });
  } else {
    ensureUnifiedModuleHook();
  }
  let mod: unknown;
  try {
    const pluginUrl = pathToFileURL(resolved);
    const hmrGen = getModuleVersion(resolved);
    if (hmrGen > 0) pluginUrl.searchParams.set("hmr", String(hmrGen));
    mod = await import(pluginUrl.href);
  } catch (error) {
    throw createError(ErrorCode.CC8001, { plugin: filePath, reason: error instanceof Error ? error.message : String(error) });
  }
  const plugin = parsePluginModule(mod, filePath);
  options.registry?.register(plugin, options.options ?? {}, resolved);
  return plugin;
}

export async function loadPluginFromPackage(packageName: string, options: LoadPluginOptions = {}): Promise<CinecodePlugin> {
  let mod: unknown;
  try {
    mod = await import(packageName);
  } catch (error) {
    throw createError(ErrorCode.CC8001, { plugin: packageName, reason: error instanceof Error ? error.message : String(error) });
  }
  const plugin = parsePluginModule(mod, packageName);
  options.registry?.register(plugin, options.options ?? {}, packageName);
  return plugin;
}

export async function loadPlugin(spec: string, options: LoadPluginOptions = {}): Promise<CinecodePlugin> {
  const looksLikePath =
    spec.startsWith("./") ||
    spec.startsWith("../") ||
    spec.startsWith("file:") ||
    isAbsolute(spec) ||
    /\.(m?js|c?js|m?ts|c?ts)$/.test(spec);
  return looksLikePath ? loadPluginFromFile(spec, options) : loadPluginFromPackage(spec, options);
}

export interface PluginConfigEntryLike {
  readonly source: string;
  readonly options?: Readonly<Record<string, unknown>>;
  readonly enabled?: boolean;
}

/**
 * Load every enabled plugin declared in `cinecode.config.ts`, validate
 * dependencies across the batch, then initialize the registry. Config entries
 * are the canonical plugin wiring for a project.
 */
export async function loadPluginsFromConfig(
  entries: readonly PluginConfigEntryLike[] | undefined,
  registry: PluginRegistry,
  options: {
    readonly rootDir?: string;
    readonly sourceDir?: string;
    readonly autoDiscover?: boolean;
    readonly allowlist?: readonly string[];
    readonly enforceBoundary?: boolean;
    readonly unsafeAllowExternalPaths?: boolean;
  } = {},
): Promise<readonly CinecodePlugin[]> {
  const allowlist = options.allowlist ? new Set(options.allowlist) : null;
  const enforceBoundary = options.enforceBoundary ?? Boolean(options.rootDir);
  const loaded: CinecodePlugin[] = [];
  for (const entry of entries ?? []) {
    if (entry.enabled === false) continue;
    try {
      if (allowlist && !allowlist.has(entry.source)) {
        throw createError(ErrorCode.CC8001, {
          plugin: entry.source,
          reason: "plugin is not in config.pluginAllowlist",
        });
      }
      const plugin = await loadPlugin(entry.source, {
        options: entry.options ?? {},
        registry,
        rootDir: options.rootDir,
        enforceBoundary,
        unsafeAllowExternalPaths: options.unsafeAllowExternalPaths,
      });
      if (allowlist && !allowlist.has(entry.source) && !allowlist.has(plugin.manifest.name)) {
        throw createError(ErrorCode.CC8001, {
          plugin: plugin.manifest.name,
          reason: "plugin is not in config.pluginAllowlist",
        });
      }
      loaded.push(plugin);
    } catch (error) {
      if (entry.options?.strict === true || (allowlist && error && typeof error === "object" && (error as { code?: string }).code === ErrorCode.CC8001)) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      const code = error && typeof error === "object" && typeof (error as { code?: unknown }).code === "string"
        ? String((error as { code: string }).code)
        : degradationCode(message);
      recordDegradation({
        code,
        what: "plugin load failed",
        reason: message,
        input: entry.source,
        instead: "the render continues without this plugin",
      });
    }
  }

  if (options.autoDiscover !== false) {
    const { discoverPluginsDetailed } = await import("./discover.js");
    const result = await discoverPluginsDetailed(options.rootDir ?? process.cwd(), {
      projectRoot: options.rootDir ?? process.cwd(),
      sourceDir: options.sourceDir,
      unsafeAllowExternalPaths: options.unsafeAllowExternalPaths,
      configPlugins: entries,
    });
    for (const warning of result.warnings) {
      recordDegradation({ code: ErrorCode.CC8006, what: "plugin discovery warning", reason: warning, instead: "plugin skipped" });
    }
    const sourceByName = new Map<string, string>();
    for (const item of result.discovered) {
      if (item.entryPoint) sourceByName.set(item.packageName, item.entryPoint);
    }
    for (const plugin of result.plugins) {
      if (registry.has(plugin.manifest.name)) continue;
      if (allowlist && !allowlist.has(plugin.manifest.name)) continue;
      const entryPoint = result.pluginSources?.get(plugin.manifest.name) ?? sourceByName.get(plugin.manifest.name);
      registry.register(plugin, {}, entryPoint);
      loaded.push(plugin);
    }
  }

  if (loaded.length === 0) return [];
  assertDependencies(loaded);
  await registry.init();
  return loaded;
}

/** Loads explicitly configured plugins plus auto-discovered packages. */
export async function loadProjectPlugins(
  config: CinecodeConfig,
  registry: PluginRegistry,
  rootDir = process.cwd(),
): Promise<readonly CinecodePlugin[]> {
  registry.setAutoDiscovery(config.autoDiscoverPlugins !== false);
  registry.setPrecedence(config.pluginPrecedence ?? []);
  const projectBlock = (config as { project?: { unsafeAllowExternalPaths?: boolean; sourceDir?: string } }).project;
  return loadPluginsFromConfig(config.plugins, registry, {
    rootDir,
    sourceDir: config.sourceDir ?? projectBlock?.sourceDir,
    autoDiscover: config.autoDiscoverPlugins !== false,
    allowlist: config.pluginAllowlist,
    enforceBoundary: true,
    unsafeAllowExternalPaths: projectBlock?.unsafeAllowExternalPaths === true,
  });
}
