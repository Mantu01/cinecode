import os from "node:os";
import { createError, ErrorCode } from "../errors/index.js";
import { estimateFrameBytes, formatBytes } from "./memory.js";
import {
  computeSkiaThreadBudget,
  detectCoreCount,
  readCgroupMemoryLimit,
  resolveEncoderThreads,
  scheduleResources,
  type EncoderBackendKind,
} from "./scheduler.js";

export interface CachePartitionSizes {
  readonly frames: number;
  readonly images: number;
  readonly text: number;
  readonly media: number;
}

export interface ResourcePlan {
  readonly totalBudget: number;
  readonly rawFrameBytes: number;
  readonly frameBytes: number;
  readonly workerCount: number;
  readonly encoderThreads: number;
  readonly skiaThreads: number;
  readonly chunkSize: number;
  readonly inProcess: boolean;
  readonly queueDepth: number;
  readonly previewShare: number;
  readonly partitions: CachePartitionSizes;
  readonly source: "config" | "available-memory";
  readonly summary: string;
}

export interface ResourcePlanInput {
  readonly width: number;
  readonly height: number;
  readonly frameCount?: number;
  readonly concurrency?: number | "auto";
  readonly chunkSize?: number;
  readonly memoryBudgetMb?: number;
  readonly availableMemoryBytes?: number;
  readonly cpuCount?: number;
  readonly backend?: EncoderBackendKind;
  readonly bitDepth?: 8 | 10;
}

const DEFAULT_MEMORY_BUDGET_CAP = 2 * 1024 * 1024 * 1024;
const MIN_MEMORY_BUDGET = 64 * 1024 * 1024;
export const MIN_FRAMES_PER_CHUNK = 8;
export const IN_PROCESS_FRAME_LIMIT = 8;
export const MIN_CHUNK_SIZE = 1;
/** Hard ceiling on one chunk's raw frame bytes: ~4 frames at 1080p, 1 at 4K. */
export const CHUNK_BYTES_CAP = 32 * 1024 * 1024;

export function availableCores(fallback = 4): number {
  return detectCoreCount(fallback);
}

function getAvailableMemory(): number {
  const cgroupLimit = readCgroupMemoryLimit();
  const pMem = (process as { availableMemory?: () => number }).availableMemory;
  let hostAvail = os.freemem();
  if (typeof pMem === "function") {
    try {
      hostAvail = pMem();
    // Note: handled: best-effort operation; failure is non-fatal
    } catch {
      // Note: Fall through to OS freemem
    }
  }
  return cgroupLimit !== undefined ? Math.min(hostAvail, cgroupLimit) : hostAvail;
}

