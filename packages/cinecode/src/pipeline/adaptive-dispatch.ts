import { AdaptiveConcurrencyTuner } from "./scheduler.js";

export interface AdaptiveDispatchOptions {
  readonly initialConcurrency: number;
  readonly memoryBudgetMb?: number;
  readonly totalBudgetBytes: number;
  readonly targetFrameMs?: number;
}

/** Coordinates hysteresis worker tuning with live process RSS pressure throttling. */
export class AdaptiveDispatchController {
  private readonly tuner: AdaptiveConcurrencyTuner;
  private readonly baselineRss: number;
  private readonly budgetBytes: number;
  private readonly maxWorkers: number;

  constructor(options: AdaptiveDispatchOptions) {
    this.maxWorkers = Math.max(1, options.initialConcurrency);
    this.tuner = new AdaptiveConcurrencyTuner({
      initialWorkers: this.maxWorkers,
      minWorkers: 1,
      maxWorkers: this.maxWorkers,
      targetFrameMs: options.targetFrameMs ?? 33.3,
    });
    this.baselineRss = process.memoryUsage().rss;
    this.budgetBytes =
      options.memoryBudgetMb !== undefined && options.memoryBudgetMb > 0
        ? options.memoryBudgetMb * 1024 * 1024
        : options.totalBudgetBytes;
  }

  recordChunkTiming(durationMs: number, frameCount: number): number {
    if (frameCount <= 0 || durationMs < 0) return this.tuner.currentWorkers;
    return this.tuner.recordFrameTime(durationMs / frameCount);
  }

  allowedConcurrency(rssBytes: number = process.memoryUsage().rss): number {
    const rssGrowth = Math.max(0, rssBytes - this.baselineRss);
    let limit = this.tuner.currentWorkers;
    if (this.budgetBytes > 0) {
      const ratio = rssGrowth / this.budgetBytes;
      if (ratio >= 0.95) {
        limit = 1;
      } else if (ratio >= 0.8) {
        limit = Math.max(1, Math.min(limit, Math.ceil(this.maxWorkers * 0.5)));
      }
    }
    return Math.max(1, Math.min(this.maxWorkers, limit));
  }
}
