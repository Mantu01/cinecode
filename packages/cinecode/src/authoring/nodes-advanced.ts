import type { CanvasDrawContext } from "../core/types/index.js";
import type { ComponentDef } from "../core/define/definitions.js";
import { resolveComponentDef } from "../core/define/component-expand.js";
import { createError, ErrorCode } from "../errors/index.js";
import { assertKnownKeys, resolveMediaSrc, wrapNode } from "./chain.js";
import { COMMON_KEYS } from "./nodes-containers.js";
import type { ChainableNode, MediaInput } from "./types.js";

const CANVAS_KEYS = [...COMMON_KEYS, "width", "height", "seed", "draw", "module", "exportName", "params"] as const;
const MODEL3D_KEYS = [...COMMON_KEYS, "width", "height", "camera", "lighting", "materialOverrides", "animation", "scene3d", "backend"] as const;
const MULTI_CAM_KEYS = [
  ...COMMON_KEYS, "cameras", "switches", "defaultCameraId", "width", "height", "background",
  "lighting", "materialOverrides", "animation", "wipeDirection",
] as const;
const TEXT3D_KEYS = [
  ...COMMON_KEYS, "fontFamily", "fontWeight", "fontStyle", "fontSize", "extrusionDepth", "bevel",
  "bevelDepth", "frontColor", "sideColor", "backColor", "rotationY", "rotationX", "width", "height",
] as const;
const SVG_KEYS = [...COMMON_KEYS, "src", "content", "width", "height"] as const;
const PARTICLE_KEYS = [...COMMON_KEYS, "seed", "width", "height"] as const;
const NOISE_KEYS = [...COMMON_KEYS, "width", "height"] as const;
const AUDIO_VIZ_KEYS = [
  ...COMMON_KEYS, "vizType", "barCount", "barWidth", "barGap", "frequencyScale", "smoothing", "fill", "mirror", "width", "height",
] as const;
const DATA_VIZ_KEYS = [...COMMON_KEYS, "chartType", "xAxisLabel", "yAxisLabel", "colors", "showValues", "animDuration"] as const;
const GRADIENT_MESH_KEYS = [...COMMON_KEYS, "gridCols", "gridRows", "anchors", "width", "height"] as const;
const MESH_WARP_KEYS = [...COMMON_KEYS, "cols", "rows", "warpPoints", "animated", "width", "height"] as const;
const STICKER_KEYS = [...COMMON_KEYS, "size", "font"] as const;
const CHROMAKEY_KEYS = [...COMMON_KEYS, "keyColor", "similarity", "spillSuppress", "softness", "fit", "width", "height"] as const;
const SOUND_KEYS = [...COMMON_KEYS, "volume", "pan", "muted", "speed", "fadeIn", "fadeOut", "params"] as const;
const TTS_KEYS = [...COMMON_KEYS, "voice", "speed", "pitch", "language", "engine", "volume", "pan", "muted"] as const;

export interface CanvasBuilderOptions extends Record<string, unknown> {
  readonly id?: string;
  readonly width?: number | string;
  readonly height?: number | string;
  readonly seed?: number;
  readonly draw?: (context: CanvasDrawContext) => void | Promise<void>;
  readonly module?: string;
  readonly exportName?: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

/** First-class procedural 2D Canvas builder (`canvas(drawFn, opts)` or `canvas({ draw, ... })`). */
export function canvas(
  drawOrOptions: ((context: CanvasDrawContext) => void | Promise<void>) | CanvasBuilderOptions,
  options: Omit<CanvasBuilderOptions, "draw"> = {},
): ChainableNode {
  const merged: Record<string, unknown> =
    typeof drawOrOptions === "function" ? { ...options, draw: drawOrOptions } : { ...drawOrOptions, ...options };
  assertKnownKeys(merged, CANVAS_KEYS, "canvas");
  if (merged.draw !== undefined && typeof merged.draw !== "function") {
    throw createError(ErrorCode.CC1012, { reason: "canvas() 'draw' option must be a function" });
  }
  return wrapNode({ type: "canvas", ...merged } as never);
}

/** Renders a 3D model (`.glb` / `.gltf` / `.obj`) or procedural Scene3dDescriptor clip. */
export function model3d(srcOrScene: MediaInput | Record<string, unknown>, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, MODEL3D_KEYS, "model3d");
  if (
    typeof srcOrScene === "object" &&
    srcOrScene !== null &&
    "meshes" in srcOrScene &&
    "nodes" in srcOrScene
  ) {
    return wrapNode({ type: "model3d", src: "procedural://scene3d", scene3d: srcOrScene, ...options } as never);
  }
  return wrapNode({ type: "model3d", src: resolveMediaSrc(srcOrScene as MediaInput), ...options } as never);
}

