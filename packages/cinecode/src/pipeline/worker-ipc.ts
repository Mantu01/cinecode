import type { Worker } from "node:worker_threads";
import type { Composition, DitherMode, FontEntry, MotionBlurSetting, RenderBitDepth, RenderPrecision } from "../core/types/index.js";
import type { ExtensionDescriptor } from "../plugin/descriptor.js";
import type { ColorSpace } from "../renderer/color/profiles.js";
import type { RenderRuntime } from "../renderer/runtime.js";
import type { FrameChunk } from "./chunk-identity.js";
import { frameTransfer } from "./frame-format.js";
import type { FrameErrorPolicy, FrameFailure, ResolvedFrameErrorPolicy } from "./frame-policy.js";
import type { SlotPoolDescriptor } from "./slot-pool.js";
import type { SerializedWorkerError } from "./worker-errors.js";
import type {
  ActiveWorker,
  WorkerManagerOptions,
  WorkerPoolStats,
  WorkerResult,
  WorkerStartupMeasurement,
  WorkerThroughputMeasurement,
} from "./worker-types.js";

export interface WorkerStartup {
  compositionJson: string;
  seed: number;
  cacheDir: string;
  errorPolicy?: FrameErrorPolicy;
  maxConsecutiveFailures?: number;
  frameWidth?: number;
  frameHeight?: number;
  alpha?: boolean;
  motionBlur?: MotionBlurSetting;
  precision?: RenderPrecision;
  dither?: DitherMode;
  bitDepth?: RenderBitDepth;
  colorTransform?: { readonly from: ColorSpace; readonly to: ColorSpace };
  fonts?: readonly FontEntry[];
  projectRoot?: string;
  mediaDir?: string;
  crashOnFrame?: number;
  plugins?: readonly {
    readonly name: string;
    readonly source?: string;
    readonly options?: Readonly<Record<string, unknown>>;
  }[];
  binaries?: {
    readonly ffmpegPath?: string;
    readonly ffprobePath?: string;
  };
  extensions?: ExtensionDescriptor;
  verbose?: boolean;
  deterministic?: boolean;
  slotPool?: SlotPoolDescriptor;
}

export interface ChunkInput {
  frames: readonly number[];
  chunkId?: string;
}

export interface WorkerOutput {
  frames: readonly { index: number; buffer: Buffer; slotIndex?: number }[];
  error?: string;
  failures?: readonly FrameFailure[];
  aborted?: boolean;
  diagnostics?: string;
  serializedError?: SerializedWorkerError;
  cacheHits?: number;
}

export interface TransportFrame {
  readonly index: number;
  readonly pixels: Uint8Array;
}

export interface InitMessage {
  readonly type: "init";
  readonly payload: WorkerStartup;
}

export interface ResetMessage {
  readonly type: "reset";
}

export interface ShutdownMessage {
  readonly type: "shutdown";
}

export type WorkerMessage = ChunkInput | InitMessage | ResetMessage | ShutdownMessage | { type: "cache-response" };

export interface WorkerState {
  readonly composition: Composition;
  readonly seed: number;
  readonly cacheDir: string;
  readonly policy: ResolvedFrameErrorPolicy;
  readonly maxConsecutiveFailures: number;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly runtime: RenderRuntime;
  readonly alpha: boolean;
  readonly motionBlur?: MotionBlurSetting;
  readonly precision?: RenderPrecision;
  readonly dither?: DitherMode;
  readonly bitDepth?: RenderBitDepth;
  readonly colorTransform?: { readonly from: ColorSpace; readonly to: ColorSpace };
  readonly crashOnFrame?: number;
  readonly deterministic?: boolean;
}

export function buildChunkDonePayload(output: WorkerOutput, chunkId?: string): Record<string, unknown> {
  return {
    type: "chunk-done",
    chunkId,
    frames: output.frames.map((f) => ({ index: f.index, slotIndex: f.slotIndex })),
    error: output.error,
    failures: output.failures,
    aborted: output.aborted,
    diagnostics: output.diagnostics,
    serializedError: output.serializedError,
    cacheHits: output.cacheHits,
  };
}

export function packWorkerTransferFrames(output: WorkerOutput): {
  readonly message: Record<string, unknown>;
  readonly transfer: ArrayBuffer[];
} {
  const frames: TransportFrame[] = [];
  const transfer: ArrayBuffer[] = [];
  const moved = new Set<ArrayBuffer>();
  for (const frame of output.frames) {
    // Note: repeat-previous reuses one buffer; duplicate buffers must be cloned
    const buffer = moved.has(frame.buffer.buffer as ArrayBuffer) ? Buffer.from(frame.buffer) : frame.buffer;
    const sent = frameTransfer(buffer);
    moved.add(sent.transfer);
    frames.push({ index: frame.index, pixels: sent.view });
    transfer.push(sent.transfer);
  }
  return { message: { ...output, frames }, transfer };
}

export function buildWorkerPayloadBase(options: WorkerManagerOptions, compositionJson: string) {
  return {
    compositionJson,
    seed: options.seed,
    cacheDir: options.cacheDir,
    errorPolicy: options.errorPolicy ?? "placeholder",
    alpha: options.alpha === true,
    motionBlur: options.motionBlur,
    precision: options.precision,
    dither: options.dither,
    colorTransform: options.colorTransform,
    fonts: options.fonts,
    crashOnFrame: options.crashOnFrame,
    plugins: options.plugins,
    extensions: options.extensions,
    binaries: options.binaries,
    verbose: options.verbose === true,
    deterministic: options.deterministic === true,
  };
}

export function formatWorkerPoolStats(input: {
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
  readonly peakActiveWorkers: number;
}): WorkerPoolStats {
  return {
    ...input,
    activeWorkerCount: input.chunksInFlight,
  };
}

export function summarizeWorkerStartup(
  workerCount: number,
  startupMs: number,
  startupTimes: readonly number[],
): WorkerStartupMeasurement {
  return {
    workers: workerCount,
    startupMs,
    perWorkerMs: startupTimes.length === 0 ? 0 : Math.round(startupTimes.reduce((sum, ms) => sum + ms, 0) / startupTimes.length),
  };
}

export function summarizeWorkerThroughput(renderedFrames: number, renderDurationMs: number): WorkerThroughputMeasurement {
  const seconds = renderDurationMs / 1000;
  const fps = seconds > 0 ? renderedFrames / seconds : 0;
  return {
    frames: renderedFrames,
    durationMs: renderDurationMs,
    fps: Math.round(fps * 10) / 10,
  };
}

export function createActiveWorkerRecord(
  worker: Worker,
  chunk: FrameChunk,
  estimatedBytes: number,
  resolve: (result: WorkerResult) => void,
  reject: (error: Error) => void,
  onChunk?: (result: WorkerResult) => Promise<void> | void,
): ActiveWorker {
  let internalResolve!: (result: WorkerResult) => void;
  let internalReject!: (error: Error) => void;
  const promise = new Promise<WorkerResult>((res, rej) => {
    internalResolve = res;
    internalReject = rej;
  });
  promise.catch(() => undefined);
  return {
    worker,
    promise,
    resolve,
    reject,
    onChunk,
    identity: chunk.identity,
    chunkIndex: chunk.identity.chunkIndex,
    estimatedBytes,
    collectedSlots: [],
    internalResolve,
    internalReject,
  };
}
