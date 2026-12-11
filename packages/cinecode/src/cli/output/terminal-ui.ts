import { processStderr, stderrIsTTY } from "./streams.js";

export interface TerminalProgressInput {
  readonly phase?: string;
  readonly current: number;
  readonly total: number;
  readonly percent?: number;
  readonly unit?: string;
  readonly message?: string;
  readonly elapsedMs?: number;
  readonly remainingMs?: number;
  readonly fps?: number;
}

export type TerminalLogLevel = "silent" | "error" | "warn" | "info" | "debug";

export interface TerminalRendererOptions {
  readonly stderrWrite?: (text: string) => void;
  readonly stderrIsTTY?: boolean;
  readonly quiet?: boolean;
  readonly machine?: boolean;
  readonly noColor?: boolean;
  readonly logLevel?: TerminalLogLevel;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly columns?: number;
  readonly refreshIntervalMs?: number;
  readonly now?: () => number;
}

const UNICODE_SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;
const ASCII_SPINNER = ["|", "/", "-", "\\"] as const;
const CSI_LEAD = `[${String.fromCharCode(27, 155)}]`;
const ANSI_PATTERN = new RegExp(`${CSI_LEAD}\\[[0-9;?]*[ -/]*[@-~]`, "g");

/** Removes ANSI CSI escape sequences from terminal text. */
export function stripAnsiSequences(text: string): string {
  return text.replace(ANSI_PATTERN, "");
}

/** Detects whether the active terminal reliably supports Unicode box/spinner glyphs. */
export function supportsUnicode(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (env.TERM === "dumb") return false;
  if (platform === "win32") {
    return Boolean(
      env.WT_SESSION ||
        env.ConEmuANSI === "ON" ||
        env.TERM_PROGRAM === "vscode" ||
        env.TERM_PROGRAM === "WezTerm" ||
        env.TERM === "xterm-256color",
    );
  }
  const locale = (env.LC_ALL ?? env.LC_CTYPE ?? env.LANG ?? "").trim().toUpperCase();
  if (locale === "C" || locale === "POSIX") return false;
  return true;
}

