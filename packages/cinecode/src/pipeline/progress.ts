import { degradationCode, recordDegradation, recordWarning } from "../errors/degradations.js";
import {
  createEma,
  DEFAULT_EMA_ALPHA,
  DEFAULT_PHASE_WEIGHTS,
  DEFAULT_REFRESH_INTERVAL_MS,
  DEFAULT_WINDOW_SIZE,
  formatTime,
  median,
  updateEma,
  type ProgressEvent,
  type ProgressHandler,
  type ProgressReporterOptions,
  type RenderStage,
} from "./progress-types.js";

export {
  formatTime,
  type ProgressEvent,
  type ProgressHandler,
  type ProgressReporterOptions,
  type RenderStage,
};

export class ProgressReporter {
  private readonly totalFrames: number;
  private readonly onProgress?: ProgressHandler;
  private readonly silent: boolean;
  private readonly onWarning?: (message: string, stage: RenderStage) => void;
  private readonly emaAlpha: number;
  private readonly windowSize: number;
  private readonly refreshIntervalMs: number;
  private readonly terminal: boolean;
  private readonly phaseWeights: Readonly<Record<RenderStage, number>>;
  private readonly startTime = Date.now();
  private frameCount = 0;
  private reportedFrameCount = 0;
  private chunkFrameCount = 0;
  private currentStage: RenderStage = "preparing";
  private lastReportTime = 0;
  private lastFrameAt = 0;
  private lastLineLength = 0;
  private readonly frameDurations: number[] = [];
  private readonly renderEma = createEma(DEFAULT_EMA_ALPHA);
  private readonly audioEma = createEma(0.25);
  private readonly encodeEma = createEma(0.25);
  private readonly muxEma = createEma(0.3);
  private cacheHits = 0;
  private cacheLookups = 0;
  private phaseStartedAt = Date.now();
  private instantFps = 0;
  private maxEmittedPercent = 0;

  constructor(options: ProgressReporterOptions) {
    this.totalFrames = options.totalFrames;
    this.onProgress = options.onProgress;
    this.silent = options.silent ?? false;
    this.onWarning = options.onWarning;
    this.emaAlpha = options.emaAlpha ?? DEFAULT_EMA_ALPHA;
    this.windowSize = Math.max(1, options.windowSize ?? DEFAULT_WINDOW_SIZE);
    this.refreshIntervalMs = Math.max(0, options.refreshIntervalMs ?? DEFAULT_REFRESH_INTERVAL_MS);
    this.terminal = options.terminal ?? (!this.silent && process.stderr.isTTY === true && !process.env.NO_COLOR);
    this.phaseWeights = { ...DEFAULT_PHASE_WEIGHTS, ...(options.phaseWeights ?? {}) };
  }

  setStage(stage: RenderStage): void {
    this.completePhase(this.currentStage);
    this.currentStage = stage;
    this.phaseStartedAt = Date.now();
    this.emit({ type: "progress", stage, percent: this.getPercent(), frame: this.frameCount, totalFrames: this.totalFrames, message: `Stage: ${stage}` });
  }

  private completePhase(stage: RenderStage): void {
    if (stage === "done" || stage === "preparing") return;
    const elapsed = Date.now() - this.phaseStartedAt;
    if (stage === "mixing-audio") updateEma(this.audioEma, elapsed, this.emaAlpha);
    if (stage === "encoding") updateEma(this.encodeEma, elapsed, this.emaAlpha);
    if (stage === "multiplexing") updateEma(this.muxEma, elapsed, this.emaAlpha);
  }

  reportFrame(frame: number): void {
    const now = Date.now();
    this.reportedFrameCount = Math.max(this.reportedFrameCount, frame + 1);
    this.frameCount = Math.min(this.totalFrames, Math.max(this.reportedFrameCount, this.chunkFrameCount));
    if (this.lastFrameAt > 0) {
      const duration = now - this.lastFrameAt;
      this.frameDurations.push(duration);
      if (this.frameDurations.length > this.windowSize) this.frameDurations.shift();
      const blended = duration * 0.6 + median(this.frameDurations) * 0.4;
      updateEma(this.renderEma, blended, this.emaAlpha);
      this.instantFps = duration > 0 ? 1000 / duration : 0;
    }
    this.lastFrameAt = now;

    if (now - this.lastReportTime >= this.refreshIntervalMs) {
      this.emitProgress(now);
      this.lastReportTime = now;
    }
  }

  reportCacheStats(hits: number, lookups: number): void {
    this.cacheHits = Math.max(0, hits);
    this.cacheLookups = Math.max(0, lookups);
  }

  getInstantaneousFps(): number {
    return this.instantFps;
  }

