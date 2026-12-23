import type { Composition, DitherMode, MotionBlurSetting, RenderBitDepth, RenderPrecision } from "../core/types/index.js";
import type { ComponentRegistry } from "../core/define/component-registry.js";
import { renderFrame, type RenderSession } from "../renderer/engine.js";
import type { RenderRuntime } from "../renderer/runtime.js";
import { isVerbose } from "../observability/index.js";
import { copySlotIntoSlot, frameToRgba64Le, readCanvasIntoSlot, writeRgba64LeIntoSlot } from "./frame-format.js";
import { createColorTransform, type ColorSpace } from "../renderer/color/profiles.js";
import type { SharedSlotPool, WorkerSlotView } from "./slot-pool.js";
import { serializeWorkerError, type SerializedWorkerError } from "./worker-errors.js";
import {
  type ResolvedFrameErrorPolicy,
  type FrameFailure,
  frameToBuffer,
  placeholderBuffer,
  extractClipReference,
  colorSpecToString,
  isCircuitBroken,
  formatDiagnostics,
} from "./frame-policy.js";

export interface FrameBatchOutput {
  readonly frames: readonly { index: number; buffer: Buffer; slotIndex?: number; reusable?: boolean }[];
  readonly error?: string;
  readonly failures?: readonly FrameFailure[];
  readonly aborted?: boolean;
  readonly diagnostics?: string;
  readonly serializedError?: SerializedWorkerError;
}

export interface FrameBatchInput {
  readonly composition: Composition;
  readonly seed: number;
  readonly frames: readonly number[];
  readonly policy: ResolvedFrameErrorPolicy;
  readonly maxConsecutiveFailures: number;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly runtime: RenderRuntime;
  readonly session: RenderSession;
  /** Preserve alpha instead of flattening onto the composition background. */
  readonly alpha?: boolean;
  readonly motionBlur?: MotionBlurSetting;
  readonly precision?: RenderPrecision;
  readonly dither?: DitherMode;
  readonly bitDepth?: RenderBitDepth;
  readonly colorTransform?: { readonly from: ColorSpace; readonly to: ColorSpace };
  readonly slotPool?: SharedSlotPool | WorkerSlotView;
  readonly componentRegistry?: ComponentRegistry;
  readonly onFrame?: (frame: { index: number; buffer: Buffer; slotIndex?: number; reusable?: boolean }) => Promise<void> | void;
  readonly isCancelled?: () => boolean;
}

