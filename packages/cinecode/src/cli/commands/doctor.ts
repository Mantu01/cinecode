import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { isAbsolute, relative } from "node:path";
import { pc } from "../output/palette.js";
import { isCinecodeError } from "../../errors/codes.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { runReport } from "../output/run-report.js";
import { createProjectResolver, type ProjectResolution } from "../resolve/project-resolver.js";
import { ensureGitignoreEntries } from "../../config/gitignore.js";
import { authoredRoots } from "../../config/roots.js";
import { collectHealthReport } from "../shared/health/collect.js";
import type { HealthSectionStatus } from "../shared/health/types.js";
import { colorEnabled } from "../../observability/invocation-context.js";
import { probeHardwareEncoders, VENDOR_VALIDATION_STATUS, type HwProfile } from "../../encoder/hw-probe.js";
import { probeGpuAdapters, type GpuProbeReport } from "../../renderer/gpu-probe.js";
import { installProjectBinaries, type InstallProjectBinariesResult } from "../../binary/installer.js";


export interface DoctorFixOutcome {
  readonly created: readonly string[];
  readonly gitignoreAdded: readonly string[];
  readonly changed: readonly { readonly name: string; readonly from: HealthSectionStatus; readonly to: HealthSectionStatus }[];
}

export interface DoctorCommandOptions {
  readonly config?: string;
  readonly root?: string;
  readonly fix?: boolean;
  readonly installBinaries?: boolean;
  readonly verifyIsolation?: boolean;
  readonly json?: boolean;
  readonly strict?: boolean;
  readonly verbose?: boolean;
  readonly cache?: string;
  readonly hardware?: boolean;
  readonly gpu?: boolean;
  readonly noColor?: boolean;
}

function isColorEnabled(noColorOption?: boolean): boolean {
  if (noColorOption) return false;
  if (!colorEnabled()) return false;
  if (process.argv.includes("--no-color")) return false;
  return Boolean(process.stderr?.isTTY) && pc.isColorSupported;
}

function formatStatus(status: HealthSectionStatus, useColor: boolean): string {
  if (!useColor) return `[${status}]`;
  switch (status) {
    case "PASS":
      return pc.green("[PASS]");
    case "WARN":
      return pc.yellow("[WARN]");
    case "FAIL":
      return pc.red("[FAIL]");
    case "INFO":
      return pc.cyan("[INFO]");
    case "SKIPPED":
      return pc.dim("[SKIP]");
  }
}

