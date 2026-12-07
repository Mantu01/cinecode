import os from "node:os";

export type EncoderBackendKind = "software" | "hardware";

export interface ScheduleInput {
  readonly cores?: number;
  readonly memoryBudgetBytes: number;
  readonly perWorkerPeakBytes: number;
  readonly backend?: EncoderBackendKind;
  readonly concurrency?: number | "auto";
}

export interface ScheduleDecision {
  readonly cores: number;
  readonly encoderThreads: number;
  readonly workers: number;
  readonly maxWorkersByMemory: number;
}

export function detectCoreCount(fallback = 4): number {
  if (typeof os.availableParallelism === "function") {
    return Math.max(1, os.availableParallelism());
  }
  return Math.max(1, os.cpus()?.length || fallback);
}

/** Software encoders use clamp(round(cores * 0.35), 2, 8); hardware uses 1-2. */
export function resolveEncoderThreads(cores: number, backend: EncoderBackendKind = "software"): number {
  const safeCores = Math.max(1, Math.floor(cores));
  if (backend === "hardware") {
    return safeCores >= 8 ? 2 : 1;
  }
  return Math.max(2, Math.min(8, Math.round(safeCores * 0.35)));
}

export function scheduleResources(input: ScheduleInput): ScheduleDecision {
  const cores = Math.max(1, Math.floor(input.cores ?? detectCoreCount()));
  const encoderThreads = resolveEncoderThreads(cores, input.backend ?? "software");
  const perWorker = Math.max(1, Math.floor(input.perWorkerPeakBytes));
  const maxWorkersByMemory = Math.max(1, Math.floor(input.memoryBudgetBytes / perWorker));
  const coreWorkers = Math.max(1, cores - encoderThreads);
  const workers =
    typeof input.concurrency === "number" && input.concurrency > 0
      ? Math.max(1, Math.min(Math.floor(input.concurrency), maxWorkersByMemory))
      : Math.max(1, Math.min(coreWorkers, maxWorkersByMemory));

  return {
    cores,
    encoderThreads,
    workers,
    maxWorkersByMemory,
  };
}

export interface HysteresisTunerOptions {
  readonly initialWorkers: number;
  readonly minWorkers?: number;
  readonly maxWorkers: number;
  readonly targetFrameMs?: number;
  readonly hysteresisRatio?: number;
  readonly minSamplesBeforeSwitch?: number;
}

export class AdaptiveConcurrencyTuner {
  private workers: number;
  private readonly minWorkers: number;
  private readonly maxWorkers: number;
  private readonly highMs: number;
  private readonly lowMs: number;
  private readonly minSamples: number;
  private smoothedMs: number | null = null;
  private streak = 0;
  private pendingDirection: -1 | 0 | 1 = 0;

  constructor(options: HysteresisTunerOptions) {
    this.minWorkers = Math.max(1, options.minWorkers ?? 1);
    this.maxWorkers = Math.max(this.minWorkers, options.maxWorkers);
    this.workers = Math.max(this.minWorkers, Math.min(this.maxWorkers, options.initialWorkers));
    const target = Math.max(1, options.targetFrameMs ?? 33.3);
    const ratio = Math.max(0.05, Math.min(0.5, options.hysteresisRatio ?? 0.2));
    this.highMs = target * (1 + ratio);
    this.lowMs = target * (1 - ratio);
    this.minSamples = Math.max(1, options.minSamplesBeforeSwitch ?? 4);
  }

  get currentWorkers(): number {
    return this.workers;
  }

  get smoothedFrameMs(): number | null {
    return this.smoothedMs;
  }

  recordFrameTime(frameMs: number): number {
    this.smoothedMs = this.smoothedMs === null ? frameMs : this.smoothedMs * 0.75 + frameMs * 0.25;
    const dir: -1 | 0 | 1 =
      this.smoothedMs > this.highMs ? -1 : this.smoothedMs < this.lowMs ? 1 : 0;

    if (dir === 0 || dir !== this.pendingDirection) {
      this.pendingDirection = dir;
      this.streak = dir === 0 ? 0 : 1;
      return this.workers;
    }

    this.streak += 1;
    if (this.streak >= this.minSamples) {
      const next = Math.max(this.minWorkers, Math.min(this.maxWorkers, this.workers + dir));
      this.workers = next;
      this.streak = 0;
      this.pendingDirection = 0;
    }
    return this.workers;
  }
}
