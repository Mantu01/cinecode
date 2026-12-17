import { existsSync, readFileSync } from "node:fs";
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
  readonly skiaThreads: number;
  readonly workers: number;
  readonly maxWorkersByMemory: number;
}

/** Reads Linux cgroup v2/v1 CPU quota limit (returns undefined if unconstrained or non-Linux). */
export function readCgroupCpuLimit(): number | undefined {
  if (process.platform !== "linux") return undefined;
  try {
    if (existsSync("/sys/fs/cgroup/cpu.max")) {
      const [quotaStr, periodStr] = readFileSync("/sys/fs/cgroup/cpu.max", "utf8").trim().split(/\s+/);
      if (quotaStr && quotaStr !== "max" && periodStr) {
        const quota = Number(quotaStr);
        const period = Number(periodStr);
        if (quota > 0 && period > 0) return Math.max(1, Math.ceil(quota / period));
      }
    } else if (existsSync("/sys/fs/cgroup/cpu/cpu.cfs_quota_us") && existsSync("/sys/fs/cgroup/cpu/cpu.cfs_period_us")) {
      const quota = Number(readFileSync("/sys/fs/cgroup/cpu/cpu.cfs_quota_us", "utf8").trim());
      const period = Number(readFileSync("/sys/fs/cgroup/cpu/cpu.cfs_period_us", "utf8").trim());
      if (quota > 0 && period > 0) return Math.max(1, Math.ceil(quota / period));
    }
  } catch { // Note: handled: cgroup limits are optional on uncontained hosts
  }
  return undefined;
}

/** Reads Linux cgroup v2/v1 memory ceiling in bytes (returns undefined if unconstrained). */
export function readCgroupMemoryLimit(): number | undefined {
  if (process.platform !== "linux") return undefined;
  try {
    for (const candidate of ["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"]) {
      if (!existsSync(candidate)) continue;
      const raw = readFileSync(candidate, "utf8").trim();
      if (raw === "max") continue;
      const val = Number(raw);
      if (Number.isFinite(val) && val > 0 && val < 1e15) return Math.floor(val);
    }
  } catch { // Note: handled: cgroup limits are optional on uncontained hosts
  }
  return undefined;
}

export function detectCoreCount(fallback = 4): number {
  const host = typeof os.availableParallelism === "function"
    ? Math.max(1, os.availableParallelism())
    : Math.max(1, os.cpus()?.length || fallback);
  const cgroup = readCgroupCpuLimit();
  return cgroup !== undefined ? Math.max(1, Math.min(host, cgroup)) : host;
}

/** Budgets Skia/libuv threads per worker so active workers + encoder stay within detected cores. */
export function computeSkiaThreadBudget(cores: number, workers: number, encoderThreads: number): number {
  const remaining = Math.max(1, cores - Math.max(0, encoderThreads));
  const activeWorkers = Math.max(1, workers);
  return Math.max(1, Math.floor(remaining / activeWorkers));
}

/** Software encoders use 1 thread on 1-2 cores, else clamp(round(cores * 0.35), 1, 8); hardware uses 1-2. */
export function resolveEncoderThreads(cores: number, backend: EncoderBackendKind = "software"): number {
  const safeCores = Math.max(1, Math.floor(cores));
  if (backend === "hardware") {
    return safeCores >= 8 ? 2 : 1;
  }
  return Math.max(1, Math.min(8, safeCores <= 2 ? 1 : Math.round(safeCores * 0.35)));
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
  const skiaThreads = computeSkiaThreadBudget(cores, workers, encoderThreads);

  return {
    cores,
    encoderThreads,
    skiaThreads,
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