export async function doctorCommand(
  options: DoctorCommandOptions = {},
  preflightContext?: import("../gate/preflight.js").PreflightContext,
): Promise<void> {
  let activeProject: ProjectResolution | null = preflightContext?.resolution ?? null;
  let projectError: unknown;

  if (!activeProject) {
    try {
      const resolver = createProjectResolver({ root: options.root, config: options.config });
      activeProject = await resolver.resolve();
    } catch (err) {
      activeProject = null;
      const isNoProject =
        !options.config &&
        !options.root &&
        isCinecodeError(err) &&
        (err.code === ErrorCode.CC1001 ||
          (err.code === ErrorCode.CC1005 && /No cinecode (config|configuration) found/.test(err.message)));
      if (!isNoProject) {
        projectError = err;
      }
    }
  }

  let installedBinaries: InstallProjectBinariesResult | undefined;
  if (options.installBinaries) {
    const targetRoot = activeProject?.root ?? (options.root ? options.root : process.cwd());
    const targetCache = options.cache ?? activeProject?.context.roots.cache;
    installedBinaries = await installProjectBinaries({ projectRoot: targetRoot, cacheDir: targetCache });
  }

  const before = await collectHealthReport(activeProject, { cacheDir: options.cache });
  let fix: DoctorFixOutcome | undefined;

  if (options.fix && activeProject) {
    const created: string[] = [];
    const r = activeProject.context.roots;
    for (const dir of [r.source, r.media, r.output, r.cache]) {
      const rel = relative(activeProject.root, dir);
      if (rel.length === 0 || rel.startsWith("..") || isAbsolute(rel)) continue;
      if (!existsSync(dir)) {
        await mkdir(dir, { recursive: true });
        created.push(dir);
      }
    }
    const authored = authoredRoots(activeProject.config);
    const gitignoreAdded = await ensureGitignoreEntries({
      sourceDir: authored.source,
      mediaDir: authored.media,
      outputDir: authored.output,
      cacheDir: authored.cache,
      projectRoot: activeProject.root,
      enabled: activeProject.config.gitignore ?? true,
    });
    if (!runReport.isMachine()) {
      if (created.length > 0) runReport.diagnostic(`Fixed: created ${created.join(", ")}`);
      if (gitignoreAdded.length > 0) runReport.diagnostic(`Fixed: added managed .gitignore entries: ${gitignoreAdded.join(", ")}`);
    }
    fix = { created, gitignoreAdded, changed: [] };
  }

  const collected = fix ? await collectHealthReport(activeProject, { cacheDir: options.cache }) : before;
  const report = projectError
    ? (() => {
        const msg = projectError instanceof Error ? projectError.message : String(projectError);
        const fixHint = isCinecodeError(projectError)
          ? projectError.fixHint
          : "Fix syntax or configuration errors in cinecode.config.ts / main.ts";
        return {
          ...collected,
          passed: false,
          issues: [msg, ...collected.issues],
          checks: [
            { name: "Project", status: "FAIL" as const, message: msg, fixHint },
            ...collected.checks,
          ],
        };
      })()
    : collected;
  if (fix) {
    fix = {
      ...fix,
      changed: report.checks.flatMap((check, index) => {
        const previous = before.checks[index];
        return previous && previous.status !== check.status
          ? [{ name: check.name, from: previous.status, to: check.status }]
          : [];
      }),
    };
    if (!runReport.isMachine()) {
      for (const change of fix.changed) runReport.diagnostic(`Fixed: ${change.name} ${change.from} -> ${change.to}`);
    }
  }

  let hardwareProbe: HwProfile | { readonly error: string } | undefined;
  if (options.hardware) {
    try {
      hardwareProbe = probeHardwareEncoders({ cacheDir: options.cache ?? activeProject?.context.roots.cache });
    } catch (err) {
      hardwareProbe = { error: err instanceof Error ? err.message : String(err) };
    }
  }

  let gpuProbe: GpuProbeReport | undefined;
  if (options.gpu) {
    gpuProbe = await probeGpuAdapters({ cacheDir: options.cache ?? activeProject?.context.roots.cache });
  }

  runReport.result({
    ...report,
    privacy: "No data leaves your machine.",
    ...(installedBinaries ? { installedBinaries } : {}),
    ...(fix ? { fix } : {}),
    ...(hardwareProbe ? { hardwareProbe } : {}),
    ...(gpuProbe ? { gpuProbe, gpu: gpuProbe } : {}),
  });

  for (const issue of report.issues) {
    runReport.warn(ErrorCode.CC7004, issue);
  }

  const isMachine = runReport.isMachine() || options.json === true;

  if (!isMachine) {
    const useColor = isColorEnabled(options.noColor);
    runReport.diagnostic(useColor ? pc.bold("Cinecode Doctor") : "Cinecode Doctor");
    runReport.diagnostic(useColor ? pc.dim("---------------") : "---------------");

    for (const note of report.notes) {
      runReport.diagnostic(useColor ? pc.cyan(`ℹ ${note}`) : `ℹ ${note}`);
    }

    for (const check of report.checks) {
      const statusBadge = formatStatus(check.status, useColor);
      const fixableStr = check.fixable ? (useColor ? pc.dim(" (fixable)") : " (fixable)") : "";
      runReport.diagnostic(`${statusBadge} ${check.name}: ${check.message}${fixableStr}`);
      if (check.status === "FAIL" && check.fixHint) {
        runReport.diagnostic(useColor ? pc.dim(`       Hint: ${check.fixHint}`) : `       Hint: ${check.fixHint}`);
      }
    }

    const hwList = report.ffmpeg.hardwareEncoders && report.ffmpeg.hardwareEncoders.length > 0
      ? report.ffmpeg.hardwareEncoders.join(", ")
      : "none";
    const keyList = [
      report.ffmpeg.h264 ? "h264" : null,
      report.ffmpeg.hevc ? "hevc" : null,
      report.ffmpeg.svtAv1 ? "svt-av1" : (report.ffmpeg.av1 ? "av1" : null),
      report.ffmpeg.vp9 ? "vp9" : null,
    ].filter(Boolean).join(", ") || "none";
    runReport.diagnostic("");
    runReport.diagnostic(`FFmpeg: ${report.ffmpeg.version} (${report.ffmpeg.provenance ?? "unknown"})`);
    if (report.ffmpeg.buildInfo) {
      runReport.diagnostic(`  Build: target=${report.ffmpeg.buildInfo.target}, configure=${report.ffmpeg.buildInfo.configureLine}`);
    }
    runReport.diagnostic(`  Key encoders: ${keyList}`);
    runReport.diagnostic(`  Hardware encoders (binary): ${hwList}`);
    runReport.diagnostic(`  Licence: ${report.ffmpeg.licence ?? "unknown"}`);
    runReport.diagnostic("  Privacy: No telemetry; no data leaves your machine except explicit `upgrade` and `media download` actions.");
    if (hardwareProbe) {
      runReport.diagnostic("");
      runReport.diagnostic(useColor ? pc.bold("Hardware Encoder Probe") : "Hardware Encoder Probe");
      if ("error" in hardwareProbe) {
        runReport.diagnostic(`  Unavailable: ${hardwareProbe.error}`);
      } else {
        runReport.diagnostic(`  OS: ${hardwareProbe.os} | Driver: ${hardwareProbe.driverIdentity}`);
        for (const entry of hardwareProbe.entries) {
          const badge = entry.available ? (useColor ? pc.green("[OK]") : "[OK]") : (useColor ? pc.dim("[NO]") : "[NO]");
          const status = VENDOR_VALIDATION_STATUS[entry.vendor];
          const detail = entry.available ? `${entry.durationMs ?? 0}ms (${status})` : (entry.reason ?? "unavailable");
          runReport.diagnostic(`  ${badge} ${entry.encoder} (${entry.vendor}/${entry.codec}): ${detail}`);
        }
      }
    }
    if (gpuProbe) {
      runReport.diagnostic("");
      runReport.diagnostic(useColor ? pc.bold("GPU Adapter Probe") : "GPU Adapter Probe");
      runReport.diagnostic(`  OS: ${gpuProbe.os} | Driver: ${gpuProbe.driverIdentity} | Cached: ${gpuProbe.cached}`);
      for (const a of gpuProbe.adapters) {
        const badge = a.available ? (useColor ? pc.green("[OK]") : "[OK]") : (useColor ? pc.dim("[NO]") : "[NO]");
        runReport.diagnostic(`  ${badge} ${a.api} (${a.name}): ${a.available ? "available" : (a.reason ?? "unavailable")}`);
      }
    }
  }

  if (!report.passed) {
    throw createError(ErrorCode.CC7004, {
      reason: report.issues.join("; ") || "One or more health checks failed",
    });
  }

  if (options.verifyIsolation && report.isolationStatus && !report.isolationStatus.isolated) {
    throw createError(ErrorCode.CC7004, {
      reason: `Project isolation check failed: ${report.isolationStatus.warnings.join("; ") || "non-isolated binary provenance"}`,
    });
  }

  if (options.strict && report.checks.some((c) => c.status === "WARN")) {
    const warnings = report.checks.filter((c) => c.status === "WARN").map((c) => `${c.name}: ${c.message}`);
    throw createError(ErrorCode.CC7004, {
      reason: `Strict mode failed with warnings: ${warnings.join("; ")}`,
    });
  }
}

