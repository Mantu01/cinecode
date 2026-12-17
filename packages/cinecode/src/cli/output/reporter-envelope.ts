import { MACHINE_SCHEMA_VERSION } from "../../contracts.js";
import type { CommandOutcome } from "../registry/types.js";
import type { WarningRecord, Degradation } from "../../errors/degradations.js";
import { assertDeclaredResultKeys } from "./reporter-helpers.js";

export interface CommandDescriptor {
  readonly name: string;
  readonly outcome: CommandOutcome;
  readonly network: boolean;
  readonly destructive: boolean;
}

export interface ProjectRecord {
  readonly root: string;
  readonly config?: string;
  readonly manifest?: string;
  readonly source?: "root-flag" | "config-flag" | "discovered" | "standalone";
  readonly mode?: "project" | "file";
  readonly selection?: string;
  readonly resolution?: Record<string, unknown>;
}

export interface TargetSummary {
  readonly id: string;
  readonly kind: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly duration: number;
  readonly format?: string;
}

export interface ArtifactRecord {
  readonly kind: string;
  readonly path: string;
  readonly units?: number;
  readonly unit?: string;
  readonly expectedExtension?: string;
  sha256?: string;
}

export interface MachineErrorRecord {
  readonly code: string;
  readonly message: string;
  readonly path?: string;
  readonly location?: unknown;
  readonly codeFrame?: string;
  readonly fixHint?: string;
  readonly cause?: string;
  readonly issues?: readonly unknown[];
}

export interface ProgressEvent {
  readonly phase?: string;
  readonly current: number;
  readonly total: number;
  readonly percent?: number;
  readonly unit?: string;
  readonly message?: string;
  readonly targetId?: string;
  readonly elapsedMs?: number;
  readonly remainingMs?: number;
  readonly fps?: number;
}

export interface ResourceUsageRecord {
  readonly memoryRssMb?: number;
  readonly cpuPercent?: number;
  readonly wallClockMs?: number;
  readonly processSpawns?: number;
  readonly framesDecoded?: number;
  readonly framesFromCache?: number;
  readonly bytesTransferred?: number;
}

export interface MachineEnvelope {
  readonly schemaVersion: typeof MACHINE_SCHEMA_VERSION;
  readonly command: string;
  readonly ok: boolean;
  readonly exitCode: number;
  readonly timing: {
    readonly startedAt: string;
    readonly durationMs: number;
  };
  readonly project: ProjectRecord | null;
  readonly selection: readonly TargetSummary[] | null;
  readonly result: Record<string, unknown>;
  readonly artifacts: readonly ArtifactRecord[];
  readonly warnings: readonly WarningRecord[];
  readonly degradations: readonly Degradation[];
  readonly issues: readonly unknown[];
  readonly resourceUsage: ResourceUsageRecord | null;
  readonly explain: unknown | null;
  readonly degraded: boolean;
  readonly descriptor?: CommandDescriptor | null;
  readonly error?: MachineErrorRecord;
}

export interface ReporterOptions {
  readonly machine?: boolean;
  readonly quiet?: boolean;
  readonly verbose?: boolean;
  readonly noColor?: boolean;
  readonly stdoutWrite?: (text: string) => void;
  readonly stderrWrite?: (text: string) => void;
  readonly stderrIsTTY?: boolean;
}

export function serializeEnvelope(doc: MachineEnvelope): string {
  assertDeclaredResultKeys(doc.command, doc.result);

  // Exact stable key order: schemaVersion, command, ok, exitCode, timing, project, selection, result, artifacts, warnings, degradations, issues, resourceUsage, explain
  const envelope: Record<string, unknown> = {
    schemaVersion: doc.schemaVersion,
    command: doc.command,
    ok: doc.ok,
    exitCode: doc.exitCode ?? (doc.ok ? 0 : 1),
    timing: doc.timing,
    project: doc.project ?? null,
    selection: doc.selection ?? null,
    result: doc.result ?? {},
    artifacts: doc.artifacts ?? [],
    warnings: doc.warnings ?? [],
    degradations: doc.degradations ?? [],
    issues: doc.issues ?? (doc.error ? [doc.error] : []),
    resourceUsage: doc.resourceUsage ?? null,
    explain: doc.explain ?? null,
    degraded: doc.degraded ?? false,
  };

  if (doc.descriptor !== undefined) envelope.descriptor = doc.descriptor;
  if (doc.error !== undefined) envelope.error = doc.error;

  return JSON.stringify(envelope, null, 2);
}

export function formatHumanSummary(report: MachineEnvelope, informationalNote?: string): string {
  const outcome = report.descriptor?.outcome;
  let header = `\u2714 ${report.command}: done`;
  if (!report.ok) {
    header = `\u2717 ${report.command}: failed (exit code ${report.exitCode})`;
  } else if (report.artifacts.length > 0) {
    header = `\u2714 ${report.command}: ${report.artifacts.length} artifact(s)`;
  } else if (outcome === "report") {
    header = `\u2714 ${report.command}: reported`;
  } else if (informationalNote !== undefined) {
    header = `\u2714 ${report.command}: ${informationalNote}`;
  }

  const lines = [header];
  for (const target of report.selection ?? []) {
    lines.push(`  target: ${target.id} (${target.kind}, ${target.width}x${target.height} @ ${target.fps}fps, ${target.duration}s)`);
  }
  for (const artifact of report.artifacts) {
    const units = artifact.units !== undefined ? ` (${artifact.units} ${artifact.unit ?? "unit"})` : "";
    lines.push(`  ${artifact.kind}: ${artifact.path}${units}`);
  }
  for (const warning of report.warnings) {
    const cleanMsg = warning.message.replace(new RegExp(`^\\[?${warning.code}\\]?\\s*`), "");
    lines.push(`\u26A0 [${warning.code}] ${cleanMsg}`);
  }
  if (report.degraded && report.degradations.length > 0) {
    lines.push(`\u26A0 Run degraded: ${report.degradations.length} item(s)`);
    for (const deg of report.degradations) {
      const rawFieldDesc = deg.field ? `${deg.field}: requested ${JSON.stringify(deg.requested)}, got ${JSON.stringify(deg.actual)}` : (deg.what ?? "");
      const fieldDesc = rawFieldDesc.replace(new RegExp(`^\\[?${deg.code}\\]?\\s*`), "");
      const rawReason = deg.reason ?? deg.instead ?? "";
      const reasonPart = rawReason ? ` (${rawReason.replace(new RegExp(`^\\[?${deg.code}\\]?\\s*`), "")})` : "";
      lines.push(`  [${deg.code}] ${fieldDesc}${reasonPart}`);
    }
  }
  return lines.join("\n");
}
