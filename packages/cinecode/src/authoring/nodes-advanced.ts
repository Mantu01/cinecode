import type { CanvasDrawContext } from "../core/types/index.js";
import type { AngleName, ViewAngle } from "../core/types/visual.js";
import type { ComponentDef } from "../core/define/definitions.js";
import type { ComponentRegistry } from "../core/define/component-registry.js";
import { resolveComponentDef } from "../core/define/component-expand.js";
import { cameraAngles, type CameraAnglesOptions } from "../core/define/angles.js";
import { createError, ErrorCode } from "../errors/index.js";
import { assertKnownKeys, resolveMediaSrc, unwrapNode, wrapNode } from "./chain.js";
import { COMMON_KEYS, type ChildInput } from "./nodes-containers.js";
import type { ChainableNode, MediaInput } from "./types.js";

export { cameraAngles, type AngleName, type CameraAnglesOptions, type ViewAngle };

const CANVAS_KEYS = [...COMMON_KEYS, "width", "height", "seed", "draw", "module", "exportName", "params"] as const;
const MODEL3D_KEYS = [...COMMON_KEYS, "width", "height", "camera", "lighting", "materialOverrides", "animation", "scene3d", "backend"] as const;
const MULTI_CAM_KEYS = [
  ...COMMON_KEYS, "cameras", "switches", "defaultCameraId", "width", "height", "background",
  "lighting", "materialOverrides", "animation", "wipeDirection",
] as const;
const TEXT3D_KEYS = [
  ...COMMON_KEYS, "fontFamily", "fontWeight", "fontStyle", "fontSize", "extrusionDepth", "bevel",
  "bevelDepth", "frontColor", "sideColor", "backColor", "rotationY", "rotationX", "rotationZ", "width", "height",
] as const;
const SVG_KEYS = [...COMMON_KEYS, "src", "content", "width", "height"] as const;
const PARTICLE_KEYS = [...COMMON_KEYS, "seed", "width", "height"] as const;
const NOISE_KEYS = [...COMMON_KEYS, "width", "height"] as const;
const AUDIO_VIZ_KEYS = [
  ...COMMON_KEYS, "vizType", "barCount", "barWidth", "barGap", "frequencyScale", "smoothing", "fill", "mirror", "width", "height",
] as const;
const GRADIENT_MESH_KEYS = [...COMMON_KEYS, "gridCols", "gridRows", "anchors", "width", "height"] as const;
const MESH_WARP_KEYS = [...COMMON_KEYS, "cols", "rows", "warpPoints", "animated", "width", "height"] as const;
const CHROMAKEY_KEYS = [...COMMON_KEYS, "keyColor", "similarity", "spillSuppress", "softness", "fit", "width", "height"] as const;
const SOUND_KEYS = [...COMMON_KEYS, "volume", "pan", "muted", "busId", "speed", "fadeIn", "fadeOut", "params"] as const;
const TTS_KEYS = [...COMMON_KEYS, "voice", "speed", "pitch", "language", "engine", "volume", "pan", "muted", "busId"] as const;
const CEL_KEYS = [...COMMON_KEYS, "frames", "cues", "playMode", "index", "width", "height"] as const;
const CAMERA2D_KEYS = [...COMMON_KEYS, "x", "y", "zoom", "rotation", "anchor", "pivot", "follow", "followDamping", "followOffset", "dof", "shake", "priority"] as const;
const COMPONENT_KEYS = [...COMMON_KEYS, "mirrorX"] as const;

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

export function visualizer(trackRef: string, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, AUDIO_VIZ_KEYS, "visualizer");
  return wrapNode({ type: "audioVisualizer", trackRef, vizType: "bars", ...options } as never);
}

export function colorMesh(options: {
  readonly gridCols: number;
  readonly gridRows: number;
  readonly anchors: ReadonlyArray<{ readonly x: number; readonly y: number; readonly color: string }>;
} & Record<string, unknown>): ChainableNode {
  assertKnownKeys(options, GRADIENT_MESH_KEYS, "colorMesh");
  return wrapNode({ type: "gradient-mesh", ...options } as never);
}

export function warp(src: MediaInput, options: Record<string, unknown>): ChainableNode {
  assertKnownKeys(options, MESH_WARP_KEYS, "warp");
  return wrapNode({ type: "meshwarp", src: resolveMediaSrc(src), ...options } as never);
}

export function chromaKey(src: MediaInput, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, CHROMAKEY_KEYS, "chromaKey");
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

