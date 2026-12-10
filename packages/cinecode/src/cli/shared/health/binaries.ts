import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  probeFfmpegCapabilities,
  resolveBinary,
  type BinaryResolution,
  type FfmpegCapabilities,
} from "../../../binary/resolver.js";
import type { CinecodeConfig } from "../../../core/types/index.js";
import type { HealthSection, IsolationHealthStatus } from "./types.js";

export interface BinariesHealth {
  readonly section: HealthSection;
  readonly ffmpeg: BinaryResolution | null;
  readonly ffprobe: BinaryResolution | null;
  readonly capabilities: FfmpegCapabilities | null;
  readonly isolationStatus: IsolationHealthStatus;
}

function buildIsolationStatus(
  config: CinecodeConfig | undefined,
  projectRoot: string,
  ffmpeg: BinaryResolution | null,
  ffprobe: BinaryResolution | null,
): IsolationHealthStatus {
  const binariesCfg = config?.binaries as { allowSystemBinaries?: boolean; strictIsolation?: boolean } | undefined;
  const projectCfg = (config as { project?: { unsafeAllowExternalPaths?: boolean } } | undefined)?.project;
  const strictIsolation = binariesCfg?.strictIsolation === true;
  const allowSystemBinaries = binariesCfg?.allowSystemBinaries !== false;
  const unsafeAllowExternalPaths = projectCfg?.unsafeAllowExternalPaths === true;
  const projectBinDir = join(projectRoot, ".cinecode", "bin");
  const checksumsPresent = existsSync(join(projectBinDir, "checksums.json"));
  const warnings: string[] = [];

  if (unsafeAllowExternalPaths) warnings.push("project.unsafeAllowExternalPaths is enabled");
  if (ffmpeg?.provenance === "system") warnings.push(`ffmpeg uses system PATH (${ffmpeg.path})`);
  if (ffprobe?.provenance === "system") warnings.push(`ffprobe uses system PATH (${ffprobe.path})`);
  if (ffmpeg?.provenance === "environment" || ffprobe?.provenance === "environment") {
    warnings.push("binary resolved from process environment variable");
  }

  const isolated =
    !unsafeAllowExternalPaths &&
    ffmpeg !== null &&
    ffprobe !== null &&
    ffmpeg.provenance !== "system" &&
    ffprobe.provenance !== "system" &&
    ffmpeg.provenance !== "environment" &&
    ffprobe.provenance !== "environment";

  return {
    isolated,
    strictIsolation,
    allowSystemBinaries,
    unsafeAllowExternalPaths,
    ffmpegProvenance: ffmpeg?.provenance ?? "missing",
    ffprobeProvenance: ffprobe?.provenance ?? "missing",
    projectBinDir,
    checksumsPresent,
    warnings,
  };
}

export function collectBinariesHealth(
  config: CinecodeConfig | undefined,
  projectRoot: string,
  issues: string[],
  cacheDir?: string,
): BinariesHealth {
  try {
    const binariesConfig = {
      ...config?.binaries,
      project: (config as { project?: { unsafeAllowExternalPaths?: boolean } } | undefined)?.project,
      root: projectRoot,
    };
    const ffmpeg = resolveBinary("ffmpeg", binariesConfig, { probeVersion: true, cacheDir });
    const ffprobe = resolveBinary("ffprobe", binariesConfig, { probeVersion: true, cacheDir });
    const ffmpegOk = ffmpeg.version !== "unknown" && ffmpeg.version !== "not found";
    const ffprobeOk = ffprobe.version !== "unknown" && ffprobe.version !== "not found";

    if (!ffmpegOk) issues.push(`FFmpeg binary not available at ${ffmpeg.path}`);
    if (!ffprobeOk) issues.push(`FFprobe binary not available at ${ffprobe.path}`);

    const capabilities = ffmpegOk
      ? probeFfmpegCapabilities(ffmpeg.path, { cacheDir, buildInfo: ffmpeg.buildInfo })
      : null;
    const isolationStatus = buildIsolationStatus(config, projectRoot, ffmpeg, ffprobe);

    const ok = ffmpegOk && ffprobeOk;
    return {
      ffmpeg,
      ffprobe,
      capabilities,
      isolationStatus,
      section: {
        name: "Binaries",
        status: ok ? "PASS" : "FAIL",
        message: `ffmpeg ${ffmpeg.version} (${ffmpeg.provenance}) at ${ffmpeg.path}, ffprobe ${ffprobe.version} (${ffprobe.provenance}) at ${ffprobe.path}`,
        details: { ffmpeg, ffprobe, capabilities, isolationStatus },
        fixHint: ok ? undefined : "Run `cinecode doctor --install-binaries`, install ffmpeg and ffprobe, or configure binaries in cinecode.config.ts",
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    issues.push(`Binary resolution failed: ${msg}`);
    return {
      ffmpeg: null,
      ffprobe: null,
      capabilities: null,
      isolationStatus: buildIsolationStatus(config, projectRoot, null, null),
      section: {
        name: "Binaries",
        status: "FAIL",
        message: `Binary check failed: ${msg}`,
        fixHint: "Run `cinecode doctor --install-binaries`, install ffmpeg on PATH, or configure binaries in cinecode.config.ts",
      },
    };
  }
}
