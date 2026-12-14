import type {
  AudioVisualizerClip,
  Camera2DClip,
  CanvasClip,
  CelClip,
  ChromaKeyClip,
  Model3dClip,
  MultiCameraClip,
  NoiseClip,
  ParticleClip,
  SubtitleClip,
  SvgClip,
  TtsClip,
  VisualProps,
} from "../types/clips.js";
import { COMMON_VISUAL_KEYS, validateClipOptions } from "./factories-validation.js";

const MODEL3D_KEYS: readonly string[] = [...COMMON_VISUAL_KEYS, "width", "height", "camera", "lighting", "materialOverrides", "animation", "scene3d", "backend"];
const MULTI_CAMERA_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS, "src", "cameras", "switches", "defaultCameraId", "width", "height", "background",
  "lighting", "materialOverrides", "animation", "wipeDirection",
];
const SVG_KEYS: readonly string[] = [...COMMON_VISUAL_KEYS, "src", "content", "width", "height", "fit", "color"];
const PARTICLE_KEYS: readonly string[] = [...COMMON_VISUAL_KEYS, "params", "seed", "width", "height"];
const NOISE_KEYS: readonly string[] = [...COMMON_VISUAL_KEYS, "params", "width", "height"];
const VISUALIZER_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS,
  "trackRef", "vizType", "barCount", "barWidth", "barGap", "frequencyScale", "smoothing", "fill", "mirror", "width", "height",
  "track", "audioSrc", "layout", "bars", "gap", "minDb", "maxDb", "color", "gradient",
];
const CHROMA_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS, "keyColor", "similarity", "spillSuppress", "softness", "fit", "crop", "width", "height",
  "color", "smoothness", "spill",
];
const SUBTITLE_KEYS: readonly string[] = [...COMMON_VISUAL_KEYS, "src", "text", "style", "position", "customY", "charReveal"];
const TTS_KEYS: readonly string[] = [
  "start", "end", "duration", "name", "voice", "speed", "pitch", "language", "engine",
  "volume", "pan", "muted", "loop", "reverse", "fadeIn", "fadeOut", "trimStart", "trimEnd", "sidechainFrom", "position3d",
];
const CANVAS_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS, "id", "width", "height", "seed", "draw", "module", "exportName", "params",
];
const CEL_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS, "frames", "cues", "playMode", "index", "width", "height",
];
const CAMERA2D_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS, "zoom", "anchor", "pivot", "follow", "followDamping", "followOffset", "dof", "shake", "priority",
];

export interface Model3dOptions extends VisualProps {
  readonly width?: number;
  readonly height?: number;
  readonly camera?: Model3dClip["camera"];
  readonly lighting?: Model3dClip["lighting"];
  readonly materialOverrides?: Model3dClip["materialOverrides"];
  readonly animation?: Model3dClip["animation"];
  readonly scene3d?: unknown;
  readonly backend?: "auto" | "software" | "webgl";
}

export function model3d(src: string, options: Model3dOptions = {}): Model3dClip {
  validateClipOptions(options as Record<string, unknown>, MODEL3D_KEYS, "model3d");
  return { type: "model3d", src, ...options };
}

export function multiCameraClip(props: Omit<MultiCameraClip, "type">): MultiCameraClip {
  validateClipOptions(props as unknown as Record<string, unknown>, MULTI_CAMERA_KEYS, "multiCamera");
  return { type: "multiCamera", ...props };
}

export function svgClip(props: Partial<SvgClip> & { src?: string; content?: string } = {}): SvgClip {
  validateClipOptions(props as Record<string, unknown>, SVG_KEYS, "svg");
  return { type: "svg", ...props };
}

export function particleClip(params: ParticleClip["params"], overrides: Partial<ParticleClip> = {}): ParticleClip {
  validateClipOptions(overrides as Record<string, unknown>, PARTICLE_KEYS, "particle");
  return { type: "particle", params, ...overrides };
}

export function noiseClip(params: NoiseClip["params"], overrides: Partial<NoiseClip> = {}): NoiseClip {
  validateClipOptions(overrides as Record<string, unknown>, NOISE_KEYS, "noise");
  return { type: "noise", params, ...overrides };
}

export function audioVisualizerClip(props: Omit<AudioVisualizerClip, "type">): AudioVisualizerClip {
  validateClipOptions(props as Record<string, unknown>, VISUALIZER_KEYS, "audioVisualizer");
  return { type: "audioVisualizer", ...props };
}

export function chromaKeyClip(src: string, props: Omit<ChromaKeyClip, "type" | "src"> = {}): ChromaKeyClip {
  validateClipOptions(props as Record<string, unknown>, CHROMA_KEYS, "chromakey");
  return { type: "chromakey", src, ...props };
}

export function subtitleClip(src: string, props: Omit<SubtitleClip, "type" | "src"> = {}): SubtitleClip {
  validateClipOptions(props as Record<string, unknown>, SUBTITLE_KEYS, "subtitle");
  return {
    type: "subtitle",
    ...(src.length > 0 ? { src } : {}),
    ...props,
  };
}

export function ttsClip(text: string, props: Omit<TtsClip, "type" | "text"> = {}): TtsClip {
  validateClipOptions(props as Record<string, unknown>, TTS_KEYS, "tts");
  return { type: "tts", text, ...props };
}

/** Creates a procedural 2D Canvas clip. */
export function canvasClip(props: Omit<CanvasClip, "type">): CanvasClip {
  validateClipOptions(props as Record<string, unknown>, CANVAS_KEYS, "canvas");
  return { type: "canvas", ...props };
}

/** Creates an indexed drawing-swap cel sequence clip. */
export function celClip(props: Omit<CelClip, "type">): CelClip {
  validateClipOptions(props as Record<string, unknown>, CEL_KEYS, "cel");
  return { type: "cel", ...props };
}

/** Creates a 2D scene camera clip driving parallax-scaled pan, zoom, rotation, and shake. */
export function camera2d(props: Omit<Camera2DClip, "type"> = {}): Camera2DClip {
  validateClipOptions(props as Record<string, unknown>, CAMERA2D_KEYS, "camera2d");
  return { type: "camera2d", ...props };
}
