import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { writeFileAtomicSync } from "../shared/atomic-fs.js";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import {
  computeFileSha256,
  verifyBinaryIntegrity,
  type FfmpegBuildInfo,
} from "./capabilities.js";
import {
  platformPackageName,
  repairExecutable,
  resetBinaryCache,
  versionOf,
  type BinaryKind,
} from "./resolver.js";
import { createError, ErrorCode } from "../errors/index.js";

export interface BinaryChecksumsManifest {
  readonly version: 1;
  readonly updatedAt: string;
  readonly platform: string;
  readonly checksums: {
    readonly ffmpeg?: string;
    readonly ffprobe?: string;
  };
}

export interface InstallProjectBinariesOptions {
  readonly projectRoot: string;
  readonly cacheDir?: string;
  readonly allowDownload?: boolean;
  readonly verifyOnly?: boolean;
  readonly sources?: {
    readonly ffmpeg?: string;
    readonly ffprobe?: string;
  };
  readonly expectedSha256?: {
    readonly ffmpeg?: string;
    readonly ffprobe?: string;
  };
}

export interface InstalledBinaryRecord {
  readonly kind: BinaryKind;
  readonly path: string;
  readonly sha256: string;
  readonly version: string;
  readonly verified: boolean;
}

export interface InstallProjectBinariesResult {
  readonly ok: boolean;
  readonly projectRoot: string;
  readonly binDir: string;
  readonly checksumsPath: string;
  readonly binaries: Partial<Record<BinaryKind, InstalledBinaryRecord>>;
  readonly issues: readonly string[];
}

function exeName(kind: BinaryKind): string {
  return process.platform === "win32" ? `${kind}.exe` : kind;
}

export function readBinChecksumsManifest(checksumsPath: string): Partial<Record<BinaryKind, string>> {
  if (!existsSync(checksumsPath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(checksumsPath, "utf8")) as {
      checksums?: Partial<Record<BinaryKind, string>>;
      ffmpeg?: string;
      ffprobe?: string;
    };
    return {
      ffmpeg: parsed.checksums?.ffmpeg ?? parsed.ffmpeg,
      ffprobe: parsed.checksums?.ffprobe ?? parsed.ffprobe,
    };
  } catch {
    return {};
  }
}

function findPackageBinarySource(
  kind: BinaryKind,
  projectRoot: string,
): { readonly path: string; readonly expectedSha256?: string } | null {
  const pkgJsonPath = join(projectRoot, "package.json");
  const req = createRequire(existsSync(pkgJsonPath) ? pkgJsonPath : join(projectRoot, "__cinecode_probe__.js"));
  const suffix = process.platform === "win32" ? ".exe" : "";
  const key = `${process.platform}-${process.arch}`;
  const candidates = [
    platformPackageName(),
    kind === "ffmpeg" ? `@ffmpeg-installer/${key}` : `@ffprobe-installer/${key}`,
  ].filter((name): name is string => Boolean(name));

  for (const pkgName of candidates) {
    try {
      const resolvedPkg = req.resolve(`${pkgName}/package.json`);
      const pkgDir = dirname(resolvedPkg);
      for (const rel of [join("bin", `${kind}${suffix}`), `${kind}${suffix}`]) {
        const candidate = resolve(pkgDir, rel);
        if (!existsSync(candidate)) continue;
        let expectedSha256: string | undefined;
        const infoPath = join(pkgDir, "BUILD_INFO.json");
        if (existsSync(infoPath)) {
          try {
            const info = JSON.parse(readFileSync(infoPath, "utf8")) as FfmpegBuildInfo;
            expectedSha256 = kind === "ffmpeg" ? info.sha256?.ffmpeg : info.sha256?.ffprobe;
          } catch {
            // Note: ignore malformed optional BUILD_INFO.json
          }
        }
        return { path: candidate, expectedSha256 };
      }
    } catch {
      continue;
    }
  }
  return null;
}

