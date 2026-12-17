import { spawnSync } from "node:child_process";
import { accessSync, chmodSync, constants, existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { delimiter, dirname, extname, join, resolve } from "node:path";
import { createError, ErrorCode } from "../errors/index.js";
import { recordProcessSpawn } from "../media/cache-helpers.js";
import { isPathInside, resolveRealPathOrAncestor } from "../media/paths.js";
import {
  verifyBinaryIntegrity,
  type FfmpegBuildInfo,
} from "./capabilities.js";
import type { BinaryKind, BinaryResolution, ResolveBinaryOptions } from "./resolver.js";

export const SUPPORTED_FFMPEG_PLATFORMS: readonly string[] = [
  "win32-x64",
  "win32-arm64",
  "darwin-arm64",
  "darwin-x64",
  "linux-x64",
  "linux-arm64",
];

const versionCache = new Map<string, string>();

export function clearProbeVersionCache(): void {
  versionCache.clear();
}

export function platformPackageName(
  platform: string = process.platform,
  arch: string = process.arch,
): string | null {
  const key = `${platform}-${arch}`;
  return SUPPORTED_FFMPEG_PLATFORMS.includes(key) ? `@cinecode/ffmpeg-${key}` : null;
}

export function isExecutableBinary(targetPath: string): boolean {
  try {
    const resolved = resolve(targetPath);
    if (!statSync(resolved).isFile()) return false;
    accessSync(resolved, process.platform === "win32" ? constants.R_OK : constants.R_OK | constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Repairs a bundled POSIX binary whose execute bit was stripped by a package manager. */
export function repairExecutable(targetPath: string): boolean {
  if (isExecutableBinary(targetPath)) return true;
  if (process.platform === "win32") return false;
  try {
    chmodSync(resolve(targetPath), 0o755);
  } catch {
    return false;
  }
  return isExecutableBinary(targetPath);
}

export function versionOf(targetPath: string, kind: BinaryKind): string {
  const cached = versionCache.get(targetPath);
  if (cached !== undefined) return cached;
  try {
    recordProcessSpawn();
    const result = spawnSync(targetPath, ["-hide_banner", "-version"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 5000,
    });
    if (result.error || result.status !== 0) {
      versionCache.set(targetPath, "unknown");
      return "unknown";
    }
    const text = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
    const match = text.match(new RegExp(`${kind} version ([^\\s]+)`, "i"));
    const v = match?.[1] ?? "unknown";
    versionCache.set(targetPath, v);
    return v;
  } catch {
    versionCache.set(targetPath, "unknown");
    return "unknown";
  }
}

export function systemPath(kind: BinaryKind): string | null {
  return scanSystemPathForExecutable(kind, { isExecutable: isExecutableBinary });
}

function readBuildInfo(pkgDir: string): FfmpegBuildInfo | undefined {
  const infoPath = join(pkgDir, "BUILD_INFO.json");
  if (!existsSync(infoPath)) return undefined;
  try {
    return JSON.parse(readFileSync(infoPath, "utf8")) as FfmpegBuildInfo;
  } catch {
    return undefined;
  }
}

function readProjectBinChecksum(binDir: string, kind: BinaryKind): string | undefined {
  const checksumsPath = join(binDir, "checksums.json");
  if (!existsSync(checksumsPath)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(checksumsPath, "utf8")) as {
      checksums?: Partial<Record<BinaryKind, string>>;
      ffmpeg?: string;
      ffprobe?: string;
    };
    return parsed.checksums?.[kind] ?? parsed[kind];
  } catch {
    return undefined;
  }
}

export function resolveProjectBin(
  kind: BinaryKind,
  projectRoot: string,
  options: ResolveBinaryOptions,
): BinaryResolution | null {
  const exeSuffix = process.platform === "win32" ? ".exe" : "";
  const binDir = join(projectRoot, ".cinecode", "bin");
  const binPath = join(binDir, `${kind}${exeSuffix}`);
  if (!existsSync(binPath)) return null;
  if (!repairExecutable(binPath)) {
    throw createError(ErrorCode.CC7004, { reason: `Project ${kind} binary is not executable: ${binPath}` });
  }
  const expectedSha256 = readProjectBinChecksum(binDir, kind);
  if (expectedSha256 && options.verifyIntegrity !== false) {
    const check = verifyBinaryIntegrity(binPath, expectedSha256, options.cacheDir);
    if (!check.ok) {
      throw createError(ErrorCode.CC7004, {
        reason: `Checksum mismatch for project ${kind}: expected ${expectedSha256}, got ${check.actualSha256}`,
      });
    }
  }
  return {
    kind,
    path: binPath,
    version: options.probeVersion ? versionOf(binPath, kind) : "unprobed",
    provenance: "project-bin",
  };
}

function hasDeclaredDependency(projectRoot: string, pkgName: string): boolean {
  const pkgPath = join(projectRoot, "package.json");
  if (!existsSync(pkgPath)) return false;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as Record<string, Record<string, unknown> | undefined>;
    return Boolean(pkg.dependencies?.[pkgName] || pkg.devDependencies?.[pkgName] || pkg.optionalDependencies?.[pkgName]);
  } catch {
    return false;
  }
}

export function resolvePlatformPackage(
  kind: BinaryKind,
  projectRoot: string,
  unsafeAllowExternal: boolean,
  options: ResolveBinaryOptions,
): BinaryResolution | null {
  const key = `${process.platform}-${process.arch}`;
  const cinecodePkg = platformPackageName();
  const installerPkg = kind === "ffmpeg" ? `@ffmpeg-installer/${key}` : `@ffprobe-installer/${key}`;
  const candidates = [cinecodePkg, installerPkg].filter((name): name is string => Boolean(name));
  const projectPkgPath = join(projectRoot, "package.json");
  const defaultResolver = createRequire(existsSync(projectPkgPath) ? projectPkgPath : join(projectRoot, "__probe__.js")).resolve;
  const resolver = options.packageResolve ?? defaultResolver;
  const localNodeModules = resolve(projectRoot, "node_modules");
  const exeSuffix = process.platform === "win32" ? ".exe" : "";

  for (const pkgName of candidates) {
    let pkgJsonPath: string;
    try {
      pkgJsonPath = resolver(`${pkgName}/package.json`);
    } catch {
      continue;
    }

    if (!options.packageResolve && !unsafeAllowExternal) {
      const insideLocal = isPathInside(resolveRealPathOrAncestor(localNodeModules), resolveRealPathOrAncestor(pkgJsonPath));
      if (!insideLocal && !hasDeclaredDependency(projectRoot, pkgName)) continue;
    }

    const pkgDir = dirname(pkgJsonPath);
    const binPath = [resolve(pkgDir, "bin", `${kind}${exeSuffix}`), resolve(pkgDir, `${kind}${exeSuffix}`)].find((c) => existsSync(c));
    if (!binPath) continue;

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
  return null;
}

export interface PathScanOptions {
  readonly pathEnv?: string;
  readonly pathextEnv?: string;
  readonly platform?: NodeJS.Platform;
  readonly isExecutable?: (filePath: string) => boolean;
  readonly isFile?: (filePath: string) => boolean;
}

/** Pure-Node PATH/PATHEXT scan avoiding `where`/`which` process spawns. */
export function scanSystemPathForExecutable(
  kind: string,
  options: PathScanOptions = {},
): string | null {
  const platform = options.platform ?? process.platform;
  const pathValue = options.pathEnv ?? process.env.PATH ?? "";
  if (!pathValue) return null;

  const isWin = platform === "win32";
  const pathSep = isWin ? ";" : ":";
  const dirs = pathValue.split(pathSep.length === 1 ? pathSep : delimiter).map((d) => d.trim()).filter(Boolean);
  if (dirs.length === 0) return null;

  const hasExt = extname(kind) !== "";
  const pathextRaw = options.pathextEnv ?? process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM";
  const exts = isWin
    ? (hasExt
        ? [""]
        : Array.from(new Set(
            pathextRaw
              .split(";")
              .map((e) => e.trim())
              .filter(Boolean)
              .flatMap((e) => [e, e.toLowerCase(), e.toUpperCase()]),
          )))
    : [""];

  const checkFile = options.isFile ?? ((candidate: string) => statSync(candidate).isFile());
  const checkExec = options.isExecutable ?? (() => true);
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, `${kind}${ext}`);
      try {
        if (!checkFile(candidate)) continue;
        if (checkExec(candidate)) return candidate;
      } catch {
        // Note: continue scanning remaining PATH entries
      }
    }
  }
  return null;
}