/** Declarative reusable component clip backed by `defineComponent` (supports 3-angle views). */
export function component<P = Record<string, unknown>>(
  refOrDef: string | ComponentDef<P>,
  props?: P,
  options: Record<string, unknown> & { readonly registry?: ComponentRegistry } = {},
): ChainableNode {
  const { registry, ...cleanOptions } = options;
  assertKnownKeys(cleanOptions, COMPONENT_KEYS, "component");
  const resolvedProps = (props ?? {}) as Record<string, unknown>;
  if (typeof refOrDef === "object" && refOrDef !== null && refOrDef.kind === "component") {
    const requestedAngle = (cleanOptions.angle as string | undefined) ?? refOrDef.defaultAngle ?? "front";
    const resolvedViews = refOrDef.views
      ? Object.fromEntries(
          Object.entries(refOrDef.views).map(([k, v]) => {
            const raw = typeof v === "function" ? (v as (p: P) => unknown)(resolvedProps as P) : v;
            if (Array.isArray(raw)) return [k, raw.map((item) => unwrapNode(item as ChildInput))];
            if (raw && typeof raw === "object" && "node" in raw) return [k, unwrapNode(raw as ChainableNode)];
            return [k, raw];
          }),
        )
      : undefined;
    const timeline = !resolvedViews ? refOrDef.build(resolvedProps as P) : undefined;
    return wrapNode({
      ...(refOrDef.compositing !== undefined ? { compositing: refOrDef.compositing } : {}),
      ...(refOrDef.timeStep !== undefined ? { timeStep: refOrDef.timeStep } : {}),
      ...(refOrDef.holdFrames !== undefined ? { holdFrames: refOrDef.holdFrames } : {}),
      ...(refOrDef.timeScale !== undefined ? { timeScale: refOrDef.timeScale } : {}),
      type: "component",
      ref: refOrDef.name,
      props: resolvedProps,
      angle: requestedAngle,
      ...(resolvedViews ? { views: resolvedViews } : { timeline }),
      ...cleanOptions,
    } as never);
  }
  const ref = String(refOrDef);
  const def = resolveComponentDef(ref, registry);
  const timeline = def?.build(resolvedProps);
  return wrapNode({
    ...(def?.compositing !== undefined ? { compositing: def.compositing } : {}),
    ...(def?.timeStep !== undefined ? { timeStep: def.timeStep } : {}),
    ...(def?.holdFrames !== undefined ? { holdFrames: def.holdFrames } : {}),
    ...(def?.timeScale !== undefined ? { timeScale: def.timeScale } : {}),
    type: "component",
    ref,
    props: resolvedProps,
    ...(def?.views ? { views: def.views } : timeline ? { timeline } : {}),
    ...cleanOptions,
  } as never);
}

/** Multi-angle view switcher node mapping `"front"`, `"side"`, `"back"`, etc. to visual scenes/clips. */
export function views(
  viewMap: Readonly<Record<string, ChildInput | readonly ChildInput[]>>,
  options: Record<string, unknown> = {},
): ChainableNode {
  assertKnownKeys(options, COMPONENT_KEYS, "views");
  const normalizedViews: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(viewMap)) {
    normalizedViews[key] = Array.isArray(entry)
      ? entry.map((item) => unwrapNode(item as ChildInput))
      : unwrapNode(entry as ChildInput);
  }
  return wrapNode({
    type: "component",
    ref: typeof options.id === "string" ? options.id : "views",
    angle: (options.angle as string | undefined) ?? "front",
    views: normalizedViews,
    ...options,
  } as never);
}

export function cel(options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, CEL_KEYS, "cel");
  const unwrapMaybe = (entry: unknown): unknown => {
    if (entry && typeof entry === "object" && "node" in entry && "for" in entry) {
      return (entry as ChainableNode).node;
    }
    return entry;
  };
  const next: Record<string, unknown> = { ...options };
  if (Array.isArray(options.frames)) {
    next.frames = options.frames.map((frameItem) => unwrapMaybe(frameItem));
  }
  if (Array.isArray(options.cues)) {
    next.cues = options.cues.map((cue) =>
      cue && typeof cue === "object" && "item" in cue
        ? { ...(cue as Record<string, unknown>), item: unwrapMaybe((cue as { item: unknown }).item) }
        : cue,
    );
  }
  return wrapNode({ type: "cel", ...next } as never);
}

export function camera(options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, CAMERA2D_KEYS, "camera");
  return wrapNode({ type: "camera2d", ...options } as never);
}
