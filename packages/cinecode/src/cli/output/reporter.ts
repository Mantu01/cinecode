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
import { TerminalRenderer, type TerminalLogLevel } from "./terminal-ui.js";
import { EventStreamWriter } from "./events.js";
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
  private logLevel: TerminalLogLevel = "info";
  private readonly terminal: TerminalRenderer;
  private readonly events = new EventStreamWriter();

  constructor(options: ReporterOptions = {}) {
    this.machine = options.machine ?? false;
    this.quiet = options.quiet ?? false;
    this.verbose = options.verbose ?? false;
    this.noColor = options.noColor ?? false;
    this.stdoutWrite = options.stdoutWrite ?? processStdout;
    this.stderrWrite = options.stderrWrite ?? processStderr;
    this.stderrTTY = options.stderrIsTTY ?? stderrIsTTY();
    this.terminal = new TerminalRenderer({
      stderrWrite: this.stderrWrite,
      stderrIsTTY: this.stderrTTY,
      quiet: this.quiet,
      machine: this.machine,
      noColor: this.noColor,
      logLevel: this.logLevel,
    });
  }

  private syncTerminal(): void {
    this.terminal.configure({
      stderrWrite: this.stderrWrite,
      stderrIsTTY: this.stderrTTY,
      quiet: this.quiet,
      machine: this.machine,
      noColor: this.noColor,
      logLevel: this.logLevel,
    });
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
    this.documentsWritten = 0;
    this.warned.clear();
    this.degraded.clear();
    this.events.reset();
    this.syncTerminal();
    this.terminal.reset();
  }

  start(command: string, machine = false): void {
    resetDiagnostics();
    this.command = command;
    this.machine = machine;
    this.startedAt = new Date();
    this.syncTerminal();
    this.terminal.reset();
    this.events.emitStart(this.command);
  }

  relabel(command: string): void {
    this.command = command;
  }

  setMachine(machine: boolean): void { this.machine = machine; this.syncTerminal(); }
  isMachine(): boolean { return this.machine; }
  setResourceUsage(usage: Partial<ResourceUsageRecord>): void { this.resourceUsage = { ...this.resourceUsage, ...usage }; }
  setQuiet(quiet: boolean): void { this.quiet = quiet; this.syncTerminal(); }
  isQuiet(): boolean { return this.quiet; }
  setNoColor(noColor: boolean): void { this.noColor = noColor; this.syncTerminal(); }
  setLogLevel(level: TerminalLogLevel): void { this.logLevel = level; this.syncTerminal(); }
  setEvents(target: string | boolean | undefined, cwd?: string): void {
    this.events.configure({ target, cwd, stderrWrite: this.stderrWrite });
    if (this.events.isEnabled()) this.events.emitStart(this.command);
  }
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
    this.terminal.updateProgress(event);
    this.events.emitProgress(this.command, event);
  }

  startSpinner(label: string): void {
    this.terminal.startSpinner(label);
  }

  stopSpinner(finalLine?: string): void {
    this.terminal.stopSpinner(finalLine);
  }

  // --- Channel 3: Diagnostics (stderr only) ---
  diagnostic(message: string): void {
    this.terminal.printLine(message);
  }

  debug(message: string): void {
    if (this.verbose || this.logLevel === "debug") this.terminal.printLine(message);
  }

  error(message: string): void {
    if (this.logLevel !== "silent") this.terminal.printLine(message, { force: true });
  }

  warn(code: string, message: string, input?: string): void {
    const cleanMessage = message.replace(new RegExp(`^\\[?${code}\\]?\\s*`), "");
    const record: WarningRecord = { code, message: cleanMessage, input };
    const key = warningKey(record);
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.warnings.push(record);
    recordWarning(record);
    this.events.emitWarning(this.command, code, cleanMessage, input);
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

  private buildResourceUsage(): ResourceUsageRecord {
    const counters = getInstrumentationCounters();
    return {
      memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      wallClockMs: Date.now() - this.startedAt.getTime(),
      processSpawns: (this.resourceUsage?.processSpawns ?? 0) + counters.processSpawns,
      framesDecoded: (this.resourceUsage?.framesDecoded ?? 0) + counters.framesDecoded,
      framesFromCache: (this.resourceUsage?.framesFromCache ?? 0) + counters.framesFromCache,
      bytesTransferred: (this.resourceUsage?.bytesTransferred ?? 0) + counters.bytesTransferred,
      ...this.resourceUsage,
    };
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

    this.events.emitDone(this.command, { ok: true, exitCode, artifacts: this.artifacts.length });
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
      resourceUsage: this.buildResourceUsage(),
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

    this.events.emitError(this.command, { code: error.code, message: error.message });
    this.events.emitDone(this.command, { ok: false, exitCode, artifacts: this.artifacts.length });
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
      resourceUsage: this.buildResourceUsage(),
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
    this.terminal.finishProgress();
    if (this.documentsWritten > 0) {
      this.terminal.printLine("cinecode: document already emitted; refusing second write", { force: true });
      return;
    }

    if (this.machine) {
      const text = `${serializeEnvelope(report)}\n`;
      this.documentsWritten += 1;
      this.stdoutWrite(text);
      if (!this.quiet && report.degraded && report.degradations.length > 0) {
        const degText = this.degradationSummary();
        if (degText.length > 0) this.terminal.printLine(degText, { force: true });
      }
    } else if (!this.quiet) {
      this.documentsWritten += 1;
      const summaryText = this.summary(report);
      if (summaryText.length > 0) this.terminal.printLine(summaryText);
    }
  }
}
