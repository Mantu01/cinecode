import { readFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import type { CinecodeConfig } from "../core/types/index.js";
import { createError, ErrorCode, isCinecodeError, mapUserModuleError } from "../errors/index.js";
import { isUserModuleFile, loadUserModule } from "../loader/index.js";
import { setUseSystemFonts } from "../renderer/text/font-fallback.js";
import {
  DEFERRED_ENV_CONFIG_SYMBOL,
  findMissingEnvVarsWithPaths,
  substituteEnvVarsConfig,
  type MissingEnvVar,
} from "./envsubst.js";
import { resolveConfigInheritance } from "./inherit.js";
import { migrateV1ToV2Transform } from "./migration/engine.js";
import {
  calculateAdaptiveChunkSize,
  createDefaultConfig,
  deepFreeze,
  DEFAULT_AUDIO,
  DEFAULT_CHUNK_SIZE,
  DEFAULT_COLOR_MANAGEMENT,
  DEFAULT_CONFIG,
  DEFAULT_DEV,
  DEFAULT_IMAGES,
  DEFAULT_PROJECT,
  DEFAULT_RENDER,
  DEFAULT_VIDEO,
  DEFAULTS,
  findConfigFile,
  getDefaultConfig,
  normalizeConfig,
  parseResolutionString,
  resolveConfigPath,
  SCHEMA_VERSION,
} from "./normalize.js";
import { applySetOverrides } from "../cli/parse/set-overrides.js";
import { rootOfConfig, validateProjectRoots } from "./roots.js";
import {
  assertNoConflictingAliases,
  assertNotCompositionExport,
  validateAuthoringConfig,
  validateNormalizedConfig,
} from "./validator.js";

export {
  calculateAdaptiveChunkSize,
  createDefaultConfig,
  deepFreeze,
  DEFAULT_AUDIO,
  DEFAULT_CHUNK_SIZE,
  DEFAULT_COLOR_MANAGEMENT,
  DEFAULT_CONFIG,
  DEFAULT_DEV,
  DEFAULT_IMAGES,
  DEFAULT_PROJECT,
  DEFAULT_RENDER,
  DEFAULT_VIDEO,
  DEFAULTS,
  findConfigFile,
  getDefaultConfig,
  normalizeConfig,
  parseResolutionString,
  resolveConfigPath,
  SCHEMA_VERSION,
};

export interface LoadConfigOptions {
  readonly configPath?: string;
  readonly fresh?: boolean;
  /** Project root the four roots resolve against; defaults to the config folder. */
  readonly root?: string;
  readonly allowErrors?: boolean;
  readonly setOverrides?: readonly string[];
}

export interface ConfigFieldTrace {
  readonly path: string;
  readonly value: unknown;
  readonly source: "explicit" | "inherited" | "default";
  readonly chain: readonly string[];
}

/** The loader's result: the normalized config plus the keys the author actually wrote and the resolution trace. */
export interface LoadedConfig {
  readonly config: CinecodeConfig;
  readonly explicit: ReadonlySet<string>;
  readonly trace: ReadonlyMap<string, ConfigFieldTrace>;
}

function buildResolutionTrace(
  config: CinecodeConfig,
  explicit: ReadonlySet<string>,
  chain: readonly string[],
  configPath: string,
): ReadonlyMap<string, ConfigFieldTrace> {
  const trace = new Map<string, ConfigFieldTrace>();

  function record(path: string, val: unknown): void {
    if (val === undefined) return;
    const isExplicit = explicit.has(path);
    const source: "explicit" | "inherited" | "default" = isExplicit
      ? "explicit"
      : chain.length > 1
        ? "inherited"
        : "default";
    const fieldChain = isExplicit ? [configPath] : chain.length > 1 ? chain : ["defaults"];
    trace.set(path, { path, value: val, source, chain: fieldChain });
  }

  function walk(prefix: string, obj: Record<string, unknown>): void {
    for (const [k, v] of Object.entries(obj)) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (v !== null && typeof v === "object" && !Array.isArray(v)) {
        walk(p, v as Record<string, unknown>);
      } else {
        record(p, v);
      }
    }
  }

  walk("", config as unknown as Record<string, unknown>);
  return trace;
}

