import { recordWarning } from "../../errors/degradations.js";
import { describeResolution, selectionLabel, type ProjectResolution } from "../../project/resolver-types.js";
import { recordNote } from "../../errors/degradations.js";
import { MACHINE_SCHEMA_VERSION } from "../../contracts.js";
import { Reporter } from "./reporter.js";
import type {
  MachineEnvelope,
  ResourceUsageRecord,
} from "./reporter-envelope.js";

export { MACHINE_SCHEMA_VERSION } from "../../contracts.js";
export type {
  ArtifactRecord,
  CommandDescriptor,
  MachineErrorRecord,
  ProjectRecord,
  ResourceUsageRecord,
} from "./reporter-envelope.js";

export function reportResolution(resolution: ProjectResolution, print = false): void {
  runReport.setCacheDir(resolution.context.roots.cache);
  runReport.setProject({
    root: resolution.root,
    config: resolution.configPath || undefined,
    manifest: resolution.manifestPath,
    source: resolution.source,
    mode: resolution.mode,
    selection: selectionLabel(resolution.selection),
  });
  runReport.resolution(describeResolution(resolution));
  if (!print) return;
  runReport.diagnostic(`Project:   ${resolution.root}`);
  runReport.diagnostic(`Config:    ${resolution.configPath || "none (standalone)"} (${resolution.source})`);
  runReport.diagnostic(`Manifest:  ${resolution.manifestPath}`);
  runReport.diagnostic(`Mode:      ${resolution.mode}`);
  runReport.diagnostic(`Selection: ${selectionLabel(resolution.selection)}`);
}

export function printProjectContext(
  location: { readonly root: string; readonly configPath: string; readonly source: string },
  always = false,
): void {
  if (!always) return;
  runReport.diagnostic(`Project: ${location.root}`);
  runReport.diagnostic(`Config: ${location.configPath} (${location.source})`);
}

export function cliWarnCallback(code: string, message: string): void {
  recordWarning({ code, message });
  runReport.warn(code, message);
}

export type MachineReport = MachineEnvelope;

export interface RunReportFacade extends Omit<Reporter, "resourceUsage"> {
  setReporter(reporter: Reporter): void;
  getReporter(): Reporter;
  resolution(record: Record<string, unknown> | undefined): void;
  explain(explainTree: unknown): void;
  resourceUsage(usage: Partial<ResourceUsageRecord>): void;
}

function createRunReport(registerGlobalSink = true): RunReportFacade {
  let activeReporter: Reporter | undefined;
  let sinkRegistered = false;

  const getReporter = (): Reporter => (activeReporter ??= new Reporter());
  const ensureNoteSink = (): void => {
    if (!registerGlobalSink || sinkRegistered) return;
    sinkRegistered = true;
    void import("../../observability/index.js").then(({ setDiagnosticNoteSink }) => {
      setDiagnosticNoteSink((message) => getReporter().note(message));
    });
  };

  const overrides: Record<string | symbol, unknown> = {
    setReporter: (reporter: Reporter): void => {
      activeReporter = reporter;
    },
    getReporter,
    start: (command: string, machine = false): void => {
      ensureNoteSink();
      getReporter().start(command, machine);
    },
    note: (message: string): void => {
      recordNote(message);
      getReporter().note(message);
    },
    explain: (explainTree: unknown): void => {
      getReporter().setExplain(explainTree);
    },
    resourceUsage: (usage: Partial<ResourceUsageRecord>): void => {
      getReporter().setResourceUsage(usage);
    },
  };

  return new Proxy(overrides as unknown as RunReportFacade, {
    get(target, prop) {
      if (Object.hasOwn(target, prop)) return (target as unknown as Record<string | symbol, unknown>)[prop];
      const reporter = getReporter();
      const value = (reporter as unknown as Record<string | symbol, unknown>)[prop];
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(reporter) : value;
    },
  });
}

export const runReport: RunReportFacade = createRunReport(true);

export function validateMachineReport(value: unknown): string[] {
  const problems: string[] = [];
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return ["report must be an object"];
  }
  const report = value as Record<string, unknown>;
  if (report.schemaVersion !== MACHINE_SCHEMA_VERSION) problems.push("schemaVersion must be 1");
  if (typeof report.command !== "string" || report.command.length === 0) problems.push("command must be a non-empty string");
  if (typeof report.ok !== "boolean") problems.push("ok must be boolean");
  if (typeof report.degraded !== "boolean") problems.push("degraded must be boolean");
  if (report.project !== null && (typeof report.project !== "object" || report.project === null)) problems.push("project must be an object or null");
  if (typeof report.result !== "object" || report.result === null || Array.isArray(report.result)) problems.push("result must be an object");
  for (const key of ["artifacts", "warnings", "degradations"] as const) {
    if (!Array.isArray(report[key])) problems.push(`${key} must be an array`);
  }
  const timing = report.timing as Record<string, unknown> | undefined;
  if (!timing || typeof timing.startedAt !== "string" || typeof timing.durationMs !== "number") problems.push("timing must carry startedAt and durationMs");
  const descriptor = report.descriptor as Record<string, unknown> | null | undefined;
  if (descriptor !== null && descriptor !== undefined) {
    if (typeof descriptor.name !== "string" || !["none", "artifact", "report"].includes(String(descriptor.outcome))) {
      problems.push("descriptor must carry a name and a known outcome kind");
    }
    if (typeof descriptor.network !== "boolean" || typeof descriptor.destructive !== "boolean") {
      problems.push("descriptor must carry the network and destructive flags");
    }
  }
  if (report.ok === false) {
    const error = report.error as Record<string, unknown> | undefined;
    if (!error || typeof error.code !== "string" || typeof error.message !== "string") problems.push("failed report must carry error.code and error.message");
    if (report.exitCode !== undefined && typeof report.exitCode !== "number") problems.push("exitCode must be a number");
    if (report.issues !== undefined && !Array.isArray(report.issues)) problems.push("issues must be an array");
  }
  return problems;
}
