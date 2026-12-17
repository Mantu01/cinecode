import type {
  AudioVisualizerClip,
  CanvasClip,
  CelClip,
  GradientMeshClip,
  NoiseClip,
  SceneClip,
  VisualClip,
} from "../../core/types/index.js";
import { compositionConversion } from "../../core/time/index.js";
import { computeClipSpan } from "../../core/validation/timeline.js";
import { celItemToVisualClip, resolveCelSequenceItem } from "../cel-sequence.js";
import { ZERO_MARGIN } from "./types.js";
import type { Bounds, BoundsContext, ContentBox } from "./types.js";

function frame(context: BoundsContext): Bounds {
  return { x: 0, y: 0, width: context.width, height: context.height };
}

function sized(
  clip: { width?: number; height?: number },
  context: BoundsContext,
): ContentBox {
  const bounds =
    clip.width !== undefined && clip.height !== undefined
      ? { x: 0, y: 0, width: clip.width, height: clip.height }
      : frame(context);
  return {
    bounds,
    anchorWidth: bounds.width,
    anchorHeight: bounds.height,
    drawWidth: bounds.width,
    drawHeight: bounds.height,
    margin: ZERO_MARGIN,
  };
}

export function measureNoiseClip(clip: NoiseClip, context: BoundsContext): ContentBox {
  return sized(clip, context);
}

export function measureAudioVisualizerClip(
  clip: AudioVisualizerClip,
  context: BoundsContext,
): ContentBox {
  return sized(clip, context);
}

export function measureGradientMeshClip(
  clip: GradientMeshClip,
  context: BoundsContext,
): ContentBox {
  return sized(clip, context);
}

export function measureCanvasClip(
  clip: CanvasClip,
  context: BoundsContext,
): ContentBox {
  return sized(clip, context);
}

/** A scene only has known bounds when it declares its own canvas size. */
export function measureSceneClip(clip: SceneClip): ContentBox | null {
  if (clip.width === undefined || clip.height === undefined) return null;
  const bounds = { x: 0, y: 0, width: clip.width, height: clip.height };
  return {
    bounds,
    anchorWidth: clip.width,
    anchorHeight: clip.height,
    drawWidth: clip.width,
    drawHeight: clip.height,
    margin: ZERO_MARGIN,
  };
}

/** Measures the currently active cel frame in local space, returning `null` if unknown. */
export function measureCelClip(
  clip: CelClip,
  context: BoundsContext,
  measureLocalFn: (c: VisualClip, ctx: BoundsContext) => ContentBox | null,
): ContentBox | null {
  if (clip.muted === true) return { bounds: { x: 0, y: 0, width: 0, height: 0 }, anchorWidth: 0, anchorHeight: 0, drawWidth: 0, drawHeight: 0, margin: ZERO_MARGIN };
  const conversion = context.composition ? compositionConversion(context.composition) : null;
  const span = conversion ? computeClipSpan(clip, conversion) : null;
  const localFrame = context.frame !== undefined && span ? context.frame - span.startFrames : 0;
  const activeItem = resolveCelSequenceItem(clip, localFrame);
  if (!activeItem) {
    return clip.width !== undefined && clip.height !== undefined ? sized(clip, context) : null;
  }
  const inner = celItemToVisualClip(activeItem, clip);
  const measured = measureLocalFn(inner, {
    ...context,
    frame: localFrame,
    time: conversion ? localFrame / conversion.fpsFloat : context.time,
  });
  if (measured) return measured;
  return clip.width !== undefined && clip.height !== undefined ? sized(clip, context) : null;
}

/** Subtitle placement is computed against the full frame at draw time. */
export function measureSubtitleClip(context: BoundsContext): ContentBox {
  const bounds = frame(context);
  return {
    bounds,
    anchorWidth: bounds.width,
    anchorHeight: bounds.height,
    drawWidth: bounds.width,
    drawHeight: bounds.height,
    margin: ZERO_MARGIN,
  };
}