/** Authoring paths present in a source document, for the precedence engine. */
export function explicitPathsOf(raw: unknown): ReadonlySet<string> {
  return new Set(collectExplicitPaths(raw ?? {}));
}

function collectExplicitPaths(value: unknown, prefix = ""): string[] {
  if (value === null || typeof value !== "object") return prefix ? [prefix] : [];
  if (Array.isArray(value)) {
    const items = value.flatMap((entry, index) => collectExplicitPaths(entry, `${prefix}[${index}]`));
    return prefix ? [prefix, ...items] : items;
  }
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    collectExplicitPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

function assertAuthoringSchema(raw: Record<string, unknown>, configPath: string): void {
  const { errors } = validateAuthoringConfig(raw, configPath);
  if (errors.length > 0) throw errors[0];
}

function assertEnvVarsPresent(missing: readonly MissingEnvVar[], configPath: string): void {
  if (missing.length === 0) return;
  const list = missing.map((entry) => `'${entry.name}' (at ${entry.path})`).join(", ");
  throw createError(
    ErrorCode.CC1005,
    {
      path: configPath,
      reason: `Missing required environment variable${missing.length > 1 ? "s" : ""} ${list}. Set ${missing.length > 1 ? "them" : "it"} before running cinecode: export ${missing[0]!.name}=...`,
    },
    { location: { file: configPath } },
  );
}

export async function loadConfigDocument(
  configPath: string,
  options: LoadConfigOptions = {},
): Promise<LoadedConfig> {
  const resolvedPath = resolve(configPath);
  const ext = extname(resolvedPath).toLowerCase();

  let rawConfig: Record<string, unknown>;
  try {
    if (isUserModuleFile(resolvedPath)) {
      rawConfig = await loadUserModule<Record<string, unknown>>(resolvedPath, dirname(resolvedPath), { fresh: options.fresh });
    } else if (ext === ".json") {
      const rawText = readFileSync(resolvedPath, "utf8");
      try {
        rawConfig = JSON.parse(rawText);
      } catch (parseError) {
        throw createError(
          ErrorCode.CC1006,
          { path: resolvedPath, reason: parseError instanceof Error ? parseError.message : String(parseError) },
          { location: { file: resolvedPath }, cause: parseError },
        );
      }
    } else {
      throw createError(ErrorCode.CC1007, { path: resolvedPath }, { location: { file: resolvedPath } });
    }
  } catch (e) {
    const mapped = mapUserModuleError(e, resolvedPath);
    if (isCinecodeError(e)) {
      e.location = mapped.location ?? { file: resolvedPath };
      if (mapped.codeFrame !== undefined && e.codeFrame === undefined) e.codeFrame = mapped.codeFrame;
      throw e;
    }
    const reason = e instanceof Error ? e.message : String(e);
    throw createError(
      ErrorCode.CC1005,
      { path: resolvedPath, reason },
      {
        location: mapped.location ?? { file: resolvedPath },
        fixHint: mapped.fixHint,
        codeFrame: mapped.codeFrame,
        cause: mapped.cause ?? e,
      },
    );
  }

  try {
    assertNotCompositionExport(rawConfig, resolvedPath);

    if (rawConfig.schemaVersion === 1) {
      migrateV1ToV2Transform(rawConfig);
      rawConfig.schemaVersion = SCHEMA_VERSION;
    } else if (rawConfig.schemaVersion !== undefined && rawConfig.schemaVersion !== SCHEMA_VERSION) {
      throw createError(
        ErrorCode.CC1004,
        { version: String(rawConfig.schemaVersion), expected: String(SCHEMA_VERSION) },
        {
          location: { file: resolvedPath },
          fixHint: `This Cinecode release supports schema version ${SCHEMA_VERSION}; upgrade cinecode or lower schemaVersion.`,
        },
      );
    }

    assertEnvVarsPresent(findMissingEnvVarsWithPaths(rawConfig), resolvedPath);
    const withEnv = substituteEnvVarsConfig(rawConfig);
    const { merged, chain } = await resolveConfigInheritance(resolvedPath, withEnv, options.root);
    const appliedOverrides = applySetOverrides(merged, options.setOverrides);
    const effectiveAuthoring = appliedOverrides.config;
    const overrideSet = new Set(appliedOverrides.overridePaths);

    const hasDeferredEnv = Boolean((rawConfig as Record<symbol, unknown>)[DEFERRED_ENV_CONFIG_SYMBOL]);
    const alreadyValidated =
      overrideSet.size === 0 &&
      !hasDeferredEnv &&
      Boolean((rawConfig as Record<symbol, unknown>)[Symbol.for("cinecode.definedConfig")]) &&
      rawConfig.extends === undefined;
    if (!options.allowErrors) {
      assertNoConflictingAliases(effectiveAuthoring, resolvedPath);
      if (!alreadyValidated) assertAuthoringSchema(effectiveAuthoring, resolvedPath);
    }

    const config = normalizeConfig(effectiveAuthoring);
    if (!options.allowErrors) {
      const normalized = validateNormalizedConfig(config, resolvedPath);
      if (normalized.errors.length > 0) throw normalized.errors[0];

      const rootErrors = validateProjectRoots(options.root ?? rootOfConfig(resolvedPath), config, {
        configPath: resolvedPath,
      });
      if (rootErrors.length > 0) {
        (rootErrors[0] as { issues?: readonly unknown[] }).issues = rootErrors;
        throw rootErrors[0];
      }
    }

    const { setBinaryConfig } = await import("../binary/resolver.js");
    setBinaryConfig({
      ffmpegPath: config.binaries?.ffmpegPath,
      ffprobePath: config.binaries?.ffprobePath,
      allowSystemBinaries: config.binaries?.allowSystemBinaries,
      strictIsolation: config.binaries?.strictIsolation,
      unsafeAllowExternalPaths: config.project.unsafeAllowExternalPaths,
      root: options.root ?? rootOfConfig(resolvedPath),
    });
    setUseSystemFonts(config.render.useSystemFonts === true);

    const explicit = explicitPathsOf(effectiveAuthoring);
    const traceMap = new Map(buildResolutionTrace(config, explicit, chain, resolvedPath));
    for (const overridePath of overrideSet) {
      const prev = traceMap.get(overridePath);
      if (prev) traceMap.set(overridePath, { ...prev, source: "explicit", chain: ["cli --set"] });
    }
    const trace = traceMap;
    deepFreeze(config);
    return { config, explicit, trace };
  } catch (e) {
    // Note: validation errors already carry their config location; never replace it with a caller frame
    if (isCinecodeError(e) && e.location?.file !== undefined) throw e;
    const mapped = mapUserModuleError(e, resolvedPath);
    if (isCinecodeError(e)) {
      e.location = mapped.location ?? { file: resolvedPath };
      if (mapped.codeFrame !== undefined && e.codeFrame === undefined) e.codeFrame = mapped.codeFrame;
      throw e;
    }
    const reason = e instanceof Error ? e.message : String(e);
    throw createError(
      ErrorCode.CC1005,
      { path: resolvedPath, reason },
      {
        location: mapped.location ?? { file: resolvedPath },
        fixHint: mapped.fixHint,
        codeFrame: mapped.codeFrame,
        cause: mapped.cause ?? e,
      },
    );
  }
}

export async function loadConfig(configPath: string, options: LoadConfigOptions = {}): Promise<CinecodeConfig> {
  return (await loadConfigDocument(configPath, options)).config;
}
