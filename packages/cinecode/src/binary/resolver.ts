import { resolve } from "node:path";
import { createError, ErrorCode } from "../errors/index.js";
import { recordWarning } from "../errors/degradations.js";
import { isPathInside, resolveRealPathOrAncestor } from "../media/paths.js";
import {
  meetsMinimumFfmpegRequirements,
  probeFfmpegCapabilities,
  resetCapabilityCache,
  type FfmpegBuildInfo,
  type FfmpegCapabilities,
} from "./capabilities.js";
import {
  clearProbeVersionCache,
  isExecutableBinary,
  platformPackageName,
  repairExecutable,
  resolvePlatformPackage,
  resolveProjectBin,
  SUPPORTED_FFMPEG_PLATFORMS,
  systemPath,
  versionOf,
} from "./probe.js";

export {
  buildCapabilitiesFromOutputs,
  computeFileSha256,
  extractHardwareEncoders,
  meetsMinimumFfmpegRequirements,
  MINIMUM_FFMPEG_MAJOR_VERSION,
  parseFfmpegEncoders,
  parseFfmpegFilters,
  parseFfmpegVersion,
  probeFfmpegCapabilities,
  REQUIRED_SYSTEM_ENCODERS,
  resetCapabilityCache,
  summarizeKeyEncoders,
  verifyBinaryIntegrity,
  type FfmpegBuildInfo,
  type FfmpegCapabilities,
  type KeyEncodersSummary,
} from "./capabilities.js";
export { platformPackageName, repairExecutable, SUPPORTED_FFMPEG_PLATFORMS, versionOf };

export type BinaryKind = "ffmpeg" | "ffprobe";
export type BinaryProvenance = "config" | "project-bin" | "environment" | "package" | "system";

export interface BinaryResolution {
  readonly kind: BinaryKind;
  readonly path: string;
  readonly version: string;
  readonly provenance: BinaryProvenance;
  readonly packageName?: string;
  readonly buildInfo?: FfmpegBuildInfo;
}

export interface BinaryResolverConfig {
  readonly ffmpegPath?: string;
  readonly ffprobePath?: string;
  readonly binaries?: {
    readonly ffmpegPath?: string;
    readonly ffprobePath?: string;
    readonly allowSystemBinaries?: boolean;
    readonly strictIsolation?: boolean;
  };
  readonly project?: {
    readonly unsafeAllowExternalPaths?: boolean;
  };
  readonly root?: string;
  readonly allowSystemBinaries?: boolean;
  readonly strictIsolation?: boolean;
  readonly unsafeAllowExternalPaths?: boolean;
}

export interface ResolveBinaryOptions {
  /** If false (default), does not spawn a child process to probe binary version. */
  readonly probeVersion?: boolean;
  readonly cacheDir?: string;
  readonly verifyIntegrity?: boolean;
  readonly packageResolve?: (id: string) => string;
  readonly allowSystemBinaries?: boolean;
  readonly strictIsolation?: boolean;
  readonly unsafeAllowExternalPaths?: boolean;
}

let activeBinaryConfig: BinaryResolverConfig = {};

export function setBinaryConfig(config: BinaryResolverConfig): void {
  activeBinaryConfig = { ...config };
}

export function getBinaryConfig(): BinaryResolverConfig {
  return activeBinaryConfig;
}

export function resetBinaryConfig(): void {
  activeBinaryConfig = {};
}

const binaryResolutionCache = new Map<string, BinaryResolution>();

export function resetBinaryCache(): void {
  clearProbeVersionCache();
  binaryResolutionCache.clear();
  resetCapabilityCache();
}

