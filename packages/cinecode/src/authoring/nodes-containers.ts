import type { AirContainerChild } from "../ir/schema.js";
import { assertKnownKeys, unwrapNode, wrapNode } from "./chain.js";
import type { ChainableNode, TrackBuilderResult, TrackOptions } from "./types.js";

export const COMMON_KEYS = [
  "id", "at", "for", "after", "during", "start", "duration", "loop", "hold", "marker",
  "opacity", "position", "anchor", "margin", "flex", "scale", "rotation",
  "blend", "mask", "matte", "effects", "keyframes", "motionBlur",
  "transitionIn", "transitionOut",
] as const;

export const CONTAINER_KEYS = [
  ...COMMON_KEYS, "width", "height", "gap", "padding", "alignment", "justify", "wrap", "stagger", "columns",
] as const;

export type ChildInput = AirContainerChild | ChainableNode;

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
