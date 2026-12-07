import type { AirContainerChild, AirTimeValue } from "../ir/schema.js";
import { assertKnownKeys, resolveMediaSrc, unwrapNode, wrapNode } from "./chain.js";
import type { ChainableNode, MediaInput, TrackBuilderResult, TrackOptions } from "./types.js";

const COMMON_KEYS = [
  "id", "at", "for", "after", "during", "start", "duration", "loop", "hold", "marker",
  "opacity", "position", "anchor", "margin", "flex", "scale", "rotation", "transitionIn", "transitionOut",
] as const;

const CONTAINER_KEYS = [
  ...COMMON_KEYS, "width", "height", "gap", "padding", "alignment", "justify", "wrap", "stagger", "columns",
] as const;

type ChildInput = AirContainerChild | ChainableNode;

function unwrapChildren(children: readonly ChildInput[]): AirContainerChild[] {
  return children.map((c) => unwrapNode(c) as AirContainerChild);
}

function makeContainer(
  type: "sequence" | "parallel" | "scene" | "stack" | "row" | "column" | "grid" | "group",
  children: readonly ChildInput[],
  options: Record<string, unknown> = {},
): ChainableNode {
  assertKnownKeys(options, CONTAINER_KEYS, type);
  return wrapNode({ type, ...options, children: unwrapChildren(children) } as never);
}

export function track(
  id: string,
  clips: readonly (AirContainerChild | ChainableNode)[],
  options: Omit<TrackOptions, "id"> = {},
): TrackBuilderResult {
  assertKnownKeys(options as Record<string, unknown>, ["kind", "opacity"], "track");
  return Object.freeze({
    kind: "track",
    id,
    ...(options.kind !== undefined ? { trackKind: options.kind } : {}),
    ...(options.opacity !== undefined ? { opacity: options.opacity } : {}),
    clips: Object.freeze(clips.map((c) => unwrapNode(c))),
  });
}

export const sequence = (children: readonly ChildInput[], options: Record<string, unknown> = {}): ChainableNode =>
  makeContainer("sequence", children, options);

export const parallel = (children: readonly ChildInput[], options: Record<string, unknown> = {}): ChainableNode =>
  makeContainer("parallel", children, options);

export const scene = (children: readonly ChildInput[], options: Record<string, unknown> = {}): ChainableNode =>
  makeContainer("scene", children, options);

export const stack = (children: readonly ChildInput[], options: Record<string, unknown> = {}): ChainableNode =>
  makeContainer("stack", children, options);

export const row = (children: readonly ChildInput[], options: Record<string, unknown> = {}): ChainableNode =>
  makeContainer("row", children, options);

export const column = (children: readonly ChildInput[], options: Record<string, unknown> = {}): ChainableNode =>
  makeContainer("column", children, options);

export const grid = (children: readonly ChildInput[], options: Record<string, unknown> = {}): ChainableNode =>
  makeContainer("grid", children, options);

export const group = (children: readonly ChildInput[], options: Record<string, unknown> = {}): ChainableNode =>
  makeContainer("group", children, options);

export function text(content: string, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, [...COMMON_KEYS, "fontSize", "fontFamily", "color", "textAlign"], "text");
  return wrapNode({ type: "text", text: content, ...options } as never);
}

export function solid(color: string, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, [...COMMON_KEYS, "width", "height"], "solid");
  return wrapNode({ type: "solid", color, ...options } as never);
}

export function shape(
  kind: "rectangle" | "rounded-rectangle" | "ellipse" | "line" | "polygon" | "path",
  options: Record<string, unknown> = {},
): ChainableNode {
  assertKnownKeys(options, [...COMMON_KEYS, "width", "height", "radius", "fill", "stroke", "strokeWidth"], "shape");
  return wrapNode({ type: "shape", shape: kind, ...options } as never);
}

export function image(src: MediaInput, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, [...COMMON_KEYS, "width", "height"], "image");
  return wrapNode({ type: "image", src: resolveMediaSrc(src), ...options } as never);
}

export function clip(src: MediaInput, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, [...COMMON_KEYS, "width", "height", "volume"], "clip");
  return wrapNode({ type: "video", src: resolveMediaSrc(src), ...options } as never);
}

export function audio(src: MediaInput, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(
    options,
    [...COMMON_KEYS, "volume", "pan", "muted", "offset", "trim", "fade", "fadeIn", "fadeOut", "duck"],
    "audio",
  );
  return wrapNode({ type: "audio", src: resolveMediaSrc(src), ...options } as never);
}

export function subtitles(content: string, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, COMMON_KEYS, "subtitles");
  return wrapNode({ type: "subtitle", text: content, ...options } as never);
}

export function gradient(color: string, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, [...COMMON_KEYS, "width", "height"], "gradient");
  return wrapNode({ type: "solid", color, ...options } as never);
}

export function adjustment(
  effects: readonly { readonly name: string; readonly params?: Readonly<Record<string, unknown>> }[] = [],
  options: Record<string, unknown> = {},
): ChainableNode {
  assertKnownKeys(options, [...COMMON_KEYS, "width", "height", "blend", "mask", "matte"], "adjustment");
  return wrapNode({ type: "adjustment", effects, ...options } as never);
}

export function makeTransition(
  name: string,
  duration?: AirTimeValue,
  params?: Readonly<Record<string, unknown>>,
): ChainableNode {
  return wrapNode({
    type: "transition",
    name,
    ...(duration !== undefined ? { duration } : {}),
    ...(params ? { params } : {}),
  } as never);
}

export const crossfade = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("crossfade", duration, params);
export const wipe = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("wipe", duration, params);
export const push = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("push", duration, params);
export const slide = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("slide", duration, params);
export const dissolve = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("dissolve", duration, params);
export const fade = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("fade", duration, params);
export const fadeWhite = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("fade-white", duration, params);
export const iris = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("iris", duration, params);
export const irisOpen = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("iris-open", duration, params);
export const irisClose = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("iris-close", duration, params);
export const zoom = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("zoom", duration, params);
export const spin = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("spin", duration, params);
export const wipeDiagonal = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("wipe-diagonal", duration, params);
export const wipeCurve = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  makeTransition("wipe-curve", duration, params);