/** Resolves `ffmpeg` or `ffprobe` prioritizing project config, `.cinecode/bin/`, project packages, then optional PATH. */
export function resolveBinary(
  kind: BinaryKind,
  config: BinaryResolverConfig = {},
  options: ResolveBinaryOptions = {},
): BinaryResolution {
  const merged: BinaryResolverConfig = {
    ...activeBinaryConfig,
    ...config,
    binaries: { ...activeBinaryConfig.binaries, ...config.binaries },
    project: { ...activeBinaryConfig.project, ...config.project },
  };

  const projectRoot = resolve(merged.root ?? process.env.CINECODE_PROJECT_ROOT ?? process.cwd());
  const hasExplicitRoot = Boolean(merged.root ?? process.env.CINECODE_PROJECT_ROOT);
  const strictIsolation = options.strictIsolation ?? merged.binaries?.strictIsolation ?? merged.strictIsolation ?? false;
  const unsafeAllowExternal =
    options.unsafeAllowExternalPaths ?? merged.unsafeAllowExternalPaths ?? merged.project?.unsafeAllowExternalPaths ?? false;
  const allowSystemBinaries =
    options.allowSystemBinaries ?? merged.binaries?.allowSystemBinaries ?? merged.allowSystemBinaries ?? true;

  const configured = kind === "ffmpeg" ? (merged.binaries?.ffmpegPath ?? merged.ffmpegPath) : (merged.binaries?.ffprobePath ?? merged.ffprobePath);
  const environmentName = kind === "ffmpeg" ? "CINECODE_FFMPEG_PATH" : "CINECODE_FFPROBE_PATH";
  const envVal = strictIsolation ? undefined : process.env[environmentName];

  const cacheKey = `${kind}:${configured ?? ""}:${envVal ?? ""}:${projectRoot}:${strictIsolation}:${allowSystemBinaries}:${unsafeAllowExternal}`;
  if (!options.probeVersion && !options.packageResolve) {
    const cached = binaryResolutionCache.get(cacheKey);
    if (cached) return cached;
  }

  let result: BinaryResolution;
  if (configured !== undefined && configured.trim() !== "") {
    const resolvedPath = resolve(projectRoot, configured);
    if ((hasExplicitRoot || strictIsolation) && !unsafeAllowExternal && !isPathInside(resolveRealPathOrAncestor(projectRoot), resolveRealPathOrAncestor(resolvedPath))) {
      throw createError(ErrorCode.CC1003, {
        key: `binaries.${kind}Path`,
        path: configured,
        reason: `configured binary path escapes projectRoot (${projectRoot}); set project.unsafeAllowExternalPaths: true to allow external paths`,
      });
    }
    if (!isExecutableBinary(resolvedPath)) {
      throw createError(ErrorCode.CC7004, {
        reason: `Configured ${kind} binary is not executable: ${resolvedPath}. Verify ${kind}Path in cinecode.config.ts.`,
      });
    }
    result = { kind, path: resolvedPath, version: options.probeVersion ? versionOf(resolvedPath, kind) : "unprobed", provenance: "config" };
  } else {
    const localBin = resolveProjectBin(kind, projectRoot, options);
    if (localBin) {
      result = localBin;
    } else if (envVal !== undefined && envVal.trim() !== "") {
      const resolvedPath = resolve(envVal);
      if (!isExecutableBinary(resolvedPath)) {
        throw createError(ErrorCode.CC7004, {
          reason: `Environment ${kind} binary from ${environmentName} is not executable: ${resolvedPath}. Verify the path in ${environmentName}.`,
        });
      }
      result = { kind, path: resolvedPath, version: options.probeVersion ? versionOf(resolvedPath, kind) : "unprobed", provenance: "environment" };
    } else {
      const pkgResult = resolvePlatformPackage(kind, projectRoot, unsafeAllowExternal, options);
      if (pkgResult) {
        result = pkgResult;
      } else if (allowSystemBinaries === false) {
        throw createError(ErrorCode.CC7004, {
          reason: `${kind} binary not found in .cinecode/bin or project dependencies, and system PATH fallback is disabled (allowSystemBinaries: false).`,
        });
      } else {
        const system = systemPath(kind);
        if (!system) {
          throw createError(ErrorCode.CC7004, {
            reason: `${kind} binary not found. Install into .cinecode/bin via \`cinecode doctor --install-binaries\`, configure binaries in cinecode.config.ts, or add ${kind} to PATH.`,
          });
        }
        const resolvedSystem = resolve(system);
        let version = "unprobed";
        if (options.probeVersion) {
          version = versionOf(resolvedSystem, kind);
          if (kind === "ffmpeg") {
            const caps: FfmpegCapabilities = probeFfmpegCapabilities(resolvedSystem, { cacheDir: options.cacheDir });
            const check = meetsMinimumFfmpegRequirements(caps);
            if (!check.ok) {
              throw createError(ErrorCode.CC7004, { reason: `System ffmpeg at ${resolvedSystem} is unsupported: ${check.reason}` });
            }
          }
        }
        recordWarning({
          code: ErrorCode.CC7004,
          message: strictIsolation
            ? `[strictIsolation] Using system ${kind} from PATH (${resolvedSystem}); project-local .cinecode/bin is preferred.`
            : `Using system ${kind} from PATH (${resolvedSystem}); project-local .cinecode/bin is preferred.`,
          input: resolvedSystem,
        });
        result = { kind, path: resolvedSystem, version, provenance: "system" };
      }
    }
  }

  if (!options.probeVersion && !options.packageResolve) {
    binaryResolutionCache.set(cacheKey, result);
  }
  return result;
}