/** Computes single resource plan driving workers, chunk size, queue and cache partitions. */
export function createResourcePlan(input: ResourcePlanInput): ResourcePlan {
  const width = Math.max(1, Math.floor(input.width));
  const height = Math.max(1, Math.floor(input.height));
  const rawFrameBytes = estimateFrameBytes(width, height, input.bitDepth ?? 8);
  // 25% encoder overhead over raw RGBA
  const frameBytes = Math.ceil(rawFrameBytes * 1.25);

  let totalBudget: number;
  let source: "config" | "available-memory";

  if (input.memoryBudgetMb !== undefined && input.memoryBudgetMb > 0) {
    totalBudget = Math.floor(input.memoryBudgetMb * 1024 * 1024);
    source = "config";
  } else {
    const avail = input.availableMemoryBytes ?? getAvailableMemory();
    const fraction = Math.floor(avail * 0.25);
    totalBudget = Math.min(DEFAULT_MEMORY_BUDGET_CAP, Math.max(MIN_MEMORY_BUDGET, fraction));
    source = "available-memory";
  }

  // Refuse if single frame cannot fit total budget
  if (frameBytes > totalBudget) {
    const neededMb = Math.ceil((frameBytes * 2) / (1024 * 1024));
    throw createError(
      ErrorCode.CC7005,
      {
        reason: `Single frame ${width}x${height} requires ${formatBytes(frameBytes)} (including 25% encoder overhead) which exceeds total memory budget of ${formatBytes(totalBudget)}`,
      },
      {
        fixHint: `Increase memory budget with --memory-budget ${neededMb}MB or reduce resolution.`,
      },
    );
  }

  const frameCount = input.frameCount !== undefined ? Math.max(0, Math.floor(input.frameCount)) : undefined;
  const cpus = Math.max(1, input.cpuCount ?? availableCores());
  const explicitConcurrency = typeof input.concurrency === "number" ? input.concurrency : null;
  if (explicitConcurrency !== null && (explicitConcurrency < 1 || explicitConcurrency > cpus * 2)) {
    throw createError(ErrorCode.CC1012, {
      reason: `concurrency ${explicitConcurrency} is outside the supported range 1..${cpus * 2} (cores * 2)`,
    });
  }

  const inProcess = frameCount !== undefined && frameCount > 0 && frameCount <= IN_PROCESS_FRAME_LIMIT;
  const encoderThreads = resolveEncoderThreads(cpus, input.backend ?? "software");
  const schedule = scheduleResources({
    cores: cpus,
    memoryBudgetBytes: Math.floor(totalBudget * 0.5),
    perWorkerPeakBytes: frameBytes * 2,
    backend: input.backend ?? "software",
    concurrency: explicitConcurrency ?? "auto",
  });
  const workersByFrames =
    frameCount !== undefined && frameCount > 0
      ? Math.ceil(frameCount / MIN_FRAMES_PER_CHUNK)
      : cpus;

  const workerCount = inProcess
    ? 0
    : Math.max(1, Math.min(schedule.workers, cpus, workersByFrames));

  // Chunk size: byte cap first, then the rule that workerCount * chunkSize * frameBytes fits ~25% of budget
  const maxFramesByBytes = Math.max(1, Math.floor(CHUNK_BYTES_CAP / rawFrameBytes));
  const maxChunkFrames = Math.max(1, Math.floor((totalBudget * 0.25) / (frameBytes * Math.max(1, workerCount))));
  const configuredChunkSize = typeof input.chunkSize === "number" && input.chunkSize > 0 ? input.chunkSize : maxFramesByBytes;
  let chunkSize: number;
  if (inProcess) {
    chunkSize = Math.max(1, Math.min(configuredChunkSize, frameCount ?? 1, maxFramesByBytes));
  } else if (frameCount !== undefined && frameCount > 0) {
    const perWorker = Math.ceil(frameCount / workerCount);
    const upper = Math.max(1, Math.min(maxFramesByBytes, frameCount, maxChunkFrames));
    chunkSize = Math.min(upper, Math.max(MIN_CHUNK_SIZE, Math.min(configuredChunkSize, perWorker)));
  } else {
    chunkSize = Math.max(1, Math.min(configuredChunkSize, maxChunkFrames, maxFramesByBytes));
  }
  if (!inProcess && workerCount > 0 && chunkSize > 1) {
    const maxBudgetSlotFrames = Math.max(workerCount, Math.floor((totalBudget * 0.5) / rawFrameBytes));
    if (chunkSize * workerCount > maxBudgetSlotFrames) {
      chunkSize = Math.max(1, Math.min(chunkSize, Math.floor(maxBudgetSlotFrames / workerCount)));
    }
  }

  // Encoder queue depth
  const queueDepth = Math.max(2, Math.floor((totalBudget * 0.2) / frameBytes));

  // Preview share (15% of total budget)
  const previewShare = Math.floor(totalBudget * 0.15);

  // Cache partitions share remaining memory
  const usedForPipeline = workerCount * chunkSize * frameBytes + queueDepth * frameBytes + previewShare;
  const cacheBudget = Math.max(1024 * 1024, totalBudget - usedForPipeline);

  const partitions: CachePartitionSizes = {
    frames: Math.floor(cacheBudget * 0.5),
    images: Math.floor(cacheBudget * 0.25),
    media: Math.floor(cacheBudget * 0.15),
    text: Math.floor(cacheBudget * 0.1),
  };

  const skiaThreads = computeSkiaThreadBudget(cpus, workerCount, encoderThreads);
  const pool = inProcess ? "in-process" : `${workerCount} workers`;
  const summary = `${formatBytes(totalBudget)} total (${formatBytes(frameBytes)}/frame, ${pool}, skia ${skiaThreads}t, enc ${encoderThreads}t, chunk ${chunkSize}, ${queueDepth} frames max queued, ${source})`;

  return {
    totalBudget,
    rawFrameBytes,
    frameBytes,
    workerCount,
    encoderThreads,
    skiaThreads,
    chunkSize,
    inProcess,
    queueDepth,
    previewShare,
    partitions,
    source,
    summary,
  };
}
