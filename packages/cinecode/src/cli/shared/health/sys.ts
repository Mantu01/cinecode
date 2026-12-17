import { existsSync } from "node:fs";
import { arch, platform } from "node:os";
import { join } from "node:path";
import {
  hasCodecEncoder,
  probeAvailableEncoders,
  resetCapabilityCache,
} from "../../../binary/capabilities.js";
import {
  probeFfmpegCapabilities,
  resolveBinary,
  type BinaryResolution,
  type FfmpegCapabilities,
} from "../../../binary/resolver.js";
import { detectHw } from "../../../core/quality.js";
import type { CinecodeConfig } from "../../../core/types/index.js";
import { checkRuntime } from "../../../loader/index.js";
import type { HealthSection, IsolationHealthStatus } from "./index.js";

export { hasCodecEncoder, probeAvailableEncoders };

export function resetEncoderCache(): void {
  resetCapabilityCache();
}

export interface RuntimeHealth {
  readonly section: HealthSection;
  readonly version: string;
  readonly compatible: boolean;
  readonly minimum: string;
  readonly loaderMode: string;
}

export interface BinariesHealth {
  readonly section: HealthSection;
  readonly ffmpeg: BinaryResolution | null;
  readonly ffprobe: BinaryResolution | null;
  readonly capabilities: FfmpegCapabilities | null;
  readonly isolationStatus: IsolationHealthStatus;
}

export interface EncodersHealth {
  readonly section: HealthSection;
  readonly h264: boolean;
  readonly hevc: boolean;
  readonly av1: boolean;
  readonly vp9: boolean;
}

export interface PreviewHealth {
  readonly section: HealthSection;
  readonly canvasOk: boolean;
  readonly backend: string;
}