function formatClock(ms: number | undefined): string | undefined {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return undefined;
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function clipLine(line: string, maxCols: number): string {
  const plain = stripAnsiSequences(line);
  if (plain.length <= maxCols) return line;
  if (maxCols <= 4) return plain.slice(0, Math.max(1, maxCols));
  return `${plain.slice(0, maxCols - 3)}...`;
}

/** Single owner of human stderr output: TTY viewports, spinners, CI milestones, and ANSI gating. */
export class TerminalRenderer {
  private stderrWrite: (text: string) => void = processStderr;
  private stderrTTY = stderrIsTTY();
  private quiet = false;
  private machine = false;
  private noColor = false;
  private logLevel: TerminalLogLevel = "info";
  private env: NodeJS.ProcessEnv = process.env;
  private platform: NodeJS.Platform = process.platform;
  private columnsOverride?: number;
  private refreshIntervalMs = 80;
  private nowFn: () => number = () => Date.now();

  private activeLines = 0;
  private spinnerTimer: ReturnType<typeof setInterval> | null = null;
  private spinnerLabel = "";
  private spinnerIndex = 0;
  private spinnerNonTtyPrinted = "";
  private lastTtyRenderAt = 0;
  private lastTtyStage = "";
  private lastCiStage = "";
  private lastCiBucket = -1;
  private lastCiAt = 0;

  constructor(options: TerminalRendererOptions = {}) {
    this.configure(options);
  }

  /** Reconfigures stream, TTY, and output preferences for an invocation. */
  configure(options: TerminalRendererOptions): void {
    if (options.stderrWrite !== undefined) this.stderrWrite = options.stderrWrite;
    if (options.stderrIsTTY !== undefined) this.stderrTTY = options.stderrIsTTY;
    if (options.quiet !== undefined) this.quiet = options.quiet;
    if (options.machine !== undefined) this.machine = options.machine;
    if (options.noColor !== undefined) this.noColor = options.noColor;
    if (options.logLevel !== undefined) this.logLevel = options.logLevel;
    if (options.env !== undefined) this.env = options.env;
    if (options.platform !== undefined) this.platform = options.platform;
    if (options.columns !== undefined) this.columnsOverride = options.columns;
    if (options.refreshIntervalMs !== undefined) this.refreshIntervalMs = Math.max(0, options.refreshIntervalMs);
    if (options.now !== undefined) this.nowFn = options.now;
  }

  /** Resets transient progress state for a fresh CLI run. */
  reset(): void {
    this.stopSpinner();
    this.clearViewport();
    this.lastTtyRenderAt = 0;
    this.lastTtyStage = "";
    this.lastCiStage = "";
    this.lastCiBucket = -1;
    this.lastCiAt = 0;
    this.spinnerNonTtyPrinted = "";
  }

  hasUnicode(): boolean {
    return supportsUnicode(this.env, this.platform);
  }

  useColor(): boolean {
    if (this.noColor || this.machine) return false;
    if (this.env.NO_COLOR || this.env.TERM === "dumb") return false;
    if (this.env.FORCE_COLOR && this.env.FORCE_COLOR !== "0") return true;
    return this.stderrTTY;
  }

  isLiveTTY(): boolean {
    return (
      this.stderrTTY &&
      !this.machine &&
      !this.quiet &&
      this.logLevel !== "silent" &&
      this.logLevel !== "error" &&
      this.logLevel !== "warn" &&
      this.env.TERM !== "dumb"
    );
  }

  private columns(): number {
    const cols = this.columnsOverride ?? process.stderr.columns ?? 80;
    return Math.max(32, cols);
  }

  /** Erases all active live viewport lines from stderr and leaves cursor at column 0. */
  clearViewport(): void {
    if (this.activeLines <= 0) return;
    if (this.stderrTTY && this.env.TERM !== "dumb") {
      let seq = "\r\x1b[K";
      for (let i = 1; i < this.activeLines; i += 1) {
        seq += "\x1b[1A\r\x1b[K";
      }
      this.stderrWrite(seq);
    }
    this.activeLines = 0;
  }

  private paintViewport(lines: readonly string[]): void {
    if (lines.length === 0) {
      this.clearViewport();
      return;
    }
    const maxCols = Math.max(20, this.columns() - 1);
    const clipped = lines.map((line) => clipLine(line, maxCols));
    this.clearViewport();
    this.stderrWrite(clipped.join("\n"));
    this.activeLines = clipped.length;
  }

  /** Prints a permanent line to stderr safely above any active live viewport. */
  printLine(message: string, opts: { readonly force?: boolean } = {}): void {
    const suppressInfo = this.quiet || this.logLevel === "silent" || this.logLevel === "error";
    if (suppressInfo && !opts.force) return;
    this.clearViewport();
    const cleaned = this.useColor() ? message : stripAnsiSequences(message);
    this.stderrWrite(`${cleaned}\n`);
  }

  /** Starts or updates an indeterminate spinner on TTY stderr (or logs once in non-TTY). */
  startSpinner(label: string): void {
    this.spinnerLabel = label;
    if (this.machine || this.quiet || this.logLevel === "silent" || this.logLevel === "error" || this.logLevel === "warn") return;
    if (!this.isLiveTTY()) {
      if (label && this.spinnerNonTtyPrinted !== label) {
        this.spinnerNonTtyPrinted = label;
        this.stderrWrite(`${stripAnsiSequences(label)}\n`);
      }
      return;
    }
    this.paintSpinnerFrame();
    if (!this.spinnerTimer) {
      this.spinnerTimer = setInterval(() => {
        this.spinnerIndex += 1;
        this.paintSpinnerFrame();
      }, 100);
      this.spinnerTimer.unref();
    }
  }

  updateSpinner(label: string): void {
    this.startSpinner(label);
  }

  /** Stops the indeterminate spinner and clears its viewport line. */
  stopSpinner(finalLine?: string): void {
    if (this.spinnerTimer) {
      clearInterval(this.spinnerTimer);
      this.spinnerTimer = null;
    }
    this.clearViewport();
    if (finalLine && !this.machine && !this.quiet) {
      this.printLine(finalLine);
    }
  }

  private paintSpinnerFrame(): void {
    const frames = this.hasUnicode() ? UNICODE_SPINNER : ASCII_SPINNER;
    const frame = frames[this.spinnerIndex % frames.length]!;
    const colorFrame = this.useColor() ? `\x1b[36m${frame}\x1b[0m` : frame;
    this.paintViewport([`${colorFrame} ${this.spinnerLabel}`]);
  }

  /** Renders determinate progress on TTY stderr or milestone lines on non-TTY stderr. */
  updateProgress(event: TerminalProgressInput): void {
    if (this.machine || this.quiet || this.logLevel === "silent" || this.logLevel === "error" || this.logLevel === "warn") return;
    if (this.spinnerTimer) {
      clearInterval(this.spinnerTimer);
      this.spinnerTimer = null;
    }

    const total = Math.max(1, event.total);
    const pct =
      event.percent !== undefined
        ? Math.min(100, Math.max(0, Math.round(event.percent)))
        : Math.min(100, Math.max(0, Math.round((event.current / total) * 100)));
    const phase = (event.phase ?? "progress").toLowerCase();
    const unit = event.unit ? ` ${event.unit}` : "";
    const countPart = `${event.current}/${event.total}${unit}`;
    const now = this.nowFn();

    if (!this.isLiveTTY()) {
      const bucket = Math.floor(pct / 20);
      const stageChanged = phase !== this.lastCiStage;
      const bucketAdvanced = bucket > this.lastCiBucket;
      const intervalElapsed = this.lastCiAt === 0 || now - this.lastCiAt >= 5000;
      const completed = pct >= 100 && this.lastCiBucket < 5;
      if (!stageChanged && !bucketAdvanced && !intervalElapsed && !completed) return;

      this.lastCiStage = phase;
      this.lastCiBucket = Math.max(this.lastCiBucket, bucket);
      this.lastCiAt = now;

      const extras = [
        event.fps !== undefined ? `${event.fps.toFixed(1)} fps` : undefined,
        formatClock(event.elapsedMs) ? `elapsed ${formatClock(event.elapsedMs)}` : undefined,
        formatClock(event.remainingMs) ? `eta ${formatClock(event.remainingMs)}` : undefined,
        event.message,
      ].filter((item): item is string => Boolean(item));
      const suffix = extras.length > 0 ? ` | ${extras.join(" | ")}` : "";
      this.stderrWrite(`[${phase.toUpperCase()}] ${pct}% (${countPart})${stripAnsiSequences(suffix)}\n`);
      return;
    }

    const phaseChanged = phase !== this.lastTtyStage;
    if (!phaseChanged && pct < 100 && now - this.lastTtyRenderAt < this.refreshIntervalMs) {
      return;
    }
    this.lastTtyRenderAt = now;
    this.lastTtyStage = phase;

    const unicode = this.hasUnicode();
    const barWidth = Math.max(10, Math.min(24, Math.floor((this.columns() - 32) / 2)));
    const filledCount = Math.round((pct / 100) * barWidth);
    const bar =
      (unicode ? "█" : "#").repeat(filledCount) +
      (unicode ? "░" : "-").repeat(Math.max(0, barWidth - filledCount));
    const phaseTag = this.useColor() ? `\x1b[36m[${phase.toUpperCase()}]\x1b[0m` : `[${phase.toUpperCase()}]`;
    const primaryLine = `${phaseTag} [${bar}] ${String(pct).padStart(3)}% | ${countPart}`;

    const metaParts = [
      event.fps !== undefined ? `${event.fps.toFixed(1)} fps` : undefined,
      formatClock(event.elapsedMs) ? `elapsed ${formatClock(event.elapsedMs)}` : undefined,
      formatClock(event.remainingMs) ? `eta ${formatClock(event.remainingMs)}` : undefined,
      event.message,
    ].filter((item): item is string => Boolean(item));

    if (metaParts.length > 0 && this.columns() >= 56) {
      const metaText = metaParts.join(" | ");
      const secondaryLine = this.useColor() ? `\x1b[90m  ${metaText}\x1b[0m` : `  ${metaText}`;
      this.paintViewport([primaryLine, secondaryLine]);
    } else {
      this.paintViewport([primaryLine]);
    }
  }

  /** Completes and clears any active progress viewport before final output is written. */
  finishProgress(): void {
    this.stopSpinner();
  }

  dispose(): void {
    this.finishProgress();
  }
}
