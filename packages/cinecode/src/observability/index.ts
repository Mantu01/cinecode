import { createColors } from "picocolors";
import { recordNote } from "../errors/degradations.js";

export interface InvocationState {
  verbose: boolean;
  noColor: boolean;
  machine: boolean;
  quiet: boolean;
  logLevel?: "silent" | "error" | "warn" | "info" | "debug";
}

export type LogLevel = "silent" | "error" | "warn" | "info" | "debug";
export type LogFormat = "text" | "json";
export type StructuredLogLevel = LogLevel;

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  service: string;
  traceId?: string;
  component: string;
  message: string;
  metadata?: Record<string, unknown>;
}

export interface LoggerOptions {
  level?: LogLevel;
  format?: LogFormat;
  service?: string;
  traceId?: string;
}

export interface StructuredLog {
  ts: string;
  level: LogLevel;
  code?: string;
  message: string;
  durationMs?: number;
}

type NoteSink = (message: string) => void;

let state: InvocationState = { verbose: false, noColor: false, machine: false, quiet: false, logLevel: "info" };
let activeNoteSink: NoteSink | undefined;

export function setInvocationState(patch: Partial<InvocationState>): void {
  state = { ...state, ...patch };
}

export function resetInvocationState(): void {
  state = { verbose: false, noColor: false, machine: false, quiet: false, logLevel: "info" };
}

export function invocationState(): InvocationState {
  return state;
}

export function isVerbose(): boolean {
  return state.verbose || process.env.CINECODE_VERBOSE === "1" || process.env.CINECODE_LOG_LEVEL === "debug";
}

export function colorEnabled(): boolean {
  if (state.noColor || process.env.NO_COLOR) return false;
  if (process.env.FORCE_COLOR && process.env.FORCE_COLOR !== "0") return true;
  return process.stderr?.isTTY === true;
}

export function setDiagnosticNoteSink(sink: NoteSink | undefined): void {
  activeNoteSink = sink;
}

export function emitDiagnosticNote(message: string): void {
  recordNote(message);
  activeNoteSink?.(message);
}

const colorOn = createColors(true);
const colorOff = createColors(false);
const getPc = (): ReturnType<typeof createColors> => (colorEnabled() ? colorOn : colorOff);

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  silent: 4,
};

export class StructuredLogger {
  private explicitLevel?: LogLevel;
  private format?: LogFormat;
  private service: string;
  private traceId?: string;

  constructor(options: LoggerOptions = {}) {
    this.explicitLevel = options.level;
    this.format = options.format;
    this.service = options.service ?? "cinecode";
    this.traceId = options.traceId;
  }

  setFormat(format: LogFormat): void { this.format = format; }
  setLevel(level: LogLevel): void { this.explicitLevel = level; }
  setTraceId(traceId: string): void { this.traceId = traceId; }

  private effectiveLevel(): LogLevel {
    if (this.explicitLevel) return this.explicitLevel;
    const envLevel = process.env.CINECODE_LOG_LEVEL as LogLevel | undefined;
    if (envLevel && envLevel in LEVEL_WEIGHT) return envLevel;
    if (state.quiet) return "error";
    return state.logLevel && state.logLevel !== "info" ? state.logLevel : (isVerbose() ? "debug" : (state.logLevel ?? "info"));
  }

  private effectiveFormat(): LogFormat {
    return this.format ?? (process.env.CINECODE_LOG_FORMAT as LogFormat | undefined) ?? "text";
  }

  debug(component: string, message: string, metadata?: Record<string, unknown>): void { this.log("debug", component, message, metadata); }
  info(component: string, message: string, metadata?: Record<string, unknown>): void { this.log("info", component, message, metadata); }
  warn(component: string, message: string, metadata?: Record<string, unknown>): void { this.log("warn", component, message, metadata); }
  error(component: string, message: string, metadata?: Record<string, unknown>): void { this.log("error", component, message, metadata); }

  private log(level: LogLevel, component: string, message: string, metadata?: Record<string, unknown>): void {
    if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[this.effectiveLevel()]) return;
    const entry: LogEntry = { timestamp: new Date().toISOString(), level, service: this.service, traceId: this.traceId, component, message, metadata };
    if (this.effectiveFormat() === "json") {
      process.stderr.write(JSON.stringify(entry) + "\n");
      return;
    }
    const pc = getPc();
    const time = pc.dim(entry.timestamp.substring(11, 19));
    const comp = pc.cyan(`[${component}]`);
    const lvlStr = level === "debug" ? pc.dim("DEBUG") : level === "warn" ? pc.yellow("WARN") : level === "error" ? pc.red("ERROR") : pc.blue("INFO");
    const metaStr = metadata && Object.keys(metadata).length > 0 ? " " + pc.dim(JSON.stringify(metadata)) : "";
    process.stderr.write(`${time} ${lvlStr} ${comp} ${message}${metaStr}\n`);
  }
}

export const logger = new StructuredLogger();

export function setJsonMode(enabled: boolean): void {
  logger.setFormat(enabled ? "json" : "text");
}

export function log(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
  if (level === "error") logger.error("cli", message, meta);
  else if (level === "warn") logger.warn("cli", message, meta);
  else if (level === "debug") logger.debug("cli", message, meta);
  else logger.info("cli", message, meta);
}
