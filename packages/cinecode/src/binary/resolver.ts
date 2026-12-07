import { spawnSync } from "node:child_process";
import { accessSync, chmodSync, constants, existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { createError, ErrorCode } from "../errors/index.js";
import { recordWarning } from "../errors/degradations.js";
import { recordProcessSpawn } from "../media/instrumentation.js";
import {
  meetsMinimumFfmpegRequirements,
  probeFfmpegCapabilities,
  resetCapabilityCache,
  verifyBinaryIntegrity,
  type FfmpegBuildInfo,
  type FfmpegCapabilities,
} from "./capabilities.js";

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

export type BinaryKind = "ffmpeg" | "ffprobe";
export type BinaryProvenance = "config" | "environment" | "package" | "system";

export const SUPPORTED_FFMPEG_PLATFORMS: readonly string[] = [
  "win32-x64",
  "darwin-arm64",
  "darwin-x64",
  "linux-x64",
  "linux-arm64",
];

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
  };
  readonly root?: string;
}

export interface ResolveBinaryOptions {
  /** If false (default), does not spawn a child process to probe binary version. */
  readonly probeVersion?: boolean;
  readonly cacheDir?: string;
  readonly verifyIntegrity?: boolean;
  readonly packageResolve?: (id: string) => string;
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

export function platformPackageName(
  platform: string = process.platform,
  arch: string = process.arch,
): string | null {
  const key = `${platform}-${arch}`;
  return SUPPORTED_FFMPEG_PLATFORMS.includes(key) ? `@cinecode/ffmpeg-${key}` : null;
}

function executable(path: string): boolean {
  try {
    accessSync(resolve(path), constants.R_OK | constants.X_OK);
    return true;
  } catch { // Note: handled: inaccessible binary returns false to try next probe source
    return false;
  }
}

/** Repairs a bundled POSIX binary whose execute bit was stripped by a package manager. */
export function repairExecutable(path: string): boolean {
  if (executable(path)) return true;
  if (process.platform === "win32") return false;
  try {
    chmodSync(resolve(path), 0o755);
  } catch { // Note: handled: read-only install failure checked by executable() below
    return false;
  }
  return executable(path);
}

const versionCache = new Map<string, string>();
const binaryResolutionCache = new Map<string, BinaryResolution>();

export function resetBinaryCache(): void {
  versionCache.clear();
  binaryResolutionCache.clear();
  resetCapabilityCache();
}

export function versionOf(path: string, kind: BinaryKind): string {
  const cached = versionCache.get(path);
  if (cached !== undefined) return cached;
  try {
    recordProcessSpawn();
    const result = spawnSync(path, ["-hide_banner", "-version"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 5000,
    });
    if (result.error || result.status !== 0) {
      versionCache.set(path, "unknown");
      return "unknown";
    }
    const text = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
    const match = text.match(new RegExp(`${kind} version ([^\\s]+)`, "i"));
    const v = match?.[1] ?? "unknown";
    versionCache.set(path, v);
    return v;
  } catch {
    versionCache.set(path, "unknown");
    return "unknown";
  }
}

function systemPath(kind: BinaryKind): string | null {
  const command = process.platform === "win32" ? "where" : "which";
  try {
    const result = spawnSync(command, [kind], { encoding: "utf8", windowsHide: true, timeout: 5000 });
    if (result.error || result.status !== 0) return null;
    const path = `${result.stdout ?? ""}`.split(/\r?\n/)[0]?.trim();
    return path && executable(path) ? path : null;
  } catch { // Note: handled: system PATH lookup falls through to remaining probe sources
    return null;
  }
}

function readBuildInfo(pkgDir: string): FfmpegBuildInfo | undefined {
  const infoPath = join(pkgDir, "BUILD_INFO.json");
  if (!existsSync(infoPath)) return undefined;
  try {
    return JSON.parse(readFileSync(infoPath, "utf8")) as FfmpegBuildInfo;
  } catch { // Note: handled: corrupt optional BUILD_INFO.json omitted cleanly
    return undefined;
  }
}

function resolvePlatformPackage(
  kind: BinaryKind,
  options: ResolveBinaryOptions,
): BinaryResolution | null {
  const pkgName = platformPackageName();
  if (!pkgName) return null;

  const resolver = options.packageResolve ?? createRequire(import.meta.url).resolve;
  let pkgJsonPath: string;
  try {
    pkgJsonPath = resolver(`${pkgName}/package.json`);
  } catch { // Note: handled: optional platform package may not be installed
    return null;
  }

  const pkgDir = dirname(pkgJsonPath);
  const exeSuffix = process.platform === "win32" ? ".exe" : "";
  const binPath = resolve(pkgDir, "bin", `${kind}${exeSuffix}`);
  if (!existsSync(binPath)) return null;

  if (!repairExecutable(binPath)) {
    throw createError(
      ErrorCode.CC7004,
      { reason: `Bundled ${kind} binary is not executable: ${binPath}` },
      { fixHint: `Run chmod +x "${binPath}" or reinstall ${pkgName}, then rerun.` },
    );
  }

  const buildInfo = readBuildInfo(pkgDir);
  if (options.verifyIntegrity !== false && buildInfo?.sha256) {
    const expected = kind === "ffmpeg" ? buildInfo.sha256.ffmpeg : buildInfo.sha256.ffprobe;
    if (expected && /^[a-f0-9]{64}$/i.test(expected)) {
      const check = verifyBinaryIntegrity(binPath, expected, options.cacheDir);
      if (!check.ok) {
        throw createError(
          ErrorCode.CC7004,
          { reason: `Checksum mismatch for ${kind} in ${pkgName}: expected ${expected}, got ${check.actualSha256}` },
          { fixHint: `Reinstall ${pkgName} to restore a verified ${kind} binary.` },
        );
      }
    }
  }

  return {
    kind,
    path: binPath,
    version: options.probeVersion ? (buildInfo?.version ?? versionOf(binPath, kind)) : "unprobed",
    provenance: "package",
    packageName: pkgName,
    ...(buildInfo ? { buildInfo } : {}),
  };
}

/**
 * Resolution order:
 * 1. explicit config path (cinecode.config.ts `binaries.ffmpegPath` / `ffmpegPath`)
 * 2. explicit environment override (`CINECODE_FFMPEG_PATH` / `CINECODE_FFPROBE_PATH`)
 * 3. matching `@cinecode/ffmpeg-<os>-<arch>` package via `require.resolve`
 * 4. system `PATH` meeting minimum version and encoder requirements (with warning)
 */
export function resolveBinary(
  kind: BinaryKind,
  config: BinaryResolverConfig = {},
  options: ResolveBinaryOptions = {},
): BinaryResolution {
  const merged: BinaryResolverConfig = {
    ...activeBinaryConfig,
    ...config,
    binaries: {
      ...activeBinaryConfig.binaries,
      ...config.binaries,
    },
  };

  const projectRoot = merged.root ?? process.cwd();
  const configured = kind === "ffmpeg"
    ? (merged.binaries?.ffmpegPath ?? merged.ffmpegPath)
    : (merged.binaries?.ffprobePath ?? merged.ffprobePath);
  const environmentName = kind === "ffmpeg" ? "CINECODE_FFMPEG_PATH" : "CINECODE_FFPROBE_PATH";
  const envVal = process.env[environmentName];

  const cacheKey = `${kind}:${configured ?? ""}:${envVal ?? ""}:${projectRoot}`;
  if (!options.probeVersion && !options.packageResolve) {
    const cached = binaryResolutionCache.get(cacheKey);
    if (cached) return cached;
  }

  let result: BinaryResolution;

  if (configured !== undefined && configured.trim() !== "") {
    const resolvedPath = resolve(projectRoot, configured);
    if (!executable(resolvedPath)) {
      throw createError(ErrorCode.CC7004, {
        reason: `Configured ${kind} binary is not executable: ${resolvedPath}. Verify ${kind}Path in cinecode.config.ts.`,
      });
    }
    result = {
      kind,
      path: resolvedPath,
      version: options.probeVersion ? versionOf(resolvedPath, kind) : "unprobed",
      provenance: "config",
    };
  } else if (envVal !== undefined && envVal.trim() !== "") {
    const resolvedPath = resolve(envVal);
    if (!executable(resolvedPath)) {
      throw createError(ErrorCode.CC7004, {
        reason: `Environment ${kind} binary from ${environmentName} is not executable: ${resolvedPath}. Verify the path in ${environmentName}.`,
      });
    }
    result = {
      kind,
      path: resolvedPath,
      version: options.probeVersion ? versionOf(resolvedPath, kind) : "unprobed",
      provenance: "environment",
    };
  } else {
    const pkgResult = resolvePlatformPackage(kind, options);
    if (pkgResult) {
      result = pkgResult;
    } else {
      const system = systemPath(kind);
      if (system) {
        const resolvedSystem = resolve(system);
        let version = "unprobed";
        if (options.probeVersion) {
          version = versionOf(resolvedSystem, kind);
          if (kind === "ffmpeg") {
            const caps: FfmpegCapabilities = probeFfmpegCapabilities(resolvedSystem, { cacheDir: options.cacheDir });
            const check = meetsMinimumFfmpegRequirements(caps);
            if (!check.ok) {
              throw createError(ErrorCode.CC7004, {
                reason: `System ffmpeg at ${resolvedSystem} is unsupported: ${check.reason}`,
              });
            }
          }
        }
        recordWarning({
          code: ErrorCode.CC7004,
          message: `Using system ${kind} from PATH (${resolvedSystem}); bundled @cinecode/ffmpeg-* package is preferred.`,
          input: resolvedSystem,
        });
        result = {
          kind,
          path: resolvedSystem,
          version,
          provenance: "system",
        };
      } else {
        throw createError(ErrorCode.CC7004, {
          reason: `${kind} binary not found. Install ${platformPackageName() ?? "the matching @cinecode/ffmpeg-* package"}, put ${kind} on PATH, configure binaries in cinecode.config.ts, or set ${environmentName}.`,
        });
      }
    }
  }

  if (!options.probeVersion && !options.packageResolve) {
    binaryResolutionCache.set(cacheKey, result);
  }
  return result;
}
