import { createError, ErrorCode } from "../../errors/codes.js";
import {
  pendingDegradations,
  pendingWarnings,
  recordDegradation,
  recordWarning,
  resetDiagnostics,
  type Degradation,
  type WarningRecord,
} from "../../errors/degradations.js";
import { MACHINE_SCHEMA_VERSION } from "../../contracts.js";
import { getInstrumentationCounters } from "../../media/instrumentation.js";
import { processStderr, processStdout, stderrIsTTY } from "./streams.js";
import { verifyArtifact } from "./reporter-artifact.js";
import {
  formatHumanSummary,
  serializeEnvelope,
  type ArtifactRecord,
  type CommandDescriptor,
  type MachineEnvelope,
  type MachineErrorRecord,
  type ProgressEvent,
  type ProjectRecord,
  type ReporterOptions,
  type ResourceUsageRecord,
  type TargetSummary,
} from "./reporter-envelope.js";

const warningKey = (w: { readonly code: string; readonly message: string }): string => `${w.code}\u0000${w.message}`;
const degradationKey = (d: { readonly code: string; readonly what?: string; readonly reason?: string }): string =>
  `${d.code}\u0000${d.what ?? ""}\u0000${d.reason ?? ""}`;

export class Reporter {
  private command = "cinecode";
  private startedAt = new Date();
  private machine = false;
  private quiet = false;
  private verbose = false;
  private noColor = false;
  private stdoutWrite: (text: string) => void;
  private stderrWrite: (text: string) => void;
  private stderrTTY: boolean;
  private documentsWritten = 0;
  private readonly warned = new Set<string>();
  private readonly degraded = new Set<string>();

  private projectRecord: ProjectRecord | null = null;
  private selectionTargets: TargetSummary[] | null = null;
  private resultPayload: Record<string, unknown> = {};
  private artifacts: ArtifactRecord[] = [];
  private expectedArtifacts = 0;
  private expectedArtifactKinds: string[] = [];
  private warnings: WarningRecord[] = [];
  private degradations: Degradation[] = [];
  private issues: unknown[] = [];
  private resourceUsage: ResourceUsageRecord | null = null;
  private explainTree: unknown | null = null;
  private descriptorRecord: CommandDescriptor | null = null;
  private informationalNote?: string;
  private cacheDirRecord?: string;
  private progressEvents: ProgressEvent[] = [];
  private lastReportedDecade = -1;

  constructor(options: ReporterOptions = {}) {
    this.machine = options.machine ?? false;
    this.quiet = options.quiet ?? false;
    this.verbose = options.verbose ?? false;
    this.noColor = options.noColor ?? false;
    this.stdoutWrite = options.stdoutWrite ?? processStdout;
    this.stderrWrite = options.stderrWrite ?? processStderr;
    this.stderrTTY = options.stderrIsTTY ?? stderrIsTTY();
  }

  reset(): void {
    resetDiagnostics();
    this.startedAt = new Date();
    this.projectRecord = null;
    this.selectionTargets = null;
    this.resultPayload = {};
    this.artifacts = [];
    this.expectedArtifacts = 0;
    this.expectedArtifactKinds = [];
    this.warnings = [];
    this.degradations = [];
    this.issues = [];
    this.resourceUsage = null;
    this.explainTree = null;
    this.descriptorRecord = null;
    this.informationalNote = undefined;
    this.progressEvents = [];
    this.lastReportedDecade = -1;
    this.documentsWritten = 0;
    this.warned.clear();
    this.degraded.clear();
  }

  start(command: string, machine = false): void {
    resetDiagnostics();
    this.command = command;
    this.machine = machine;
    this.startedAt = new Date();
  }

  relabel(command: string): void {
    this.command = command;
  }

  setMachine(machine: boolean): void { this.machine = machine; }
  isMachine(): boolean { return this.machine; }
  setResourceUsage(usage: Partial<ResourceUsageRecord>): void { this.resourceUsage = { ...this.resourceUsage, ...usage }; }
  setQuiet(quiet: boolean): void { this.quiet = quiet; }
  isQuiet(): boolean { return this.quiet; }
  describe(spec: CommandDescriptor): void { this.descriptorRecord = { ...spec }; }
  descriptor(): CommandDescriptor | null { return this.descriptorRecord; }
  setExplain(explain: unknown): void { this.explainTree = explain; }
  setCacheDir(dir: string): void { this.cacheDirRecord = dir; }
  cacheDir(): string | undefined { return this.cacheDirRecord; }
  setProject(project: ProjectRecord): void { this.projectRecord = project; }
  project(): ProjectRecord | null { return this.projectRecord; }
  setSelection(targets: readonly TargetSummary[]): void { this.selectionTargets = [...targets]; }

