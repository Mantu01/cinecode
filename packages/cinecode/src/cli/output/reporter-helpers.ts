import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { MACHINE_SCHEMA_VERSION } from "../../contracts.js";
import { createError, ErrorCode } from "../../errors/codes.js";
import {
  pendingDegradations,
  pendingWarnings,
  type Degradation,
  type WarningRecord,
} from "../../errors/degradations.js";
import { getInstrumentationCounters } from "../../media/cache-helpers.js";
import type {
  ArtifactRecord,
  CommandDescriptor,
  MachineEnvelope,
  MachineErrorRecord,
  ProjectRecord,
  ResourceUsageRecord,
  TargetSummary,
} from "./reporter-envelope.js";

const BASE_RESULT_KEYS = ["explain", "dryRun", "command", "targets", "roots"] as const;
const declaredResultKeys = new Map<string, ReadonlySet<string>>();

export function declareResultKeys(command: string, properties?: Readonly<Record<string, unknown>>): void {
  if (!properties) return;
  declaredResultKeys.set(command, new Set([...Object.keys(properties), ...BASE_RESULT_KEYS]));
}

export function assertDeclaredResultKeys(command: string, result: Record<string, unknown>): void {
  const allowed = declaredResultKeys.get(command);
  if (!allowed) return;
  for (const key of Object.keys(result)) {
    if (!allowed.has(key)) {
      throw createError(ErrorCode.CC9002, {
        reason: `Result key '${key}' is not declared in machineResult schema for command '${command}'`,
      });
    }
  }
}