  getAverageFps(): number {
    const elapsedSeconds = (Date.now() - this.startTime) / 1000;
    return elapsedSeconds > 0 ? this.frameCount / elapsedSeconds : 0;
  }

  getEmaFrameMs(): number {
    return this.renderEma.value ?? 0;
  }

  estimateRemainingMs(): number {
    const remainingFrames = Math.max(0, this.totalFrames - this.frameCount);
    if (remainingFrames === 0) {
      return this.remainingPhaseMs();
    }
    const perFrame = this.renderEma.value ?? this.averageFrameMs();
    const windowed = median(this.frameDurations);
    const blended = perFrame * 0.7 + (windowed > 0 ? windowed * 0.3 : perFrame * 0.3);
    return Math.round(remainingFrames * Math.max(0, blended) + this.remainingPhaseMs());
  }

  private averageFrameMs(): number {
    const elapsed = Date.now() - this.startTime;
    return this.frameCount > 0 ? elapsed / this.frameCount : 0;
  }

  private remainingPhaseMs(): number {
    let total = 0;
    if (this.currentStage === "rendering" || this.currentStage === "preparing") {
      total += this.audioEma.value ?? 0;
      total += this.encodeEma.value ?? 0;
      total += this.muxEma.value ?? 0;
    }
    if (this.currentStage === "mixing-audio") {
      total += Math.max(0, (this.audioEma.value ?? 0) - (Date.now() - this.phaseStartedAt)) + (this.encodeEma.value ?? 0) + (this.muxEma.value ?? 0);
    }
    if (this.currentStage === "encoding") {
      total += Math.max(0, (this.encodeEma.value ?? 0) - (Date.now() - this.phaseStartedAt)) + (this.muxEma.value ?? 0);
    }
    if (this.currentStage === "multiplexing") {
      total += Math.max(0, (this.muxEma.value ?? 0) - (Date.now() - this.phaseStartedAt));
    }
    return total;
  }

  private emitProgress(now: number): void {
    const elapsedMs = now - this.startTime;
    const remainingMs = this.estimateRemainingMs();
    const averageFps = this.getAverageFps();
    this.emit({
      type: "frame",
      stage: this.currentStage,
      percent: this.getPercent(),
      frame: this.frameCount,
      totalFrames: this.totalFrames,
      fps: Math.round(averageFps * 10) / 10,
      instantaneousFps: Math.round(this.instantFps * 10) / 10,
      elapsedMs,
      remainingMs,
      cacheHitRatio: this.cacheLookups > 0 ? this.cacheHits / this.cacheLookups : undefined,
      memoryBytes: process.memoryUsage().heapUsed,
    });
    if (this.terminal) this.writeTerminalLine(elapsedMs, remainingMs);
  }

  reportStart(): void {
    this.emit({
      type: "start",
      stage: "preparing",
      percent: 0,
      frame: 0,
      totalFrames: this.totalFrames,
      message: "Render started",
    });
  }

  reportChunk(chunkIndex: number, completedCount: number): void {
    this.chunkFrameCount = Math.min(this.totalFrames, this.chunkFrameCount + Math.max(0, completedCount));
    this.frameCount = Math.min(this.totalFrames, Math.max(this.reportedFrameCount, this.chunkFrameCount));
    const now = Date.now();
    const elapsedMs = now - this.startTime;
    const remainingMs = this.estimateRemainingMs();
    this.emit({
      type: "chunk",
      stage: this.currentStage,
      percent: this.getPercent(),
      frame: this.frameCount,
      totalFrames: this.totalFrames,
      elapsedMs,
      remainingMs,
      message: `Completed chunk ${chunkIndex}`,
    });
  }

  reportAudioStart(): void {
    this.setStage("mixing-audio");
    this.emit({ type: "audio-start", stage: "mixing-audio", percent: this.getPercent(), frame: this.frameCount, totalFrames: this.totalFrames });
  }

  reportAudioDone(): void {
    this.completePhase("mixing-audio");
    this.emit({ type: "audio-done", stage: "mixing-audio", percent: this.getPercent(), frame: this.frameCount, totalFrames: this.totalFrames });
  }

  reportEncoding(): void {
    this.setStage("encoding");
    this.emit({ type: "encoding", stage: "encoding", percent: this.getPercent(), frame: this.frameCount, totalFrames: this.totalFrames });
  }

  reportMuxing(): void {
    this.setStage("multiplexing");
    this.emit({ type: "muxing", stage: "multiplexing", percent: this.getPercent(), frame: this.frameCount, totalFrames: this.totalFrames });
  }