export async function renderFrameBatch(input: FrameBatchInput): Promise<FrameBatchOutput> {
  const { composition, seed, frames, policy, maxConsecutiveFailures, frameWidth, frameHeight, runtime, session, alpha, motionBlur, precision, dither, bitDepth, slotPool, componentRegistry, onFrame } = input;
  const colorTransform =
    bitDepth !== 10 && input.colorTransform && input.colorTransform.from !== input.colorTransform.to
      ? createColorTransform(input.colorTransform.from, input.colorTransform.to)
      : null;
  const pixelScratchLen = frameWidth * frameHeight * 4;
  const results: { index: number; buffer: Buffer; slotIndex?: number; reusable?: boolean }[] = [];
  const failures: FrameFailure[] = [];
  let consecutiveFailures = 0;
  let previousBuffer: Buffer | null = null;
  let previousRenderedFrame: number | null = null;

  for (const frame of frames) {
    if (input.isCancelled?.()) break;
    try {
      const result = await renderFrame(composition, frame, seed, { runtime, session, alpha: alpha === true, motionBlur, precision, dither, bitDepth, componentRegistry });
      if (!slotPool && result.reused && previousBuffer !== null && previousRenderedFrame === frame - 1) {
        const item = { index: frame, buffer: previousBuffer, reusable: true };
        if (onFrame) await onFrame(item);
        else results.push(item);
        previousRenderedFrame = frame;
        consecutiveFailures = 0;
        await new Promise<void>((resolve) => setImmediate(resolve));
        continue;
      }

      if (slotPool) {
        const slotIndex = await slotPool.acquireFree(input.isCancelled);
        if (slotIndex < 0) break;
        const view = slotPool.view(slotIndex);
        if (result.reused && previousBuffer !== null && previousRenderedFrame === frame - 1 && previousBuffer.byteLength === view.byteLength) {
          copySlotIntoSlot(previousBuffer, view);
        } else if (bitDepth === 10) {
          const ditherMode = dither === "off" || dither === "blue-noise" ? dither : "tpdf";
          writeRgba64LeIntoSlot(result.canvas, view, {
            dither: ditherMode,
            seed,
            frame,
            pixelScratch: session.hotBuffers.getNormalizedScratch(pixelScratchLen),
          });
        } else {
          readCanvasIntoSlot(result.canvas, view, alpha === true);
          if (colorTransform) {
            colorTransform.transformBuffer(
              new Uint8ClampedArray(view.buffer, view.byteOffset, view.byteLength),
              { layout: "rgba" },
            );
          }
        }
        slotPool.markFilled(slotIndex);
        const item = { index: frame, buffer: view, slotIndex, reusable: result.reused === true };
        if (onFrame) await onFrame(item);
        else results.push(item);
        if (!result.reused || previousBuffer === null || previousBuffer.byteLength !== view.byteLength) {
          previousBuffer = Buffer.from(view);
        }
      } else {
        const buffer = bitDepth === 10
          ? frameToRgba64Le(result.canvas, {
              dither: dither === "off" || dither === "blue-noise" ? dither : "tpdf",
              seed,
              frame,
              pixelScratch: session.hotBuffers.getNormalizedScratch(pixelScratchLen),
            })
          : frameToBuffer(result.canvas, alpha === true);
        if (colorTransform && bitDepth !== 10) {
          colorTransform.transformBuffer(
            new Uint8ClampedArray(buffer.buffer, buffer.byteOffset, buffer.byteLength),
            { layout: "rgba" },
          );
        }
        const item = { index: frame, buffer, reusable: false };
        if (onFrame) await onFrame(item);
        else results.push(item);
        previousBuffer = buffer;
      }

      previousRenderedFrame = frame;
      consecutiveFailures = 0;
      // Note: yield once per frame so native canvas readback finalizers can run
      await new Promise<void>((resolve) => setImmediate(resolve));
    } catch (error) {
      session.lastFrameSurface = null;
      session.lastFrameSignature = null;
      const failure: FrameFailure = {
        frame,
        timecode: frame / Math.max(1, composition.fps),
        message: error instanceof Error ? error.message : "Unknown error",
        stack: error instanceof Error ? error.stack : undefined,
        clip: extractClipReference(error),
      };
      failures.push(failure);
      consecutiveFailures += 1;
      if (isVerbose()) {
        process.stderr.write(
          JSON.stringify({
            level: "error",
            stage: "frame-render",
            frame,
            timecodeSeconds: failure.timecode,
            clip: failure.clip,
            message: failure.message,
          }) + "\n",
        );
      }

      if (policy === "abort") {
        return {
          frames: results,
          failures,
          aborted: true,
          error: `render aborted on failed frame ${frame}: ${failure.message}`,
          diagnostics: formatDiagnostics(failures, frames.length),
          serializedError: serializeWorkerError(error),
        };
      }

      if (isCircuitBroken(consecutiveFailures, maxConsecutiveFailures)) {
        return {
          frames: results,
          failures,
          aborted: true,
          error: `circuit breaker tripped after ${consecutiveFailures} consecutive failed frame(s): ${failure.message}`,
          diagnostics: formatDiagnostics(failures, frames.length),
          serializedError: serializeWorkerError(error),
        };
      }

      if (policy === "repeat-previous" && previousBuffer) {
        results.push({ index: frame, buffer: previousBuffer });
        continue;
      }

      results.push({
        index: frame,
        buffer: placeholderBuffer(frameWidth, frameHeight, failure.message, colorSpecToString(composition.background), bitDepth),
      });
    }
  }

  return {
    frames: results,
    failures,
    ...(failures.length > 0 ? { diagnostics: formatDiagnostics(failures, frames.length) } : {}),
  };
}