export function verifyArtifact(
  artifact: ArtifactRecord,
  options?: { readonly checksum?: boolean; readonly expectedExtension?: string },
): void {
  const resolvedPath = path.resolve(artifact.path);
  if (!existsSync(resolvedPath)) {
    throw createError(ErrorCode.CC4004, {
      path: artifact.path,
      reason: `Artifact file does not exist on disk: ${artifact.path}`,
    });
  }

  const stat = statSync(resolvedPath);
  if (stat.isDirectory()) {
    if (artifact.kind === "sequence") {
      const files = readdirSync(resolvedPath);
      if (files.length === 0) {
        throw createError(ErrorCode.CC4004, {
          path: artifact.path,
          reason: `Artifact sequence directory is empty (0 frames): ${artifact.path}`,
        });
      }
      if (artifact.units !== undefined && files.length !== artifact.units) {
        throw createError(ErrorCode.CC4004, {
          path: artifact.path,
          reason: `Artifact sequence directory frame count mismatch: expected ${artifact.units} frames, found ${files.length}`,
        });
      }
    }
  } else if (stat.size === 0) {
    throw createError(ErrorCode.CC4004, {
      path: artifact.path,
      reason: `Artifact file is empty (0 bytes): ${artifact.path}`,
    });
  }

  const expectedExt = artifact.expectedExtension ?? options?.expectedExtension;
  if (expectedExt && !stat.isDirectory()) {
    const ext = path.extname(resolvedPath).toLowerCase();
    const cleanExpected = expectedExt.startsWith(".") ? expectedExt.toLowerCase() : `.${expectedExt.toLowerCase()}`;
    if (ext !== cleanExpected) {
      throw createError(ErrorCode.CC4004, {
        path: artifact.path,
        reason: `Artifact extension mismatch: expected ${cleanExpected}, got ${ext}`,
      });
    }
  }

  if (options?.checksum !== false && !stat.isDirectory()) {
    try {
      const buffer = readFileSync(resolvedPath);
      artifact.sha256 = createHash("sha256").update(buffer).digest("hex");
    } catch (err) {
      throw createError(ErrorCode.CC4004, {
        path: artifact.path,
        reason: `Failed to compute artifact checksum: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }
}

export const warningKey = (w: { readonly code: string; readonly message: string }): string =>
  `${w.code}\u0000${w.message}`;

export const degradationKey = (d: { readonly code: string; readonly what?: string; readonly reason?: string }): string =>
  `${d.code}\u0000${d.what ?? ""}\u0000${d.reason ?? ""}`;

export function formatDegradationSummary(): string {
  const degs = pendingDegradations();
  if (degs.length === 0) return "";
  return [
    `\u26A0 Run degraded: ${degs.length} item(s)`,
    ...degs.map((item) => {
      const cleanWhat = (item.what ?? item.field ?? "").replace(new RegExp(`^\\[?${item.code}\\]?\\s*`), "");
      const cleanReason = (item.instead ?? item.reason ?? "").replace(new RegExp(`^\\[?${item.code}\\]?\\s*`), "");
      return `  [${item.code}] ${cleanWhat ? `${cleanWhat}: ` : ""}${cleanReason}`;
    }),
  ].join("\n");
}

export function collectUniqueDiagnostics(
  localWarnings: readonly WarningRecord[],
  localDegradations: readonly Degradation[],
): { readonly warnings: WarningRecord[]; readonly degradations: Degradation[] } {
  const degradations = [...pendingDegradations(), ...localDegradations].filter(
    (deg, idx, arr) => arr.findIndex((item) => degradationKey(item) === degradationKey(deg)) === idx,
  );
  const warnings = [...pendingWarnings(), ...localWarnings].filter(
    (warning, idx, arr) => arr.findIndex((item) => warningKey(item) === warningKey(warning)) === idx,
  );
  return { warnings, degradations };
}

export function buildReporterResourceUsage(
  startedAtMs: number,
  resourceUsage: ResourceUsageRecord | null,
): ResourceUsageRecord {
  const counters = getInstrumentationCounters();
  return {
    memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    wallClockMs: Date.now() - startedAtMs,
    processSpawns: (resourceUsage?.processSpawns ?? 0) + counters.processSpawns,
    framesDecoded: (resourceUsage?.framesDecoded ?? 0) + counters.framesDecoded,
    framesFromCache: (resourceUsage?.framesFromCache ?? 0) + counters.framesFromCache,
    bytesTransferred: (resourceUsage?.bytesTransferred ?? 0) + counters.bytesTransferred,
    ...resourceUsage,
  };
}

export interface ReporterEnvelopeInput {
  readonly command: string;
  readonly ok: boolean;
  readonly exitCode: number;
  readonly startedAt: Date;
  readonly project: ProjectRecord | null;
  readonly selection: readonly TargetSummary[] | null;
  readonly result: Record<string, unknown>;
  readonly artifacts: readonly ArtifactRecord[];
  readonly localWarnings: readonly WarningRecord[];
  readonly localDegradations: readonly Degradation[];
  readonly issues: readonly unknown[];
  readonly resourceUsage: ResourceUsageRecord | null;
  readonly explain: unknown | null;
  readonly descriptor?: CommandDescriptor | null;
  readonly error?: MachineErrorRecord;
}

export function buildReporterEnvelope(input: ReporterEnvelopeInput): MachineEnvelope {
  const { warnings, degradations } = collectUniqueDiagnostics(input.localWarnings, input.localDegradations);
  return {
    schemaVersion: MACHINE_SCHEMA_VERSION,
    command: input.command,
    ok: input.ok,
    exitCode: input.exitCode,
    degraded: degradations.length > 0,
    timing: {
      startedAt: input.startedAt.toISOString(),
      durationMs: Date.now() - input.startedAt.getTime(),
    },
    project: input.project,
    selection: input.selection,
    result: input.result,
    artifacts: [...input.artifacts],
    warnings,
    degradations,
    issues: input.issues,
    resourceUsage: buildReporterResourceUsage(input.startedAt.getTime(), input.resourceUsage),
    explain: input.explain,
    descriptor: input.descriptor,
    ...(input.error ? { error: input.error } : {}),
  };
}
