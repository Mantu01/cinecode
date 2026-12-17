import type { Clip } from "../types/clips.js";
import type { FrameConversion } from "../time/convert.js";
import { timeInputToFrames } from "../time/convert.js";

export { normalizeSource, scanDeterminism } from "./determinism-scan.js";

export const CLIP_TYPES = new Set([
  "video",
  "image",
  "text",
  "shape",
  "solid",
  "group",
  "scene",
  "component",
  "audio",
  "sound",
  "tts",
  "model3d",
  "svg",
  "particle",
  "noise",
  "audioVisualizer",
  "chromakey",
  "subtitle",
  "gradient-mesh",
  "meshwarp",
  "text3d",
  "multiCamera",
  "adjustment",
  "canvas",
  "cel",
  "camera2d",
]);

export interface ClipSpan {
  readonly clip: Clip;
  readonly startFrames: number;
  readonly rawStartFrames?: number;
  readonly endFrames: number;
  readonly declared: boolean;
}

export function computeClipSpan(clip: Clip, conversion: FrameConversion): ClipSpan {
  const rawStart = clip.start === undefined ? 0 : timeInputToFrames(clip.start, conversion);
  const startFrames = Math.max(0, rawStart);
  let endFrames: number;
  if (clip.duration !== undefined) {
    endFrames = startFrames + timeInputToFrames(clip.duration, conversion);
  } else if (clip.end !== undefined) {
    endFrames = timeInputToFrames(clip.end, conversion);
  } else {
    endFrames = startFrames + 1;
  }
  const declared = endFrames <= startFrames;
  if (declared) {
    endFrames = startFrames + 1;
  }
  return { clip, startFrames, rawStartFrames: rawStart, endFrames, declared };
}