export function collectRuntimeHealth(issues: string[]): RuntimeHealth {
  try {
    const runtime = checkRuntime();
    const plat = platform();
    const architecture = arch();
    if (!runtime.supported) issues.push(`Node.js ${runtime.version} is below required ${runtime.minimum}`);
    return {
      version: runtime.version,
      compatible: runtime.supported,
      minimum: runtime.minimum,
      loaderMode: runtime.loaderMode,
      section: {
        name: "Runtime",
        status: runtime.supported ? "PASS" : "FAIL",
        message: `Node.js ${runtime.version} (${runtime.supported ? "supported" : "unsupported"}, ${runtime.loaderMode}, ${plat} ${architecture})`,
        details: {
          nodeVersion: runtime.version,
          compatible: runtime.supported,
          minimum: runtime.minimum,
          loaderMode: runtime.loaderMode,
          authoringContract: runtime.authoringContract,
          platform: plat,
          arch: architecture,
        },
        fixHint: runtime.supported ? undefined : `Upgrade Node.js to >= ${runtime.minimum}`,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    issues.push(`Runtime check error: ${msg}`);
    return {
      version: process.version,
      compatible: true,
      minimum: "22.18.0",
      loaderMode: "esm",
      section: { name: "Runtime", status: "FAIL", message: `Runtime check failed: ${msg}`, fixHint: "Ensure Node.js environment is valid" },
    };
  }
}

function buildIsolationStatus(
  config: CinecodeConfig | undefined,
  projectRoot: string,
  ffmpeg: BinaryResolution | null,
  ffprobe: BinaryResolution | null,
): IsolationHealthStatus {
  const binariesCfg = config?.binaries as { allowSystemBinaries?: boolean; strictIsolation?: boolean } | undefined;
  const projectCfg = (config as { project?: { unsafeAllowExternalPaths?: boolean } } | undefined)?.project;
  const unsafeAllowExternalPaths = projectCfg?.unsafeAllowExternalPaths === true;
  const projectBinDir = join(projectRoot, ".cinecode", "bin");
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
    strictIsolation: binariesCfg?.strictIsolation === true,
    allowSystemBinaries: binariesCfg?.allowSystemBinaries !== false,
    unsafeAllowExternalPaths,
    ffmpegProvenance: ffmpeg?.provenance ?? "missing",
    ffprobeProvenance: ffprobe?.provenance ?? "missing",
    projectBinDir,
    checksumsPresent: existsSync(join(projectBinDir, "checksums.json")),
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
    const capabilities = ffmpegOk ? probeFfmpegCapabilities(ffmpeg.path, { cacheDir, buildInfo: ffmpeg.buildInfo }) : null;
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

export function collectEncodersHealth(
  ffmpeg: BinaryResolution | null,
  config: CinecodeConfig | undefined,
  isProject: boolean,
  requiredCodec: string | undefined,
  issues: string[],
): EncodersHealth {
  const availableEncoders = ffmpeg ? probeAvailableEncoders(ffmpeg.path) : new Set<string>();
  const flags = {
    h264: hasCodecEncoder("h264", availableEncoders),
    hevc: hasCodecEncoder("hevc", availableEncoders),
    av1: hasCodecEncoder("av1", availableEncoders),
    vp9: hasCodecEncoder("vp9", availableEncoders),
  };
  try {
    const requiredCodecs: string[] = [];
    if (requiredCodec) requiredCodecs.push(requiredCodec);
    else if (config?.render?.codec) requiredCodecs.push(config.render.codec);
    else if (isProject) requiredCodecs.push("h264");

    const missingRequired = requiredCodecs.filter((codec) => !hasCodecEncoder(codec, availableEncoders));
    if (missingRequired.length > 0) {
      for (const m of missingRequired) issues.push(`Required video encoder for "${m}" is not available in ffmpeg build`);
      return {
        ...flags,
        section: {
          name: "Encoders",
          status: "FAIL",
          message: `Missing required encoder(s): ${missingRequired.join(", ")}`,
          details: { available: Array.from(availableEncoders), requiredByProject: requiredCodecs, missingRequired },
          fixHint: `Install an ffmpeg build that includes support for ${missingRequired.join(", ")}`,
        },
      };
    }
    const summaryList = ["libx264", "libx265", "libsvtav1", "libvpx-vp9", "prores_ks", "ffv1"].filter((e) => availableEncoders.has(e));
    return {
      ...flags,
      section: {
        name: "Encoders",
        status: "PASS",
        message: requiredCodecs.length > 0
          ? `Required encoder for ${requiredCodecs.join(", ")} available (found ${summaryList.join(", ") || "compatible encoder"})`
          : `Available encoders: ${summaryList.join(", ") || "probed"}`,
        details: { available: Array.from(availableEncoders), requiredByProject: requiredCodecs, missingRequired: [] },
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ...flags, section: { name: "Encoders", status: "FAIL", message: `Encoder probe failed: ${msg}`, fixHint: "Check ffmpeg installation" } };
  }
}

export function collectHardwareHealth(): HealthSection {
  try {
    const backend = detectHw();
    return {
      name: "Hardware Acceleration",
      status: "PASS",
      message: backend !== "software" ? `Detected hardware encoder: ${backend}` : "Using software encoder (no hardware acceleration detected)",
      details: { detected: backend !== "software", backend },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { name: "Hardware Acceleration", status: "WARN", message: `Hardware acceleration probe error: ${msg}` };
  }
}

export async function collectPreviewHealth(issues: string[]): Promise<PreviewHealth> {
  const backend = "software";
  try {
    const canvasModule = await import("@napi-rs/canvas");
    const canvas = new canvasModule.Canvas(8, 8);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, 8, 8);
    return {
      canvasOk: true,
      backend,
      section: {
        name: "Preview",
        status: "PASS",
        message: "Canvas renderer available (skia, software)",
        details: { canvasAvailable: true, backend, accelerated: false },
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    issues.push(`Canvas initialization failed: ${msg}`);
    return {
      canvasOk: false,
      backend: "none",
      section: {
        name: "Preview",
        status: "FAIL",
        message: `Canvas initialization failed: ${msg}`,
        details: { canvasAvailable: false, backend: "none" },
        fixHint: "Install or rebuild @napi-rs/canvas for your platform",
      },
    };
  }
}
