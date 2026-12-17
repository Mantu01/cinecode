import { access, constants, statfs } from "node:fs/promises";
import { cpus, freemem, totalmem } from "node:os";
import { checkGitignoreEntries } from "../../../config/gitignore.js";
import { authoredRoots } from "../../../config/roots.js";
import { validateConfig } from "../../../config/validator.js";
import type { CinecodeConfig } from "../../../core/types/index.js";
import { getGlobalCacheService } from "../../../pipeline/global-cache.js";
import type { ProjectResolution } from "../../../project/resolver.js";
import type { HealthSection } from "./index.js";

export interface ResourcesHealth {
  readonly section: HealthSection;
  readonly cpuCount: number;
  readonly recommendedWorkers: number;
  readonly totalMemoryMb: number;
  readonly cacheDir: string;
  readonly outputDir: string;
  readonly cacheFreeGb: number;
  readonly outputFreeGb: number;
  readonly diskOk: boolean;
}

export function collectConfigHealth(resolution: ProjectResolution | null | undefined, issues: string[]): HealthSection {
  if (!resolution) return { name: "Config", status: "SKIPPED", message: "No configuration file (project-free mode)" };
  try {
    const validation = validateConfig(resolution.config, resolution.configPath, resolution.root);
    if (validation.errors.length === 0) {
      return {
        name: "Config",
        status: "PASS",
        message: `Configuration valid (${resolution.configPath})`,
        details: { valid: true, path: resolution.configPath, errors: [] },
      };
    }
    const errorMsgs = validation.errors.map((e) => e.message);
    issues.push(...errorMsgs);
    return {
      name: "Config",
      status: "FAIL",
      message: errorMsgs.join(" | "),
      details: { valid: false, path: resolution.configPath, errors: errorMsgs },
      fixHint: "Correct invalid configuration properties in cinecode.config.ts",
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    issues.push(`Config check error: ${msg}`);
    return { name: "Config", status: "FAIL", message: `Config check failed: ${msg}`, fixHint: "Fix syntax or type errors in configuration file" };
  }
}

export function collectManifestHealth(resolution: ProjectResolution | null | undefined, issues: string[]): HealthSection {
  if (!resolution) return { name: "Manifest", status: "SKIPPED", message: "No manifest (project-free mode)" };
  if (!resolution.manifest) {
    return { name: "Manifest", status: "INFO", message: `Standalone file entry: ${resolution.manifestPath}`, details: { valid: true, standalone: true } };
  }
  const valid = resolution.manifest.validation?.valid ?? true;
  const errors = resolution.manifest.validation?.errors ?? [];
  if (valid) {
    return {
      name: "Manifest",
      status: "PASS",
      message: `Manifest valid (${resolution.manifest.entryPath})`,
      details: {
        valid: true,
        entryPath: resolution.manifest.entryPath,
        scenes: resolution.manifest.manifest.scenes?.length ?? 0,
        timelines: resolution.manifest.manifest.timelines?.length ?? 0,
      },
    };
  }
  const msgs = errors.map((e) => e.message);
  issues.push(...msgs);
  return { name: "Manifest", status: "FAIL", message: msgs.join(" | "), details: { valid: false, errors: msgs }, fixHint: "Correct manifest definitions in entry file" };
}

export async function collectRootsHealth(resolution: ProjectResolution | null | undefined, cacheDirOverride?: string): Promise<HealthSection> {
  if (!resolution) return { name: "Roots", status: "SKIPPED", message: "No project roots (project-free mode)" };
  const roots = { ...resolution.context.roots, ...(cacheDirOverride ? { cache: cacheDirOverride } : {}) };
  const unwritable: string[] = [];
  for (const dir of [roots.source, roots.media, roots.output, roots.cache]) {
    try {
      await access(dir, constants.W_OK);
    } catch {
      unwritable.push(dir);
    }
  }
  if (unwritable.length === 0) {
    return { name: "Roots", status: "PASS", message: "sourceDir, mediaDir, outputDir, cacheDir exist and writable", details: { ...roots, writable: true } };
  }
  return {
    name: "Roots",
    status: "FAIL",
    message: `Folders not existing or not writable: ${unwritable.join(", ")}`,
    details: { ...roots, writable: false, unwritable },
    fixHint: "Ensure project directories exist and have write permissions",
  };
}

export async function collectGitignoreHealth(config: CinecodeConfig | undefined, projectRoot: string, isProject: boolean): Promise<HealthSection> {
  if (!isProject || !config) return { name: ".gitignore", status: "SKIPPED", message: "No project .gitignore check (project-free mode)" };
  try {
    const authored = authoredRoots(config);
    const res = await checkGitignoreEntries({
      sourceDir: authored.source,
      mediaDir: authored.media,
      outputDir: authored.output,
      cacheDir: authored.cache,
      projectRoot,
      enabled: config.gitignore ?? true,
    });
    if (res.missing.length === 0) {
      return { name: ".gitignore", status: "PASS", message: "All required managed entries present", details: { missing: [], present: res.present }, fixable: false };
    }
    return {
      name: ".gitignore",
      status: "WARN",
      message: `Missing entries: ${res.missing.join(", ")}`,
      details: { missing: res.missing, present: res.present },
      fixHint: "Run `cinecode doctor --fix` to add missing entries to .gitignore",
      fixable: true,
    };
  } catch {
    return { name: ".gitignore", status: "WARN", message: "Could not read .gitignore", fixable: true };
  }
}

export async function collectFontsHealth(
  config: CinecodeConfig | undefined,
  projectRoot: string,
  isProject: boolean,
  issues: string[],
): Promise<HealthSection> {
  if (!isProject || !config) return { name: "Fonts", status: "SKIPPED", message: "No project configured (project-free mode)" };
  if (!config.fonts || config.fonts.length === 0) {
    return { name: "Fonts", status: "PASS", message: "No custom fonts configured", details: { count: 0, families: [], errors: [], warnings: [] } };
  }
  try {
    const { registerProjectFonts, describeRegisteredFonts } = await import("../../../renderer/text/fonts.js");
    const result = registerProjectFonts(config.fonts, { projectRoot, mediaDir: config.mediaDir ?? "media" });
    if (result.errors.length > 0) {
      const first = result.errors[0]!;
      issues.push(`Font registration failed for "${first.family}": ${first.message}`);
      return {
        name: "Fonts",
        status: "FAIL",
        message: `Font registration failed for "${first.family}": ${first.message}`,
        details: { count: 0, families: [], errors: result.errors.map((e) => e.message), warnings: result.warnings },
        fixHint: "Ensure custom font files exist at the configured paths",
      };
    }
    const desc = describeRegisteredFonts();
    return {
      name: "Fonts",
      status: result.warnings.length > 0 ? "WARN" : "PASS",
      message: `${desc.count} font(s) registered: ${desc.families.join(", ")}${result.warnings.length > 0 ? ` (${result.warnings.length} duplicate family entry ignored)` : ""}`,
      details: { count: desc.count, families: desc.families, errors: [], warnings: result.warnings },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    issues.push(`Font loading error: ${msg}`);
    return { name: "Fonts", status: "FAIL", message: `Font check failed: ${msg}`, fixHint: "Verify font files and configuration" };
  }
}

async function freeGigabytes(target: string): Promise<number> {
  try {
    const stats = await statfs(target);
    return (stats.bavail * stats.bsize) / (1024 ** 3);
  } catch {
    return 0;
  }
}

export async function collectResourcesHealth(
  resolution: ProjectResolution | null | undefined,
  projectRoot: string,
  optionsCacheDir: string | undefined,
  issues: string[],
): Promise<ResourcesHealth> {
  const cpuCount = cpus().length;
  const recommendedWorkers = Math.max(1, Math.min(cpuCount, 4));
  const totalMem = Math.round(totalmem() / (1024 * 1024));
  const freeMem = Math.round(freemem() / (1024 * 1024));
  const cacheDir = resolution?.context.roots.cache ?? optionsCacheDir ?? ".cinecode/cache";
  const outputDir = resolution?.context.roots.output ?? "output";
  const [cacheFreeGb, outputFreeGb, projectFreeGb, cacheDiskStats] = await Promise.all([
    freeGigabytes(cacheDir),
    freeGigabytes(outputDir),
    freeGigabytes(projectRoot),
    getGlobalCacheService().diskStats(),
  ]);
  const cacheMemoryStats = getGlobalCacheService().stats();
  const diskFreeGb = Math.max(cacheFreeGb, outputFreeGb, projectFreeGb);
  const diskOk = diskFreeGb >= 1;
  if (!diskOk) issues.push("Less than 1 GB free disk space available");
  return {
    cpuCount,
    recommendedWorkers,
    totalMemoryMb: totalMem,
    cacheDir,
    outputDir,
    cacheFreeGb,
    outputFreeGb,
    diskOk,
    section: {
      name: "Resources",
      status: diskOk ? "PASS" : "WARN",
      message: `${cpuCount} CPUs available (${recommendedWorkers} recommended), ${freeMem} MB system free RAM of ${totalMem} MB total, ${diskFreeGb.toFixed(1)} GB free at ${cacheDir} (cache: ${cacheDiskStats.totalDiskBytes} B disk / ${cacheMemoryStats.totalBytes} B RAM)`,
      details: {
        concurrency: recommendedWorkers,
        cpuCount,
        systemTotalMemoryMb: totalMem,
        systemFreeMemoryMb: freeMem,
        diskFreeGb,
        diskOk,
        cacheDiskBytes: cacheDiskStats.totalDiskBytes,
        cacheMaxDiskBytes: cacheDiskStats.maxDiskBytes,
        cacheMemoryBytes: cacheMemoryStats.totalBytes,
        cacheMaxMemoryBytes: cacheMemoryStats.maxBytes,
        cachePartitions: cacheMemoryStats.partitions,
      },
      fixHint: diskOk ? undefined : "Free up disk space on the target volume",
    },
  };
}

export function collectColorHealth(config: CinecodeConfig | undefined): HealthSection {
  const colorManagement = config?.render?.colorManagement;
  const enabled = colorManagement?.enabled === true;
  const output = colorManagement?.outputColorSpace ?? "srgb";
  const transfer = enabled && output === "srgb" ? "iec61966-2-1" : "bt709";
  return {
    name: "Colour",
    status: "INFO",
    message: `SDR video: Rec.709 primaries and matrix, limited range, transfer ${transfer}${enabled ? ` (colour management output ${output})` : " (default)"}`,
    details: {
      enabled,
      workingColorSpace: colorManagement?.workingColorSpace ?? "srgb",
      outputColorSpace: output,
      matrix: "bt709",
      primaries: "bt709",
      transfer,
      range: "tv",
      jpeg: "sRGB transfer, full-range YUV",
    },
  };
}
