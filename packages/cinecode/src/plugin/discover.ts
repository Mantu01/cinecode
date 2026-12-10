import { existsSync, readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, extname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { recordDegradation } from "../errors/degradations.js";
import { ensureUnifiedModuleHook, getModuleVersion } from "../loader/ts-hook.js";
import { isPathInside, resolveRealPathOrAncestor } from "../media/paths.js";
import { parsePluginModule } from "./loader.js";
import type { CinecodePlugin, PluginKind, PluginManifest } from "./types.js";

export interface DiscoveredPlugin {
  readonly packageName: string;
  readonly packagePath: string;
  readonly entryPoint: string;
  readonly kinds: readonly PluginKind[];
}

export interface DiscoverPluginsOptions {
  readonly projectRoot?: string;
  readonly sourceDir?: string;
  readonly unsafeAllowExternalPaths?: boolean;
  readonly configPlugins?: readonly { readonly source: string; readonly enabled?: boolean }[];
}

export interface DiscoveryResult {
  readonly plugins: readonly CinecodePlugin[];
  readonly discovered: readonly DiscoveredPlugin[];
  readonly warnings: readonly string[];
  readonly blockedParentLeaks: readonly string[];
  readonly pluginSources?: ReadonlyMap<string, string>;
}

const ENTRY_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".cts"]);
const INDEX_BASENAMES = ["index.ts", "index.mts", "index.cts", "index.js", "index.mjs", "index.cjs"] as const;
const VALID_KINDS: readonly PluginKind[] = [
  "effect",
  "transition",
  "audioProcessor",
  "mediaSource",
  "renderer",
  "command",
  "encoder",
  "decoder",
  "imageProcessor",
];

interface PackageMarker {
  readonly entries: readonly string[];
  readonly kinds: readonly PluginKind[];
}

function isKind(value: unknown): value is PluginKind {
  return typeof value === "string" && (VALID_KINDS as readonly string[]).includes(value);
}

function normalizeKinds(value: unknown): PluginKind[] {
  if (typeof value === "string") return isKind(value) ? [value] : [];
  if (Array.isArray(value)) return value.filter(isKind);
  return [];
}

function normalizeEntries(value: unknown): string[] {
  if (typeof value === "string" && value.length > 0) return [value];
  if (Array.isArray(value)) return value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
  return [];
}

export function readPackageMarker(raw: unknown): PackageMarker | null {
  if (!raw || typeof raw !== "object") return null;
  const pkg = raw as Record<string, unknown>;
  const pluginMarker = pkg.cinecodePlugin as Record<string, unknown> | undefined;
  const cinecode = pkg.cinecode as Record<string, unknown> | undefined;
  const entries: string[] = [];
  const kinds: PluginKind[] = [];

  if (pluginMarker) {
    entries.push(...normalizeEntries(pluginMarker.entry), ...normalizeEntries(pluginMarker.entries));
    kinds.push(...normalizeKinds(pluginMarker.kind), ...normalizeKinds(pluginMarker.kinds));
  }
  if (cinecode) {
    entries.push(...normalizeEntries(cinecode.plugins), ...normalizeEntries(cinecode.entry));
    kinds.push(...normalizeKinds(cinecode.kind), ...normalizeKinds(cinecode.kinds));
  }
  if (entries.length === 0 && (pluginMarker || cinecode)) {
    const main = typeof pkg.module === "string" ? pkg.module : typeof pkg.main === "string" ? pkg.main : undefined;
    if (main) entries.push(main);
  }
  if (entries.length === 0) return null;
  return { entries: [...new Set(entries)], kinds: [...new Set(kinds)] };
}

