import type {
  AudioClip,
  Clip,
  ComponentClip,
  GroupClip,
  ImageClip,
  SceneClip,
  ShapeClip,
  ShapeType,
  SolidClip,
  SoundClip,
  TextClip,
  VideoClip,
  VideoEditOptions,
} from "../types/clips.js";
import type { AudioLikeProps, MediaProps, TimeRange, VisualProps } from "../types/clips.js";
import type { ColorValue, FitMode, Point, Shadow, Stroke } from "../types/visual.js";
import type { Timeline } from "../types/tracks.js";
import type { ComponentDef } from "../define/definitions.js";
import type { ComponentRegistry } from "../define/component-registry.js";
import { resolveComponentDef } from "../define/component-expand.js";
import { COMMON_VISUAL_KEYS, validateClipOptions, type WithVisual } from "./validate.js";

export * from "./advanced.js";

const VIDEO_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS,
  "fit",
  "crop",
  "roundedCorners",
  "width",
  "height",
  "preprocess",
  "from",
  "to",
  "trimStart",
  "trimEnd",
  "speed",
  "reverse",
  "loop",
  "volume",
  "color",
];

const IMAGE_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS,
  "fit",
  "crop",
  "flipped",
  "roundedCorners",
  "width",
  "height",
  "color",
];

const TEXT_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS,
  "fontFamily",
  "fontWeight",
  "fontStyle",
  "lineHeight",
  "letterSpacing",
  "align",
  "lang",
  "maxWidth",
  "autoFit",
  "fill",
  "stroke",
  "shadow",
  "characterAccess",
  "wordAccess",
  "lineAccess",
  "color",
  "width",
  "height",
];

const SHAPE_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS,
  "width",
  "height",
  "radius",
  "points",
  "path",
  "d",
  "morphKeyframes",
  "fill",
  "stroke",
  "shadow",
  "closed",
  "color",
];

const SOLID_KEYS: readonly string[] = [...COMMON_VISUAL_KEYS, "width", "height"];
const ADJUSTMENT_KEYS: readonly string[] = [...COMMON_VISUAL_KEYS, "width", "height", "scope"];
const GROUP_KEYS: readonly string[] = [...COMMON_VISUAL_KEYS, "children", "compositing", "skeleton", "pose"];
const SCENE_KEYS: readonly string[] = [...COMMON_VISUAL_KEYS, "width", "height", "timeline"];
const COMPONENT_KEYS: readonly string[] = [...COMMON_VISUAL_KEYS, "timeline", "compositing", "mirrorX", "views"];

const AUDIO_KEYS: readonly string[] = [
  "start", "end", "duration", "name", "volume", "gain", "pan", "fadeIn", "fadeOut",
  "trimStart", "trimEnd", "sidechainFrom", "busId", "timeRemap", "position3d", "reverse", "loop", "muted", "speed", "extra",
];

const SOUND_KEYS: readonly string[] = [
  "start", "end", "duration", "name", "volume", "gain", "pan", "fadeIn", "fadeOut",
  "busId", "timeRemap", "loop", "muted", "speed", "params",
];

export interface VideoOptions extends WithVisual, MediaProps {
  readonly fit?: FitMode;
  readonly crop?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly roundedCorners?: number;
  readonly width?: number;
  readonly height?: number;
  readonly preprocess?: VideoEditOptions;
}

export interface ImageOptions extends WithVisual {
  readonly fit?: FitMode;
  readonly crop?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly flipped?: boolean;
  readonly roundedCorners?: number;
  readonly width?: number;
  readonly height?: number;
}

export interface TextOptions extends WithVisual {
  readonly fontFamily?: string;
  readonly fontWeight?: number | string;
  readonly fontStyle?: string;
  readonly lineHeight?: number;
  readonly letterSpacing?: number;
  readonly align?: "left" | "center" | "right";
  readonly lang?: string;
  readonly maxWidth?: number;
  readonly autoFit?: boolean;
  readonly fill?: ColorValue;
  readonly stroke?: Stroke;
  readonly shadow?: Shadow;
  readonly characterAccess?: boolean;
  readonly wordAccess?: boolean;
  readonly lineAccess?: boolean;
}

export interface ShapeOptions extends WithVisual {
  readonly width?: number;
  readonly height?: number;
  readonly radius?: number;
  readonly points?: readonly Point[];
  readonly path?: ShapeClip["path"];
  readonly d?: string;
  readonly morphKeyframes?: ShapeClip["morphKeyframes"];
  readonly fill?: ColorValue;
  readonly stroke?: Stroke;
  readonly shadow?: Shadow;
  readonly closed?: boolean;
}

export interface SolidOptions extends WithVisual {
  readonly width?: number;
  readonly height?: number;
}

