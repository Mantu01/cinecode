import type { Canvas } from "@napi-rs/canvas";
import type { Composition, DitherMode, MotionBlurSetting, RenderBitDepth, RenderPrecision, VisualClip } from "../core/types/index.js";
import type { ComponentRegistry } from "../core/define/component-registry.js";
import type { Rgba, Gradient } from "./color/index.js";
import type { FrameConversion } from "../core/time/index.js";
import type { RenderRuntime } from "./runtime.js";
import type { RenderSession } from "./session.js";
import type { FrameProfilerCollector, FrameRenderProfile } from "./profiler.js";

export interface RenderCacheFlags {
  readonly boundedLayers: boolean;
  readonly staticLayers: boolean;
  readonly frameReuse: boolean;
}

export interface RenderContext {
  readonly composition: Composition;
  readonly conversion: FrameConversion;
  readonly frame: number;
  readonly time: number;
  readonly seed: number;
  readonly width: number;
  readonly height: number;
  readonly background: string | Rgba | Gradient;
  /** Paint the composition background so non-alpha outputs are fully opaque. */
  readonly flatten: boolean;
  readonly runtime?: RenderRuntime;
  readonly session: RenderSession;
  readonly planner?: "direct" | "legacy";
  readonly explainPlan?: boolean;
  readonly resolutionScale?: number;
  readonly cache?: Partial<RenderCacheFlags>;
  readonly motionBlur?: MotionBlurSetting;
  readonly previewMode?: boolean;
  readonly precision?: RenderPrecision;
  readonly dither?: DitherMode;
  readonly bitDepth?: RenderBitDepth;
  readonly profiler?: FrameProfilerCollector;
  readonly componentRegistry?: ComponentRegistry;
  readonly rootDir?: string;
  readonly mediaDir?: string;
  readonly skipValidation?: boolean;
}

export interface RenderResult {
  readonly canvas: Canvas;
  readonly frame: number;
  readonly time: number;
  readonly reused?: boolean;
  readonly profile?: FrameRenderProfile;
}

export interface RenderFrameOptions {
  readonly resolutionScale?: number;
  readonly runtime?: RenderRuntime;
  readonly session?: RenderSession;
  /** Preserve transparency instead of flattening onto the composition background. */
  readonly alpha?: boolean;
  readonly planner?: "direct" | "legacy";
  readonly explainPlan?: boolean;
  readonly cache?: Partial<RenderCacheFlags>;
  readonly motionBlur?: MotionBlurSetting;
  readonly previewMode?: boolean;
  readonly precision?: RenderPrecision;
  readonly dither?: DitherMode;
  readonly bitDepth?: RenderBitDepth;
  readonly profiler?: FrameProfilerCollector;
  readonly componentRegistry?: ComponentRegistry;
  readonly rootDir?: string;
  readonly mediaDir?: string;
  readonly skipValidation?: boolean;
}

export interface VideoFrameRef {
  readonly src: string;
  readonly sourceFrame: number;
}

export interface ClipVisualInput {
  readonly clipCanvas: Canvas;
  readonly clip: VisualClip;
  readonly context: RenderContext;
  readonly underlying: Canvas | null;
}

export interface ClipSpanInterval {
  readonly clip: VisualClip;
  readonly startFrames: number;
  readonly endFrames: number;
}

export interface TrackSpanIndex {
  readonly trackIndex: number;
  readonly spans: readonly ClipSpanInterval[];
  readonly cap: number;
  readonly treeMaxEnd: Float64Array;
}

export interface CompositionIndex {
  readonly totalFrames: number;
  readonly trackByClip: Map<VisualClip, number>;
  readonly trackSpans: readonly TrackSpanIndex[];
  readonly allVisualClips: readonly VisualClip[];
  lastFrame?: number;
  lastClips?: VisualClip[];
}

export const EMPTY_CLIPS: VisualClip[] = [];

export const UNBOUNDED_CLIP_TYPES = new Set([
  "particle",
  "noise",
  "audioVisualizer",
  "model3d",
  "multiCamera",
  "meshwarp",
  "text3d",
  "gradient-mesh",
  "svg",
  "group",
  "scene",
  "component",
  "canvas",
  "camera2d",
]);

export const REJECTED_CLIP_TYPES = [] as const;

export const SUPPORTED_VISUAL_CLIP_TYPES = [
  "solid",
  "shape",
  "text",
  "image",
  "video",
  "group",
  "scene",
  "component",
  "model3d",
  "multiCamera",
  "svg",
  "particle",
  "noise",
  "audioVisualizer",
  "chromakey",
  "subtitle",
  "gradient-mesh",
  "meshwarp",
  "text3d",
  "adjustment",
  "canvas",
  "cel",
  "camera2d",
] as const;

export type ResolutionScale = 1 | 0.5 | 0.25 | 0.1;

export type QualityLevel = "full" | "half" | "quarter" | "thumbnail";

/** Supported preview scales. Rendering always happens at full layout size. */
export const QUALITY_SCALES: Readonly<Record<QualityLevel, ResolutionScale>> = {
  full: 1,
  half: 0.5,
  quarter: 0.25,
  thumbnail: 0.1,
};

export function qualityFromScale(scale: number): QualityLevel {
  if (scale >= 0.9) return "full";
  if (scale >= 0.45) return "half";
  if (scale >= 0.2) return "quarter";
  return "thumbnail";
}

/** Snaps to one of the documented scales; all layout stays resolution-independent. */
export function clampResolutionScale(scale: number): ResolutionScale {
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  if (scale >= 0.9) return 1;
  if (scale >= 0.45) return 0.5;
  if (scale >= 0.2) return 0.25;
  return 0.1;
}
