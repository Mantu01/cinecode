import { createConversion, timeInputToFrames } from "../core/time/convert.js";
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
  const clipLocalFrame = Math.max(0, compositionFrame - startFrames);
  return Math.min(
    maxSourceFrameOfMetadata(metadata),
    calculateSourceFrame(clipLocalFrame, metadata, composition, conformParams),
  );
}