/** Multi-camera 3D scene clip with scripted camera cuts, dissolves, and wipes. */
export function multiCamera(src: MediaInput, options: Record<string, unknown>): ChainableNode {
  assertKnownKeys(options, MULTI_CAM_KEYS, "multiCamera");
  return wrapNode({ type: "multiCamera", src: resolveMediaSrc(src), ...options } as never);
}

/** Extruded 3D text clip. */
export function text3d(content: string, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, TEXT3D_KEYS, "text3d");
  return wrapNode({ type: "text3d", content, text: content, fontSize: 64, ...options } as never);
}

/** Vector SVG asset or inline XML clip. */
export function svg(
  srcOrOptions: MediaInput | ({ readonly src?: MediaInput; readonly content?: string } & Record<string, unknown>),
  options: Record<string, unknown> = {},
): ChainableNode {
  if (typeof srcOrOptions === "string" || ("kind" in srcOrOptions && "path" in srcOrOptions)) {
    assertKnownKeys(options, SVG_KEYS, "svg");
    return wrapNode({ type: "svg", src: resolveMediaSrc(srcOrOptions as MediaInput), ...options } as never);
  }
  const merged = { ...srcOrOptions, ...options } as Record<string, unknown>;
  assertKnownKeys(merged, SVG_KEYS, "svg");
  const normalizedSrc =
    merged.src !== undefined ? resolveMediaSrc(merged.src as MediaInput) : undefined;
  return wrapNode({
    type: "svg",
    ...merged,
    ...(normalizedSrc !== undefined ? { src: normalizedSrc } : {}),
  } as never);
}

/** Deterministic procedural particle emitter clip. */
export function particle(params: Record<string, unknown>, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, PARTICLE_KEYS, "particle");
  return wrapNode({ type: "particle", params, ...options } as never);
}

/** Procedural 2D/3D coherent noise field clip. */
export function noise(params: Record<string, unknown>, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, NOISE_KEYS, "noise");
  return wrapNode({ type: "noise", params, ...options } as never);
}

/** Reactive audio spectrum / waveform visualizer clip. */
export function audioVisualizer(trackRef: string, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, AUDIO_VIZ_KEYS, "audioVisualizer");
  return wrapNode({ type: "audioVisualizer", trackRef, vizType: "bars", ...options } as never);
}

/** Animated chart / data visualization clip. */
export function dataViz(
  data: readonly number[] | ReadonlyArray<{ readonly label: string; readonly value: number }>,
  options: Record<string, unknown> = {},
): ChainableNode {
  assertKnownKeys(options, DATA_VIZ_KEYS, "dataViz");
  return wrapNode({ type: "dataViz", data, chartType: "bar", ...options } as never);
}

/** Multi-point color mesh gradient clip. */
export function gradientMesh(options: {
  readonly gridCols: number;
  readonly gridRows: number;
  readonly anchors: ReadonlyArray<{ readonly x: number; readonly y: number; readonly color: string }>;
} & Record<string, unknown>): ChainableNode {
  assertKnownKeys(options, GRADIENT_MESH_KEYS, "gradientMesh");
  return wrapNode({ type: "gradient-mesh", ...options } as never);
}

