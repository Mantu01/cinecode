import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";

export type CliEventType = "start" | "stage" | "progress" | "warning" | "error" | "done";

export interface CliNdjsonEvent {
  readonly ts: string;
  readonly type: CliEventType;
  readonly command: string;
  readonly [key: string]: unknown;
}

/** Emits durable NDJSON lifecycle and progress events to stderr or an explicit file path. */
export class EventStreamWriter {
  private target: string | boolean | undefined = undefined;
  private filePath: string | undefined = undefined;
  private fileInitialized = false;
  private stderrWrite: (text: string) => void = (t) => void process.stderr.write(t);
  private lastStage = "";
  private startEmitted = false;

  configure(options: {
    readonly target?: string | boolean;
    readonly cwd?: string;
    readonly stderrWrite?: (text: string) => void;
  }): void {
    if (options.stderrWrite !== undefined) {
      this.stderrWrite = options.stderrWrite;
    }
    if (options.target !== undefined) {
      const nextFilePath =
        typeof options.target === "string" && options.target.trim().length > 0
          ? (isAbsolute(options.target) ? options.target : resolve(options.cwd ?? process.cwd(), options.target))
          : undefined;
      if (this.target === options.target && this.filePath === nextFilePath) {
        return;
      }
      this.target = options.target;
      this.filePath = nextFilePath;
      this.fileInitialized = false;
    }
  }

  reset(): void {
    this.target = undefined;
    this.filePath = undefined;
    this.fileInitialized = false;
    this.lastStage = "";
    this.startEmitted = false;
  }

  isEnabled(): boolean {
    return this.target === true || (typeof this.target === "string" && this.target.trim().length > 0);
  }

  emitStart(command: string): void {
    if (!this.isEnabled() || this.startEmitted) return;
    this.startEmitted = true;
    this.write({ ts: new Date().toISOString(), type: "start", command });
  }

  emitProgress(command: string, event: {
    readonly phase?: string;
    readonly current: number;
    readonly total: number;
    readonly percent?: number;
    readonly unit?: string;
    readonly message?: string;
  }): void {
    if (!this.isEnabled()) return;
    const stage = (event.phase ?? "progress").toLowerCase();
    const pct = event.percent ?? Math.min(100, Math.max(0, Math.round((event.current / Math.max(1, event.total)) * 100)));
    if (stage !== this.lastStage) {
      this.lastStage = stage;
      this.write({ ts: new Date().toISOString(), type: "stage", command, stage, percent: pct });
    }
    this.write({
      ts: new Date().toISOString(),
      type: "progress",
      command,
      stage,
      current: event.current,
      total: event.total,
      percent: pct,
      ...(event.unit ? { unit: event.unit } : {}),
      ...(event.message ? { message: event.message } : {}),
    });
  }

  emitWarning(command: string, code: string, message: string, input?: string): void {
    if (!this.isEnabled()) return;
    this.write({
      ts: new Date().toISOString(),
      type: "warning",
      command,
      code,
      message,
      ...(input ? { input } : {}),
    });
  }

  emitError(command: string, error: { readonly code: string; readonly message: string }): void {
    if (!this.isEnabled()) return;
    this.write({
      ts: new Date().toISOString(),
      type: "error",
      command,
      code: error.code,
      message: error.message,
    });
  }

  emitDone(command: string, payload: { readonly ok: boolean; readonly exitCode: number; readonly artifacts: number }): void {
    if (!this.isEnabled()) return;
    this.write({
      ts: new Date().toISOString(),
      type: "done",
      command,
      ok: payload.ok,
      exitCode: payload.exitCode,
      artifacts: payload.artifacts,
    });
  }

  private write(record: CliNdjsonEvent): void {
    const line = `${JSON.stringify(record)}\n`;
    if (this.filePath) {
      if (!this.fileInitialized) {
        mkdirSync(dirname(this.filePath), { recursive: true });
        writeFileSync(this.filePath, line, "utf8");
        this.fileInitialized = true;
      } else {
        appendFileSync(this.filePath, line, "utf8");
      }
      return;
    }
    this.stderrWrite(line);
  }
}
