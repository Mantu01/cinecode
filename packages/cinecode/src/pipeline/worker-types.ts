import type { Worker } from "node:worker_threads";
import type { Composition, FontEntry } from "../core/types/index.js";
import type { ComponentRegistry } from "../core/define/component-registry.js";
import type { ColorSpace } from "../renderer/color/profiles.js";
import type { ByteBudget } from "./memory.js";
import type { CacheProvider, BatchCacheProvider } from "./cache-channel.js";
import type { FrameErrorPolicy, FrameFailure } from "./frame-worker.js";
import type { ChunkIdentity, FrameChunkShape } from "./chunk-plan.js";
export type { ChunkIdentity };
export type FrameChunk = FrameChunkShape;
import type { ExtensionDescriptor } from "../plugin/descriptor.js";
import type { SerializedWorkerError } from "./worker-errors.js";

export interface WorkerStartupMeasurement {
  readonly workers: number;
  readonly startupMs: number;
  readonly perWorkerMs: number;
}

export interface WorkerThroughputMeasurement {
  readonly frames: number;
  readonly durationMs: number;
  readonly fps: number;
}

export interface PluginWorkerBootstrap {
  readonly name: string;
  readonly source?: string;
  readonly options?: Readonly<Record<string, unknown>>;
}

export interface WorkerManagerOptions {
  readonly concurrency: number;
  readonly composition: Composition;
  readonly seed: number;
  readonly cacheDir: string;
  readonly budget?: ByteBudget;
  readonly maxChunkBytes?: number;
  readonly chunkSize?: number;
  readonly maxActiveWorkers?: () => number;
  readonly mediaCache?: import("../media/cache.js").MediaCache | null;
  readonly onMemoryWarning?: (usageBytes: number, budgetBytes: number) => void;
  readonly errorPolicy?: FrameErrorPolicy;
  readonly alpha?: boolean;
  readonly motionBlur?: import("../core/types/index.js").MotionBlurSetting;
  readonly precision?: import("../core/types/index.js").RenderPrecision;
  readonly dither?: import("../core/types/index.js").DitherMode;
  readonly bitDepth?: import("../core/types/index.js").RenderBitDepth;
  readonly colorTransform?: { readonly from: ColorSpace; readonly to: ColorSpace };
  readonly cacheProvider?: CacheProvider;
  readonly batchCacheProvider?: BatchCacheProvider;
  readonly fonts?: readonly FontEntry[];
  readonly projectRoot?: string;
  readonly mediaDir?: string;
  readonly crashOnFrame?: number;
  readonly plugins?: readonly PluginWorkerBootstrap[];
  readonly extensions?: ExtensionDescriptor;
  readonly binaries?: { readonly ffmpegPath?: string; readonly ffprobePath?: string };
  readonly verbose?: boolean;
  readonly deterministic?: boolean;
  readonly componentRegistry?: ComponentRegistry;
}

export interface WorkerResult {
  readonly identity: ChunkIdentity;
  readonly chunkIndex: number;
  readonly frames: readonly { readonly index: number; readonly buffer: Buffer; readonly slotIndex?: number }[];
  readonly error?: string;
  readonly failures?: readonly FrameFailure[];
  readonly aborted?: boolean;
  readonly diagnostics?: string;
  readonly serializedError?: SerializedWorkerError;
}

export interface ActiveWorker {
  readonly worker: Worker;
  readonly promise: Promise<WorkerResult>;
  readonly resolve: (result: WorkerResult) => void;
  readonly reject: (error: Error) => void;
  readonly onChunk?: (result: WorkerResult) => Promise<void> | void;
  readonly identity: ChunkIdentity;
  readonly chunkIndex: number;
  readonly estimatedBytes: number;
  readonly collectedSlots: { index: number; slotIndex: number; buffer: Buffer }[];
  readonly internalResolve: (result: WorkerResult) => void;
  readonly internalReject: (error: Error) => void;
}

export interface QueuedChunk {
  readonly chunk: FrameChunk;
  readonly resolve: (result: WorkerResult) => void;
  readonly reject: (error: Error) => void;
  readonly onChunk?: (result: WorkerResult) => Promise<void> | void;
  readonly onBeforeChunk?: (chunk: FrameChunk) => Promise<void> | void;
}

export interface TransportOutput extends Omit<WorkerResult, "frames" | "identity"> {
  readonly type?: string;
  readonly chunkId?: string;
  readonly index?: number;
  readonly slotIndex?: number;
  readonly frames: readonly (
    | { readonly index: number; readonly buffer: Buffer }
    | { readonly index: number; readonly pixels: ArrayBufferView }
    | { readonly index: number; readonly slotIndex: number }
  )[];
}

export interface FrameManager {
  processChunks(
    chunks: readonly FrameChunk[],
    onChunk?: (result: WorkerResult) => Promise<void> | void,
    onBeforeChunk?: (chunk: FrameChunk) => Promise<void> | void,
  ): Promise<WorkerResult[]>;
  releaseChunk(target: ChunkIdentity | string | number): void;
  isTerminated(): boolean;
  getStartupMeasurement(): WorkerStartupMeasurement;
  getThroughput(): WorkerThroughputMeasurement;
  getStats(): WorkerPoolStats;
  terminate(): Promise<void>;
}

export interface WorkerPoolStats {
  readonly chunksInFlight: number;
  readonly reservedBytes: number;
  readonly peakReservedBytes: number;
  readonly budgetBytes: number;
  readonly transferredFrames: number;
  readonly renderedFrames: number;
  readonly startupMs: number;
  readonly renderDurationMs: number;
  readonly cacheHits: number;
  readonly failures: number;
  readonly activeWorkerCount: number;
  readonly peakActiveWorkers: number;
}