async function resolveInstallSource(
  kind: BinaryKind,
  options: InstallProjectBinariesOptions,
  destPath: string,
): Promise<{ readonly tempOrLocalPath: string; readonly expectedSha256?: string; readonly cleanupTemp?: boolean }> {
  const explicit = options.sources?.[kind];
  const expectedSha256 = options.expectedSha256?.[kind];
  if (explicit) {
    if (/^https?:\/\//i.test(explicit)) {
      if (options.allowDownload !== true) {
        throw createError(ErrorCode.CC7004, {
          reason: `Remote binary download for ${kind} blocked unless allowDownload is enabled: ${explicit}`,
        });
      }
      if (!expectedSha256 || !/^[a-f0-9]{64}$/i.test(expectedSha256)) {
        throw createError(ErrorCode.CC7004, {
          reason: `Remote binary download for ${kind} requires a 64-char hex expectedSha256 checksum`,
        });
      }
      const response = await fetch(explicit, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) {
        throw createError(ErrorCode.CC6002, { url: explicit, reason: `HTTP ${response.status}` });
      }
      const buf = Buffer.from(await response.arrayBuffer());
      const downloadTemp = `${destPath}.${process.pid}.download.tmp`;
      mkdirSync(dirname(destPath), { recursive: true });
      writeFileAtomicSync(downloadTemp, buf);
      return { tempOrLocalPath: downloadTemp, expectedSha256, cleanupTemp: true };
    }
    const localSrc = resolve(options.projectRoot, explicit);
    if (!existsSync(localSrc)) {
      throw createError(ErrorCode.CC7004, { reason: `Binary source for ${kind} not found: ${localSrc}` });
    }
    return { tempOrLocalPath: localSrc, expectedSha256 };
  }

  const fromPkg = findPackageBinarySource(kind, resolve(options.projectRoot));
  if (fromPkg) {
    return {
      tempOrLocalPath: fromPkg.path,
      expectedSha256: expectedSha256 ?? fromPkg.expectedSha256,
    };
  }

  throw createError(ErrorCode.CC7004, {
    reason: `No installable ${kind} binary found in project dependencies or explicit sources`,
  });
}

/** Installs or verifies project-local `.cinecode/bin/{ffmpeg,ffprobe}` binaries with SHA-256 tracking. */
export async function installProjectBinaries(
  options: InstallProjectBinariesOptions,
): Promise<InstallProjectBinariesResult> {
  const projectRoot = resolve(options.projectRoot);
  const binDir = join(projectRoot, ".cinecode", "bin");
  const checksumsPath = join(binDir, "checksums.json");
  const issues: string[] = [];
  const binaries: Partial<Record<BinaryKind, InstalledBinaryRecord>> = {};
  const existingChecksums = readBinChecksumsManifest(checksumsPath);

  if (options.verifyOnly) {
    for (const kind of ["ffmpeg", "ffprobe"] as const) {
      const target = join(binDir, exeName(kind));
      if (!existsSync(target)) {
        issues.push(`Missing project binary: ${target}`);
        continue;
      }
      if (!repairExecutable(target)) {
        issues.push(`Project binary is not executable: ${target}`);
        continue;
      }
      const expected = options.expectedSha256?.[kind] ?? existingChecksums[kind];
      const integrity = verifyBinaryIntegrity(target, expected, options.cacheDir);
      if (!integrity.ok) {
        issues.push(`Checksum mismatch for ${target} (expected ${expected}, got ${integrity.actualSha256})`);
        continue;
      }
      binaries[kind] = {
        kind,
        path: target,
        sha256: integrity.actualSha256,
        version: versionOf(target, kind),
        verified: Boolean(expected),
      };
    }
    return { ok: issues.length === 0, projectRoot, binDir, checksumsPath, binaries, issues };
  }

  mkdirSync(binDir, { recursive: true });
  const nextChecksums: { ffmpeg?: string; ffprobe?: string } = { ...existingChecksums };

  for (const kind of ["ffmpeg", "ffprobe"] as const) {
    const destPath = join(binDir, exeName(kind));
    const { tempOrLocalPath, expectedSha256, cleanupTemp } = await resolveInstallSource(kind, options, destPath);
    const stagedPath = cleanupTemp ? tempOrLocalPath : `${destPath}.${process.pid}.staged.tmp`;
    try {
      if (!cleanupTemp) {
        if (resolve(tempOrLocalPath) === resolve(destPath)) {
          copyFileSync(destPath, stagedPath);
        } else {
          copyFileSync(tempOrLocalPath, stagedPath);
        }
      }
      if (!repairExecutable(stagedPath)) {
        throw createError(ErrorCode.CC7004, { reason: `Installed ${kind} binary is not executable: ${destPath}` });
      }
      const check = verifyBinaryIntegrity(stagedPath, expectedSha256, options.cacheDir);
      if (!check.ok) {
        throw createError(ErrorCode.CC7004, {
          reason: `Checksum mismatch for installed ${kind}: expected ${expectedSha256}, got ${check.actualSha256}`,
        });
      }
      const sha256 = check.actualSha256 || computeFileSha256(stagedPath);
      renameSync(stagedPath, destPath);
      const version = versionOf(destPath, kind);
      nextChecksums[kind] = sha256;
      binaries[kind] = { kind, path: destPath, sha256, version, verified: true };
    } finally {
      if (existsSync(stagedPath) && resolve(stagedPath) !== resolve(destPath)) {
        rmSync(stagedPath, { force: true });
      }
    }
  }

  const manifest: BinaryChecksumsManifest = {
    version: 1,
    updatedAt: new Date().toISOString(),
    platform: `${process.platform}-${process.arch}`,
    checksums: nextChecksums,
  };
  writeFileAtomicSync(checksumsPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  resetBinaryCache();

  return { ok: true, projectRoot, binDir, checksumsPath, binaries, issues };
}