  resolution(record: Record<string, unknown> | undefined): void {
    if (this.projectRecord && record) {
      this.projectRecord = { ...this.projectRecord, resolution: record };
    }
  }

  note(message: string): void {
    this.informationalNote = message;
  }

  writeRawStdout(text: string): void {
    this.stdoutWrite(text);
  }

  // --- Channel 1: Result ---
  result(payload: Record<string, unknown>): void {
    this.resultPayload = { ...this.resultPayload, ...payload };
  }

  currentResult(): Record<string, unknown> {
    return { ...this.resultPayload };
  }

  // --- Channel 2: Progress (stderr only) ---
  progress(event: ProgressEvent): void {
    this.progressEvents.push(event);
    if (this.quiet) return;

    const pct =
      event.percent !== undefined
        ? event.percent
        : Math.min(100, Math.max(0, Math.round((event.current / (event.total || 1)) * 100)));
    const phase = event.phase ? `[${event.phase}] ` : "";
    const unit = event.unit ? ` ${event.unit}` : "";
    const msg = event.message ? ` - ${event.message}` : "";
    const line = `${phase}${event.current}/${event.total}${unit} (${pct}%)${msg}`;

    if (this.stderrTTY) {
      this.stderrWrite(`\r${line}`);
    } else {
      const decade = Math.floor(pct / 10);
      if (decade !== this.lastReportedDecade) {
        this.lastReportedDecade = decade;
        this.stderrWrite(`${line}\n`);
      }
    }
  }

  // --- Channel 3: Diagnostics (stderr only) ---
  diagnostic(message: string): void {
    this.stderrWrite(`${message}\n`);
  }

  debug(message: string): void {
    if (this.verbose) this.stderrWrite(`${message}\n`);
  }

  error(message: string): void {
    this.diagnostic(message);
  }

  warn(code: string, message: string, input?: string): void {
    const cleanMessage = message.replace(new RegExp(`^\\[?${code}\\]?\\s*`), "");
    const record: WarningRecord = { code, message: cleanMessage, input };
    const key = warningKey(record);
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.warnings.push(record);
    recordWarning(record);
  }

  degrade(degradation: Partial<Degradation> & { code: string; reason: string }): void {
    const fullDegradation: Degradation = {
      code: degradation.code,
      what: degradation.what ?? (degradation.field ? `${degradation.field}` : "degradation"),
      field: degradation.field,
      requested: degradation.requested,
      actual: degradation.actual,
      reason: degradation.reason,
      input: degradation.input,
      instead: degradation.instead ?? degradation.reason,
    };
    const key = degradationKey(fullDegradation);
    if (this.degraded.has(key)) return;
    this.degraded.add(key);
    this.degradations.push(fullDegradation);
    recordDegradation(fullDegradation);
  }

  expectArtifact(kind: string): void {
    this.expectedArtifacts += 1;
    this.expectedArtifactKinds.push(kind);
  }

  artifact(artifact: ArtifactRecord, options?: { readonly checksum?: boolean }): void {
    verifyArtifact(artifact, options);
    this.artifacts.push(artifact);
  }

  artifactCount(): number {
    return this.artifacts.length;
  }

  artifactList(): readonly ArtifactRecord[] {
    return this.artifacts;
  }