export interface GroupOptions extends WithVisual {
  readonly children?: readonly Clip[];
  readonly compositing?: "passthrough" | "isolated";
}

export interface AudioOptions extends TimeRange, AudioLikeProps {
  readonly name?: string;
  readonly extra?: Record<string, unknown>;
}

export interface SoundOptions extends TimeRange, AudioLikeProps {
  readonly name?: string;
  readonly params?: Record<string, unknown>;
}

export function video(src: string, options: VideoOptions = {}): VideoClip {
  validateClipOptions(options as Record<string, unknown>, VIDEO_KEYS, "video");
  return { type: "video", src, ...options };
}

export function image(src: string, options: ImageOptions = {}): ImageClip {
  validateClipOptions(options as Record<string, unknown>, IMAGE_KEYS, "image");
  return { type: "image", src, ...options };
}

export function text(content: string, fontSize: number, options: TextOptions = {}): TextClip {
  validateClipOptions(options as Record<string, unknown>, TEXT_KEYS, "text");
  return { type: "text", content, fontSize, ...options };
}

export function shape(shapeType: ShapeType, options: ShapeOptions = {}): ShapeClip {
  validateClipOptions(options as Record<string, unknown>, SHAPE_KEYS, "shape");
  return { type: "shape", shapeType, ...options };
}

export function solid(color: ColorValue, options: SolidOptions = {}): SolidClip {
  validateClipOptions(options as Record<string, unknown>, SOLID_KEYS, "solid");
  return { type: "solid", color, ...options };
}

export function adjustment(
  options: VisualProps & { readonly width?: number; readonly height?: number; readonly scope?: "below" | "folder" } = {},
): import("../types/index.js").AdjustmentClip {
  validateClipOptions(options as Record<string, unknown>, ADJUSTMENT_KEYS, "adjustment");
  return { type: "adjustment", ...options };
}

export function group(children: readonly Clip[], options: GroupOptions = {}): GroupClip {
  validateClipOptions(options as Record<string, unknown>, GROUP_KEYS, "group");
  return { type: "group", children, ...options };
}

export function scene(ref: string, props?: Record<string, unknown>, options: Omit<VisualProps, "name"> & { readonly width?: number; readonly height?: number; readonly timeline?: Timeline } = {}): SceneClip {
  validateClipOptions(options as Record<string, unknown>, SCENE_KEYS, "scene");
  return { type: "scene", ref, props, ...options };
}

export function component(
  refOrDef: string | ComponentDef<Record<string, unknown>>,
  props?: Record<string, unknown>,
  options: Omit<VisualProps, "name"> & {
    readonly timeline?: Timeline;
    readonly compositing?: "passthrough" | "isolated";
    readonly mirrorX?: boolean;
    readonly registry?: ComponentRegistry;
  } = {},
): ComponentClip {
  const { registry, ...cleanOptions } = options;
  validateClipOptions(cleanOptions as Record<string, unknown>, COMPONENT_KEYS, "component");
  if (typeof refOrDef === "object" && refOrDef !== null && refOrDef.kind === "component") {
    const timeline = cleanOptions.timeline ?? refOrDef.build(props ?? {});
    return {
      ...(refOrDef.compositing !== undefined ? { compositing: refOrDef.compositing } : {}),
      ...(refOrDef.timeStep !== undefined ? { timeStep: refOrDef.timeStep } : {}),
      ...(refOrDef.holdFrames !== undefined ? { holdFrames: refOrDef.holdFrames } : {}),
      ...(refOrDef.timeScale !== undefined ? { timeScale: refOrDef.timeScale } : {}),
      type: "component",
      ref: refOrDef.name,
      props,
      timeline,
      ...cleanOptions,
    };
  }
  const ref = String(refOrDef);
  const def = resolveComponentDef(ref, registry);
  const timeline = cleanOptions.timeline ?? def?.build(props ?? {});
  return {
    ...(def?.compositing !== undefined ? { compositing: def.compositing } : {}),
    ...(def?.timeStep !== undefined ? { timeStep: def.timeStep } : {}),
    ...(def?.holdFrames !== undefined ? { holdFrames: def.holdFrames } : {}),
    ...(def?.timeScale !== undefined ? { timeScale: def.timeScale } : {}),
    type: "component",
    ref,
    props,
    ...(timeline ? { timeline } : {}),
    ...cleanOptions,
  };
}

export function audio(src: string, options: AudioOptions = {}): AudioClip {
  validateClipOptions(options as Record<string, unknown>, AUDIO_KEYS, "audio");
  return { type: "audio", src, ...options };
}

export function sound(ref: string, options: SoundOptions = {}): SoundClip {
  validateClipOptions(options as Record<string, unknown>, SOUND_KEYS, "sound");
  return { type: "sound", ref, ...options };
}

export function media(name: string): string {
  return name;
}
