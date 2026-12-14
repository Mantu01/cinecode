import type { KeyframeTrack } from "../core/types/index.js";
import { createConversion, timeInputToFrames } from "../core/time/convert.js";
import { quantizeFrame, timeQuantizeOptionsOf } from "../core/time-quantize.js";
import { calculateSourceFrame, type CompositionInfo, type ConformParams } from "../media/conform.js";
import type { MediaMetadata } from "../media/cache.js";

export interface ClipTimingLike {
  readonly start?: number | string;
  readonly end?: number | string;
  readonly duration?: number | string;
  readonly startFrames?: number;
}

export interface ClipMediaPropsLike {
  readonly trimStart?: number | string;
  readonly trimEnd?: number | string;
  readonly speed?: number;
  readonly reverse?: boolean;
  readonly timeRemap?: KeyframeTrack<number>;
  readonly timeStep?: number;
  readonly holdFrames?: number;
  readonly timeScale?: number;
  readonly loop?: boolean | "pingpong";
  readonly muted?: boolean;
}

export function resolveClipStartFrames(clip: Pick<ClipTimingLike, "start" | "startFrames">, fps: number): number {
  if (typeof clip.startFrames === "number") return Math.max(0, clip.startFrames);
  if (clip.start === undefined) return 0;
  return Math.max(0, timeInputToFrames(clip.start, createConversion(fps)));
}

export function resolveClipWindowFrames(
  clip: ClipTimingLike,
  fps: number,
): { readonly startFrames: number; readonly endFrames?: number } {
  const conversion = createConversion(fps);
  const startFrames = resolveClipStartFrames(clip, fps);
  if (clip.end !== undefined) {
    return { startFrames, endFrames: Math.max(startFrames, timeInputToFrames(clip.end, conversion)) };
  }
  if (clip.duration !== undefined) {
    return { startFrames, endFrames: startFrames + Math.max(0, timeInputToFrames(clip.duration, conversion)) };
  }
  return { startFrames, endFrames: undefined };
}

function parseSecondsInput(value: number | string | undefined): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return parseFloat(value);
  return NaN;
}

export function buildClipConformParams(mediaProps: ClipMediaPropsLike): ConformParams {
  const trimStart = parseSecondsInput(mediaProps.trimStart);
  const trimEnd = parseSecondsInput(mediaProps.trimEnd);
  return {
    trim:
      !isNaN(trimStart) || !isNaN(trimEnd)
        ? { trimStart: isNaN(trimStart) ? 0 : trimStart, trimEnd: isNaN(trimEnd) ? 0 : trimEnd }
        : undefined,
    speed:
      mediaProps.speed !== undefined || mediaProps.reverse !== undefined
        ? { speed: mediaProps.speed ?? 1, reverse: mediaProps.reverse ?? false }
        : undefined,
    ...(mediaProps.timeRemap !== undefined ? { timeRemap: mediaProps.timeRemap } : {}),
    ...(mediaProps.timeStep !== undefined ? { timeStep: mediaProps.timeStep } : {}),
    ...(mediaProps.holdFrames !== undefined ? { holdFrames: mediaProps.holdFrames } : {}),
    ...(mediaProps.timeScale !== undefined ? { timeScale: mediaProps.timeScale } : {}),
    ...(mediaProps.loop !== undefined ? { loop: mediaProps.loop } : {}),
  };
}

export function maxSourceFrameOfMetadata(metadata: MediaMetadata): number {
  const fps = metadata.fps > 0 ? metadata.fps : 30;
  return Math.max(0, Math.floor(metadata.duration * fps) - 1);
}

export function computeClipSourceFrame(
  compositionFrame: number,
  startFrames: number,
  metadata: MediaMetadata,
  composition: CompositionInfo,
  conformParams: ConformParams,
): number {
  const rawLocal = Math.max(0, compositionFrame - startFrames);
  const clipLocalFrame = quantizeFrame(rawLocal, timeQuantizeOptionsOf(conformParams)) ?? rawLocal;
  return Math.min(
    maxSourceFrameOfMetadata(metadata),
    calculateSourceFrame(clipLocalFrame, metadata, composition, conformParams),
  );
}