  reportDone(outputPath: string, duration: number, fileSize: number, cacheReuse: number): void {
    this.setStage("done");
    const elapsedMs = Date.now() - this.startTime;
    if (this.terminal) this.clearTerminalLine();
    this.emit({
      type: "done",
      stage: "done",
      percent: 100,
      frame: this.totalFrames,
      totalFrames: this.totalFrames,
      elapsedMs,
      remainingMs: 0,
      message: `Output: ${outputPath} (${duration.toFixed(3)}s, ${(fileSize / 1024 / 1024).toFixed(2)}MB, cache reuse: ${cacheReuse.toFixed(1)}%)`,
    });
  }

  reportError(error: Error): void {
    if (this.terminal) this.clearTerminalLine();
    this.emit({ type: "error", stage: this.currentStage, percent: this.getPercent(), frame: this.frameCount, totalFrames: this.totalFrames, message: error.message });
  }

  reportWarning(message: string): void {
    recordWarning({ code: degradationCode(message), message });
    if (this.terminal) this.clearTerminalLine();
    this.emit({ type: "warning", stage: this.currentStage, percent: this.getPercent(), frame: this.frameCount, totalFrames: this.totalFrames, message });
    this.onWarning?.(message, this.currentStage);
  }

  reportDegradation(
    message: string,
    detail: { code: string; what: string; input?: string; instead: string },
  ): void {
    recordDegradation({
      code: String(detail.code),
      what: detail.what,
      reason: message,
      input: detail.input,
      instead: detail.instead,
    });
    this.reportWarning(message);
  }

  formatLine(elapsedMs: number, remainingMs: number): string {
    const percent = this.getPercent();
    const frameLabel = `${Math.min(this.frameCount, this.totalFrames)}/${this.totalFrames}`;
    const instant = Number.isFinite(this.instantFps) ? this.instantFps.toFixed(1) : "0.0";
    const average = this.getAverageFps().toFixed(1);
    const cacheRatio = this.cacheLookups > 0 ? `${Math.round((this.cacheHits / this.cacheLookups) * 100)}%` : "n/a";
    const memoryMb = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(0);
    return `${this.currentStage.padEnd(13)} ${String(percent).padStart(3)}% | frame ${frameLabel} | ${instant} fps now / ${average} fps avg | elapsed ${formatTime(elapsedMs)} | eta ${formatTime(remainingMs)} | cache ${cacheRatio} | heap ${memoryMb}MB`;
  }

  private writeTerminalLine(elapsedMs: number, remainingMs: number): void {
    const line = this.formatLine(elapsedMs, remainingMs);
    const padding = line.length >= this.lastLineLength ? "" : " ".repeat(this.lastLineLength - line.length);
    process.stderr.write(`\r${line}${padding}\x1b[K`);
    this.lastLineLength = line.length;
  }

  private clearTerminalLine(): void {
    if (this.lastLineLength === 0) return;
    process.stderr.write("\r\x1b[K");
    this.lastLineLength = 0;
  }

  private getPercent(): number {
    if (this.totalFrames === 0) return 100;
    const raw = Math.min(100, Math.round((this.frameCount / this.totalFrames) * 100));
    this.maxEmittedPercent = Math.max(this.maxEmittedPercent, raw);
    return this.maxEmittedPercent;
  }

  private emit(event: ProgressEvent): void {
    const rawPercent = event.percent ?? 0;
    const nonRegressing = Math.max(this.maxEmittedPercent, rawPercent);
    this.maxEmittedPercent = nonRegressing;

    const enrichedEvent: ProgressEvent = {
      ...event,
      percent: nonRegressing,
      percentage: nonRegressing,
      completed: event.completed ?? (event.frame !== undefined ? Math.min(event.frame, this.totalFrames) : this.frameCount),
      total: event.total ?? (event.totalFrames !== undefined ? event.totalFrames : this.totalFrames),
      fps: event.fps,
      elapsed: event.elapsed ?? event.elapsedMs,
      remaining: event.remaining ?? event.remainingMs,
      cacheHits: event.cacheHits ?? this.cacheHits,
    };

    if (this.onProgress) this.onProgress(enrichedEvent);
  }

  getStats(): { elapsedMs: number; frameCount: number; avgFps: number; emaFrameMs: number; etaMs: number } {
    return {
      elapsedMs: Date.now() - this.startTime,
      frameCount: this.frameCount,
      avgFps: this.getAverageFps(),
      emaFrameMs: this.getEmaFrameMs(),
      etaMs: this.estimateRemainingMs(),
    };
  }

  getPhaseWeights(): Readonly<Record<RenderStage, number>> {
    return this.phaseWeights;
  }
}

export function createProgressReporter(options: ProgressReporterOptions): ProgressReporter {
  return new ProgressReporter(options);
}
