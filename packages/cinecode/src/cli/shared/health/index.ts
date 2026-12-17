import type { FfmpegBuildInfo } from "../../../binary/resolver.js";
import type { ProjectResolution } from "../../../project/resolver.js";
import {
  collectColorHealth,
  collectConfigHealth,
  collectFontsHealth,
  collectGitignoreHealth,
  collectManifestHealth,
  collectResourcesHealth,
  collectRootsHealth,
} from "./project.js";
import {
  collectBinariesHealth,
  collectEncodersHealth,
  collectHardwareHealth,
  collectPreviewHealth,
  collectRuntimeHealth,
} from "./sys.js";

export type HealthSectionStatus = "PASS" | "WARN" | "FAIL" | "INFO" | "SKIPPED";

export interface HealthSection<T = unknown> {
  readonly name: string;
  readonly status: HealthSectionStatus;
  readonly message: string;
  readonly details?: T;
  readonly fixHint?: string;
  readonly fixable?: boolean;
}

export interface FfmpegHealth {
  readonly version: string;
  readonly path: string;
  readonly provenance?: string;
  readonly licence?: string;
  readonly buildInfo?: FfmpegBuildInfo;
  readonly hardwareEncoders?: readonly string[];
  readonly svtAv1?: boolean;
  readonly h264: boolean;
  readonly hevc: boolean;
  readonly av1: boolean;
  readonly vp9: boolean;
}

export interface NodeHealth {
  readonly version: string;
  readonly compatible: boolean;
  readonly minimum: string;
  readonly loaderMode: string;
}

export interface WorkerHealth {
  readonly available: number;
  readonly recommended: number;
  readonly totalMemoryMb: number;
}

export interface DiskHealth {
  readonly cacheDir: string;
  readonly outputDir: string;
  readonly cacheFreeGb: number;
  readonly outputFreeGb: number;
  readonly ok: boolean;
}

export interface GpuHealth {
  readonly available: boolean;
  readonly acceleratedCanvas: boolean;
  readonly backend: string;
}

export interface SystemHealthReport {
  readonly ffmpeg: FfmpegHealth;
  readonly node: NodeHealth;
  readonly workers: WorkerHealth;
  readonly diskSpace: DiskHealth;
  readonly gpu: GpuHealth;
  readonly issues: readonly string[];
}

export interface IsolationHealthStatus {
  readonly isolated: boolean;
  readonly strictIsolation: boolean;
  readonly allowSystemBinaries: boolean;
  readonly unsafeAllowExternalPaths: boolean;
  readonly ffmpegProvenance: string;
  readonly ffprobeProvenance: string;
  readonly projectBinDir: string;
  readonly checksumsPresent: boolean;
  readonly warnings: readonly string[];
}

export interface HealthReport extends SystemHealthReport {
  readonly passed: boolean;
  readonly isProject: boolean;
  readonly isolationStatus?: IsolationHealthStatus;
  readonly sections: {
    readonly runtime: HealthSection;
    readonly binaries: HealthSection;
    readonly encoders: HealthSection;
    readonly hardwareAcceleration: HealthSection;
    readonly fonts: HealthSection;
    readonly roots: HealthSection;
    readonly config: HealthSection;
    readonly color: HealthSection;
    readonly manifest: HealthSection;
    readonly resources: HealthSection;
    readonly preview: HealthSection;
    readonly gitignore: HealthSection;
  };
  readonly checks: readonly HealthSection[];
  readonly notes: readonly string[];
  readonly system: {
    readonly runtime: unknown;
    readonly binaries: unknown;
    readonly hardwareAcceleration: unknown;
    readonly resources: unknown;
    readonly preview: unknown;
  };
}

export interface CollectHealthOptions {
  readonly cacheDir?: string;
  readonly requiredCodec?: string;
}

export async function collectHealthReport(
  resolution?: ProjectResolution | null,
  options: CollectHealthOptions = {},
): Promise<HealthReport> {
  const isProject = resolution !== null && resolution !== undefined;
  const config = resolution?.config;
  const projectRoot = resolution?.root ?? process.cwd();
  const notes: string[] = [];
  const issues: string[] = [];
  if (!isProject) notes.push("No project found in current directory; running global environment checks only.");

  const cacheDir = options.cacheDir ?? resolution?.context.roots.cache;
  const runtime = collectRuntimeHealth(issues);
  const binaries = collectBinariesHealth(config, projectRoot, issues, cacheDir);
  const encoders = collectEncodersHealth(binaries.ffmpeg, config, isProject, options.requiredCodec, issues);
  const hardware = collectHardwareHealth();
  const fonts = await collectFontsHealth(config, projectRoot, isProject, issues);
  const roots = await collectRootsHealth(resolution, options.cacheDir);
  const configSection = collectConfigHealth(resolution, issues);
  const color = collectColorHealth(config);
  const manifest = collectManifestHealth(resolution, issues);
  const resources = await collectResourcesHealth(resolution, projectRoot, options.cacheDir, issues);
  const preview = await collectPreviewHealth(issues);
  const gitignore = await collectGitignoreHealth(config, projectRoot, isProject);

  const checks = [runtime.section, binaries.section, encoders.section, hardware, fonts, roots, configSection, color, manifest, resources.section, preview.section, gitignore];

  return {
    passed: checks.every((c) => c.status !== "FAIL"),
    isProject,
    isolationStatus: binaries.isolationStatus,
    sections: { runtime: runtime.section, binaries: binaries.section, encoders: encoders.section, hardwareAcceleration: hardware, fonts, roots, config: configSection, color, manifest, resources: resources.section, preview: preview.section, gitignore },
    checks,
    issues,
    notes,
    system: {
      runtime: runtime.section.details,
      binaries: binaries.section.details,
      hardwareAcceleration: hardware.details,
      resources: resources.section.details,
      preview: preview.section.details,
    },
    ffmpeg: {
      version: binaries.ffmpeg?.version ?? "not found",
      path: binaries.ffmpeg?.path ?? "",
      provenance: binaries.ffmpeg?.provenance,
      licence: binaries.ffmpeg?.buildInfo?.license ?? (binaries.ffmpeg?.provenance === "package" ? "GPL-3.0-or-later (separate binary)" : "external"),
      ...(binaries.ffmpeg?.buildInfo ? { buildInfo: binaries.ffmpeg.buildInfo } : {}),
      hardwareEncoders: binaries.capabilities?.hardwareEncoders ?? [],
      svtAv1: binaries.capabilities?.keyEncoders.svtAv1 ?? false,
      h264: encoders.h264,
      hevc: encoders.hevc,
      av1: encoders.av1,
      vp9: encoders.vp9,
    },
    node: { version: runtime.version, compatible: runtime.compatible, minimum: runtime.minimum, loaderMode: runtime.loaderMode },
    workers: { available: resources.cpuCount, recommended: resources.recommendedWorkers, totalMemoryMb: resources.totalMemoryMb },
    diskSpace: { cacheDir: resources.cacheDir, outputDir: resources.outputDir, cacheFreeGb: resources.cacheFreeGb, outputFreeGb: resources.outputFreeGb, ok: resources.diskOk },
    gpu: { available: preview.canvasOk, acceleratedCanvas: false, backend: preview.backend },
  };
}