/** Deformable bilinear grid warp clip over media source. */
export function meshWarp(src: MediaInput, options: Record<string, unknown>): ChainableNode {
  assertKnownKeys(options, MESH_WARP_KEYS, "meshWarp");
  return wrapNode({ type: "meshwarp", src: resolveMediaSrc(src), ...options } as never);
}

/** Emoji / glyph sticker clip. */
export function sticker(emoji: string, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, STICKER_KEYS, "sticker");
  return wrapNode({ type: "sticker", emoji, size: 64, ...options } as never);
}

/** Green/blue-screen chroma-keyed media clip. */
export function chromakey(src: MediaInput, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, CHROMAKEY_KEYS, "chromakey");
  return wrapNode({ type: "chromakey", src: resolveMediaSrc(src), ...options } as never);
}

/** Synthesized procedural sound effect reference clip. */
export function sound(ref: string, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, SOUND_KEYS, "sound");
  return wrapNode({ type: "sound", ref, ...options } as never);
}

/** Text-to-speech synthesized audio clip. */
export function tts(content: string, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, TTS_KEYS, "tts");
  return wrapNode({ type: "tts", text: content, ...options } as never);
}

/** Declarative reusable component clip backed by `defineComponent`. */
export function component<P = Record<string, unknown>>(
  refOrDef: string | ComponentDef<P>,
  props?: P,
  options: Record<string, unknown> = {},
): ChainableNode {
  assertKnownKeys(options, COMMON_KEYS, "component");
  const resolvedProps = (props ?? {}) as Record<string, unknown>;
  if (typeof refOrDef === "object" && refOrDef !== null && refOrDef.kind === "component") {
    const timeline = refOrDef.build(resolvedProps as P);
    return wrapNode({ type: "component", ref: refOrDef.name, props: resolvedProps, timeline, ...options } as never);
  }
  const ref = String(refOrDef);
  const def = resolveComponentDef(ref);
  const timeline = def?.build(resolvedProps);
  return wrapNode({ type: "component", ref, props: resolvedProps, ...(timeline ? { timeline } : {}), ...options } as never);
}

/** Declarative kinetic / animated typography node powered by built-in typography effects. */
export function typography(
  content: string,
  options: { readonly preset?: string; readonly width?: number | string; readonly height?: number | string } & Record<string, unknown> = {},
): ChainableNode {
  const { preset = "typewriter", width, height, ...params } = options;
  return wrapNode({
    type: "solid",
    color: "rgba(0,0,0,0)",
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    effects: Object.freeze([Object.freeze({ name: "typography", params: { preset, text: content, ...params } })]),
  } as never);
}

/** Declarative procedural surface texture layer (`marble`, `wood`, `metal`, `fabric`, `concrete`, `water`). */
export function proceduralTexture(
  kind: "marble" | "wood" | "metal" | "fabric" | "concrete" | "water" | string,
  options: { readonly width?: number | string; readonly height?: number | string } & Record<string, unknown> = {},
): ChainableNode {
  const { width, height, ...params } = options;
  return wrapNode({
    type: "solid",
    color: "rgba(0,0,0,0)",
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    effects: Object.freeze([Object.freeze({ name: "procedural-texture", params: { texture: kind, ...params } })]),
  } as never);
}

/** Declarative UI frame/terminal/editor overlay layer (`browser-chrome`, `terminal`, `code-editor`, `mobile-frame`). */
export function uiOverlay(
  preset: "browser-chrome" | "terminal" | "code-editor" | "mobile-frame" | string,
  options: { readonly width?: number | string; readonly height?: number | string } & Record<string, unknown> = {},
): ChainableNode {
  const { width, height, ...params } = options;
  return wrapNode({
    type: "solid",
    color: "rgba(0,0,0,0)",
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    effects: Object.freeze([Object.freeze({ name: "ui-overlay", params: { preset, ...params } })]),
  } as never);
}