  degradationSummary(): string {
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

  finish(exitCode = 0): MachineEnvelope {
    if (this.expectedArtifacts > this.artifacts.length) {
      throw createError(
        ErrorCode.CC4004,
        { path: this.expectedArtifactKinds.at(-1) ?? "output" },
        { fixHint: "The command requested an artifact but produced none. Rerun with --verbose for the encoder diagnostics." },
      );
    }

    for (const art of this.artifacts) {
      verifyArtifact(art);
    }

    const uniqueDegradations = [...pendingDegradations(), ...this.degradations].filter(
      (deg, idx, arr) => arr.findIndex((item) => degradationKey(item) === degradationKey(deg)) === idx,
    );

    const uniqueWarnings = [...pendingWarnings(), ...this.warnings].filter(
      (warning, idx, arr) => arr.findIndex((item) => warningKey(item) === warningKey(warning)) === idx,
    );

    const counters = getInstrumentationCounters();
    const effectiveResourceUsage: ResourceUsageRecord = {
      memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      wallClockMs: Date.now() - this.startedAt.getTime(),
      processSpawns: (this.resourceUsage?.processSpawns ?? 0) + counters.processSpawns,
      framesDecoded: (this.resourceUsage?.framesDecoded ?? 0) + counters.framesDecoded,
      framesFromCache: (this.resourceUsage?.framesFromCache ?? 0) + counters.framesFromCache,
      bytesTransferred: (this.resourceUsage?.bytesTransferred ?? 0) + counters.bytesTransferred,
      ...this.resourceUsage,
    };

    return {
      schemaVersion: MACHINE_SCHEMA_VERSION,
      command: this.command,
      ok: true,
      exitCode,
      degraded: uniqueDegradations.length > 0,
      timing: {
        startedAt: this.startedAt.toISOString(),
        durationMs: Date.now() - this.startedAt.getTime(),
      },
      project: this.projectRecord,
      selection: this.selectionTargets,
      result: this.resultPayload,
      artifacts: [...this.artifacts],
      warnings: uniqueWarnings,
      degradations: uniqueDegradations,
      issues: this.issues,
      resourceUsage: effectiveResourceUsage,
      explain: this.explainTree,
      descriptor: this.descriptorRecord,
    };
  }

  errorReport(error: MachineErrorRecord, exitCode = 1): MachineEnvelope {
    const uniqueDegradations = [...pendingDegradations(), ...this.degradations].filter(
      (deg, idx, arr) => arr.findIndex((item) => degradationKey(item) === degradationKey(deg)) === idx,
    );
    const uniqueWarnings = [...pendingWarnings(), ...this.warnings].filter(
      (warning, idx, arr) => arr.findIndex((item) => warningKey(item) === warningKey(warning)) === idx,
    );
    const issues = error.issues && error.issues.length > 0 ? error.issues : [error];

    const counters = getInstrumentationCounters();
    const effectiveResourceUsage: ResourceUsageRecord = {
      memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      wallClockMs: Date.now() - this.startedAt.getTime(),
      processSpawns: (this.resourceUsage?.processSpawns ?? 0) + counters.processSpawns,
      framesDecoded: (this.resourceUsage?.framesDecoded ?? 0) + counters.framesDecoded,
      framesFromCache: (this.resourceUsage?.framesFromCache ?? 0) + counters.framesFromCache,
      bytesTransferred: (this.resourceUsage?.bytesTransferred ?? 0) + counters.bytesTransferred,
      ...this.resourceUsage,
    };

    return {
      schemaVersion: MACHINE_SCHEMA_VERSION,
      command: this.command,
      ok: false,
      exitCode,
      degraded: uniqueDegradations.length > 0,
      timing: {
        startedAt: this.startedAt.toISOString(),
        durationMs: Date.now() - this.startedAt.getTime(),
      },
      project: this.projectRecord,
      selection: this.selectionTargets,
      result: this.resultPayload,
      artifacts: [...this.artifacts],
      warnings: uniqueWarnings,
      degradations: uniqueDegradations,
      issues,
      resourceUsage: effectiveResourceUsage,
      explain: this.explainTree,
      descriptor: this.descriptorRecord,
      error,
    };
  }

  // Fixed shape human summary: 1 header line, 1 line per target, 1 artifact line per file, then warnings
  summary(report: MachineEnvelope): string {
    return formatHumanSummary(report, this.informationalNote);
  }

  writeDocument(report: MachineEnvelope): void {
    if (this.documentsWritten > 0) {
      this.stderrWrite("cinecode: document already emitted; refusing second write\n");
      return;
    }

    if (this.machine) {
      const text = `${serializeEnvelope(report)}\n`;
      this.documentsWritten += 1;
      this.stdoutWrite(text);
      if (!this.quiet && report.degraded && report.degradations.length > 0) {
        const degText = this.degradationSummary();
        if (degText.length > 0) this.stderrWrite(`${degText}\n`);
      }
    } else if (!this.quiet) {
      this.documentsWritten += 1;
      const summaryText = this.summary(report);
      if (summaryText.length > 0) {
        const prefix = this.progressEvents.length > 0 && this.stderrTTY ? "\n" : "";
        this.stderrWrite(`${prefix}${summaryText}\n`);
      }
    }
  }
}