async function readPackageJson(packageDir: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = await readFile(join(packageDir, "package.json"), "utf8");
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function inferKindsFromName(packageName: string): PluginKind[] {
  const name = packageName.toLowerCase();
  if (name.includes("transition")) return ["transition"];
  if (name.includes("audio")) return ["audioProcessor"];
  if (name.includes("encoder")) return ["encoder"];
  return ["effect"];
}

function isLocalPathRef(source: string): boolean {
  return source.startsWith("./") || source.startsWith("../") || source.startsWith("file:") || isAbsolute(source);
}

async function loadPluginEntry(
  entryPath: string,
  label: string,
  plugins: CinecodePlugin[],
  warnings: string[],
  seenNames: Set<string>,
  seenEntries: Set<string>,
  pluginSources: Map<string, string>,
): Promise<void> {
  const canonical = resolve(entryPath);
  if (seenEntries.has(canonical)) return;
  seenEntries.add(canonical);
  try {
    const pluginUrl = pathToFileURL(canonical);
    const hmrGen = getModuleVersion(canonical);
    if (hmrGen > 0) pluginUrl.searchParams.set("hmr", String(hmrGen));
    const mod = await import(pluginUrl.href);
    const plugin = parsePluginModule(mod, canonical);
    if (seenNames.has(plugin.manifest.name)) return;
    seenNames.add(plugin.manifest.name);
    pluginSources.set(plugin.manifest.name, canonical);
    plugins.push(plugin);
  } catch (error) {
    warnings.push(`Failed to load plugin ${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function discoverDirectoryPlugins(
  dirPath: string,
  projectRoot: string,
  unsafeAllowExternal: boolean,
  plugins: CinecodePlugin[],
  discovered: DiscoveredPlugin[],
  warnings: string[],
  blockedParentLeaks: string[],
  seenNames: Set<string>,
  seenEntries: Set<string>,
  pluginSources: Map<string, string>,
): Promise<void> {
  if (!existsSync(dirPath)) return;
  const realRoot = resolveRealPathOrAncestor(projectRoot);
  if (!unsafeAllowExternal && !isPathInside(realRoot, resolveRealPathOrAncestor(dirPath))) {
    blockedParentLeaks.push(dirPath);
    warnings.push(`Blocked plugin directory outside projectRoot: ${dirPath}`);
    return;
  }
  let entries;
  try {
    entries = await readdir(dirPath, { withFileTypes: true });
  } catch (error) {
    warnings.push(`Failed to scan plugins directory ${dirPath}: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = join(dirPath, entry.name);
    let candidatePath: string | null = null;
    if (entry.isFile() && ENTRY_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      candidatePath = fullPath;
    } else if (entry.isDirectory() || entry.isSymbolicLink()) {
      for (const indexName of INDEX_BASENAMES) {
        const idxPath = join(fullPath, indexName);
        if (existsSync(idxPath)) {
          candidatePath = idxPath;
          break;
        }
      }
    }
    if (!candidatePath) continue;
    if (!unsafeAllowExternal && !isPathInside(realRoot, resolveRealPathOrAncestor(candidatePath))) {
      blockedParentLeaks.push(candidatePath);
      warnings.push(`Blocked plugin file escaping projectRoot: ${candidatePath}`);
      continue;
    }
    discovered.push({ packageName: entry.name, packagePath: dirPath, entryPoint: candidatePath, kinds: inferKindsFromName(entry.name) });
    await loadPluginEntry(candidatePath, entry.name, plugins, warnings, seenNames, seenEntries, pluginSources);
  }
}

async function discoverDeclaredPackagePlugins(
  projectRoot: string,
  unsafeAllowExternal: boolean,
  plugins: CinecodePlugin[],
  discovered: DiscoveredPlugin[],
  warnings: string[],
  blockedParentLeaks: string[],
  seenNames: Set<string>,
  seenEntries: Set<string>,
  pluginSources: Map<string, string>,
): Promise<void> {
  const pkgJsonPath = join(projectRoot, "package.json");
  if (!existsSync(pkgJsonPath)) return;
  const rawPkg = await readPackageJson(projectRoot);
  if (!rawPkg) return;

  const deps = {
    ...(rawPkg.dependencies as Record<string, unknown> | undefined),
    ...(rawPkg.devDependencies as Record<string, unknown> | undefined),
  };
  const depNames = Object.keys(deps).sort();
  if (depNames.length === 0) return;

  const req = createRequire(pkgJsonPath);
  const localNodeModules = resolve(projectRoot, "node_modules");
  const realLocalNodeModules = resolveRealPathOrAncestor(localNodeModules);

  for (const depName of depNames) {
    const directPkgJson = join(localNodeModules, depName, "package.json");
    let pkgDir: string;
    if (existsSync(directPkgJson)) {
      pkgDir = dirname(directPkgJson);
    } else {
      try {
        const candidatePkgJson = req.resolve(`${depName}/package.json`);
        if (!unsafeAllowExternal && !isPathInside(realLocalNodeModules, resolveRealPathOrAncestor(candidatePkgJson))) {
          blockedParentLeaks.push(depName);
          warnings.push(`Blocked hoisted parent plugin dependency "${depName}" outside ${localNodeModules}`);
          continue;
        }
        pkgDir = dirname(candidatePkgJson);
      } catch {
        continue;
      }
    }

    const pkgData = await readPackageJson(pkgDir);
    if (!pkgData) continue;
    const marker = readPackageMarker(pkgData);
    if (!marker) continue;

    for (const relEntry of marker.entries) {
      const entryPoint = resolve(pkgDir, relEntry);
      if (!existsSync(entryPoint)) {
        warnings.push(`Skipped ${depName}: entry point not found (${relEntry})`);
        continue;
      }
      if (!ENTRY_EXTENSIONS.has(extname(entryPoint).toLowerCase())) {
        warnings.push(`Skipped ${depName}: unsupported entry extension ${extname(entryPoint)}`);
        continue;
      }
      const kinds = marker.kinds.length > 0 ? marker.kinds : inferKindsFromName(depName);
      discovered.push({ packageName: depName, packagePath: pkgDir, entryPoint, kinds });
      await loadPluginEntry(entryPoint, depName, plugins, warnings, seenNames, seenEntries, pluginSources);
    }
  }
}

/** Discovers project-local and declared dependency plugins strictly within `projectRoot`. */
export async function discoverPluginsDetailed(
  baseDir: string,
  options: DiscoverPluginsOptions = {},
): Promise<DiscoveryResult> {
  const projectRoot = resolve(options.projectRoot ?? baseDir);
  const unsafeAllowExternal = options.unsafeAllowExternalPaths === true;
  const sourceDir = options.sourceDir
    ? (isAbsolute(options.sourceDir) ? resolve(options.sourceDir) : resolve(projectRoot, options.sourceDir))
    : resolve(projectRoot, "src");
  const realRoot = resolveRealPathOrAncestor(projectRoot);

  ensureUnifiedModuleHook({ rootDir: projectRoot });

  const plugins: CinecodePlugin[] = [];
  const discovered: DiscoveredPlugin[] = [];
  const warnings: string[] = [];
  const blockedParentLeaks: string[] = [];
  const seenNames = new Set<string>();
  const seenEntries = new Set<string>();
  const pluginSources = new Map<string, string>();

  for (const cfg of options.configPlugins ?? []) {
    if (cfg.enabled === false || !isLocalPathRef(cfg.source)) continue;
    const resolved = cfg.source.startsWith("file:") ? cfg.source : resolve(projectRoot, cfg.source);
    if (!cfg.source.startsWith("file:") && !unsafeAllowExternal && !isPathInside(realRoot, resolveRealPathOrAncestor(resolved))) {
      blockedParentLeaks.push(cfg.source);
      warnings.push(`[CC1003] Blocked external plugin path "${cfg.source}" outside projectRoot (${projectRoot})`);
    }
  }

  const sourcePluginsDir = join(sourceDir, "plugins");
  await discoverDirectoryPlugins(sourcePluginsDir, projectRoot, unsafeAllowExternal, plugins, discovered, warnings, blockedParentLeaks, seenNames, seenEntries, pluginSources);

  const rootPluginsDir = join(projectRoot, "plugins");
  if (resolve(rootPluginsDir) !== resolve(sourcePluginsDir)) {
    await discoverDirectoryPlugins(rootPluginsDir, projectRoot, unsafeAllowExternal, plugins, discovered, warnings, blockedParentLeaks, seenNames, seenEntries, pluginSources);
  }

  await discoverDeclaredPackagePlugins(projectRoot, unsafeAllowExternal, plugins, discovered, warnings, blockedParentLeaks, seenNames, seenEntries, pluginSources);

  return { plugins, discovered, warnings, blockedParentLeaks, pluginSources };
}

export async function discoverPlugins(
  baseDir: string,
  options: DiscoverPluginsOptions = {},
): Promise<readonly CinecodePlugin[]> {
  const { plugins, warnings } = await discoverPluginsDetailed(baseDir, options);
  for (const warning of warnings) {
    recordDegradation({
      code: "CC8006",
      what: "plugin discovery warning",
      reason: warning,
      instead: "plugin skipped",
    });
  }
  return plugins;
}

export function manifestFromPackageJson(packageDir: string): PluginManifest | null {
  const jsonPath = join(packageDir, "package.json");
  if (!existsSync(jsonPath)) return null;
  try {
    const raw = JSON.parse(readFileSync(jsonPath, "utf8")) as Record<string, unknown>;
    const marker = readPackageMarker(raw);
    if (!marker) return null;
    return {
      name: typeof raw.name === "string" ? raw.name : "unknown",
      version: typeof raw.version === "string" ? raw.version : "0.0.0",
      kind: marker.kinds[0] ?? "effect",
      main: marker.entries[0],
    };
  } catch {
    return null;
  }
}
