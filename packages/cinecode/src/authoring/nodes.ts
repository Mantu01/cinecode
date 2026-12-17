import type { AirTimeValue } from "../ir/schema.js";
import { assertKnownKeys, resolveMediaSrc, wrapNode } from "./chain.js";
import { COMMON_KEYS } from "./nodes-containers.js";
import type { ChainableNode, MediaInput } from "./types.js";

export * from "./nodes-containers.js";
export * from "./nodes-advanced.js";

type GradientStopInput = string | { readonly color: string; readonly offset?: number };

export interface GradientSpec {
  readonly kind?: "linear" | "radial" | "conic";
  readonly angle?: number;
  readonly center?: { readonly x: number; readonly y: number };
  readonly radius?: number;
  readonly stops: readonly GradientStopInput[];
}

function normalizeGradientStops(
  rawStops: readonly GradientStopInput[],
): ReadonlyArray<{ readonly color: string; readonly offset: number }> {
  if (rawStops.length === 0) {
    return [{ color: "#000000", offset: 0 }, { color: "#000000", offset: 1 }];
  }
  if (rawStops.length === 1) {
    const item = rawStops[0]!;
    const col = typeof item === "string" ? item : item.color;
    return [{ color: col, offset: 0 }, { color: col, offset: 1 }];
  }
  return rawStops.map((item, idx) => {
    if (typeof item === "string") {
      return { color: item, offset: idx / (rawStops.length - 1) };
    }
    return {
      color: item.color,
      offset: item.offset ?? idx / (rawStops.length - 1),
    };
  });
}

export function text(content: string, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, [...COMMON_KEYS, "fontSize", "fontFamily", "color", "textAlign", "lang", "maxWidth"], "text");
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
  assertKnownKeys(options, [...COMMON_KEYS, "width", "height", "radius", "fill", "stroke", "strokeWidth", "d", "morphKeyframes"], "shape");
  return wrapNode({ type: "shape", shape: kind, ...options } as never);
}

export function image(src: MediaInput, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, [...COMMON_KEYS, "width", "height"], "image");
  return wrapNode({ type: "image", src: resolveMediaSrc(src), ...options } as never);
}

export function video(src: MediaInput, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, [...COMMON_KEYS, "width", "height", "volume", "trimStart", "trimEnd", "speed"], "video");
  return wrapNode({ type: "video", src: resolveMediaSrc(src), ...options } as never);
}

export function audio(src: MediaInput, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(
    options,
    [...COMMON_KEYS, "volume", "pan", "muted", "busId", "offset", "trim", "fade", "fadeIn", "fadeOut", "duck", "speed"],
    "audio",
  );
  return wrapNode({ type: "audio", src: resolveMediaSrc(src), ...options } as never);
}

export function subtitles(content: string, options: Record<string, unknown> = {}): ChainableNode {
  assertKnownKeys(options, [...COMMON_KEYS, "src", "placement", "customY", "charReveal"], "subtitles");
  return wrapNode({ type: "subtitle", text: content, ...options } as never);
}

/** Renders a linear, radial, or conic gradient shape layer instead of a flat solid color. */
export function gradient(
  specOrColor: string | readonly GradientStopInput[] | GradientSpec,
  colorOrOptions?: string | Record<string, unknown>,
  extraOptions: Record<string, unknown> = {},
): ChainableNode {
  const isTwoColors = typeof specOrColor === "string" && typeof colorOrOptions === "string";
  const rawOptions = isTwoColors
    ? extraOptions
    : typeof colorOrOptions === "object" && colorOrOptions !== null
      ? colorOrOptions
      : {};
  const GRADIENT_KEYS = [...COMMON_KEYS, "width", "height", "radius", "kind", "angle", "center"] as const;
  assertKnownKeys(rawOptions, GRADIENT_KEYS, "gradient");

  let kind: "linear" | "radial" | "conic" = (rawOptions.kind as "linear" | "radial" | "conic" | undefined) ?? "linear";
  let angle = typeof rawOptions.angle === "number" ? rawOptions.angle : 0;
  let center = rawOptions.center as { readonly x: number; readonly y: number } | undefined;
  let radius = typeof rawOptions.radius === "number" ? rawOptions.radius : undefined;
  let stops: ReadonlyArray<{ readonly color: string; readonly offset: number }>;

  if (typeof specOrColor === "string") {
    stops = isTwoColors
      ? normalizeGradientStops([specOrColor, colorOrOptions as string])
      : normalizeGradientStops([specOrColor, specOrColor]);
  } else if (Array.isArray(specOrColor)) {
    stops = normalizeGradientStops(specOrColor);
  } else {
    const spec = specOrColor as GradientSpec;
    kind = spec.kind ?? kind;
    angle = spec.angle ?? angle;
    center = spec.center ?? center;
    radius = spec.radius ?? radius;
    stops = normalizeGradientStops(spec.stops);
  }

  const nodeOptions: Record<string, unknown> = { ...rawOptions };
  delete nodeOptions.kind;
  delete nodeOptions.angle;
  delete nodeOptions.center;
  if (kind === "radial") {
    delete nodeOptions.radius;
  }

  const fill =
    kind === "radial"
      ? { type: "radial" as const, ...(center ? { center } : {}), ...(radius !== undefined ? { radius } : {}), stops }
      : kind === "conic"
        ? { type: "conic" as const, ...(center ? { center } : {}), angle, stops }
        : { type: "linear" as const, angle, stops };

  const outShape = nodeOptions.radius !== undefined ? "rounded-rectangle" : "rectangle";
  return wrapNode({ type: "shape", shape: outShape, fill, ...nodeOptions } as never);
}

export function adjustment(
  effects: readonly {
    readonly name: string;
    readonly enabled?: boolean;
    readonly from?: AirTimeValue;
    readonly to?: AirTimeValue;
    readonly params?: Readonly<Record<string, unknown>>;
    readonly keyframes?: Readonly<
      Record<string, readonly { readonly at: AirTimeValue; readonly value: unknown; readonly easing?: string }[]>
    >;
  }[] = [],
  options: Record<string, unknown> = {},
): ChainableNode {
  assertKnownKeys(options, [...COMMON_KEYS, "width", "height", "blend", "mask", "matte", "scope"], "adjustment");
  return wrapNode({ type: "adjustment", effects, ...options } as never);
}

export function transition(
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
  transition("crossfade", duration, params);
export const wipe = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  transition("wipe", duration, params);
export const push = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  transition("push", duration, params);
export const slide = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  transition("slide", duration, params);
export const dissolve = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  transition("dissolve", duration, params);
export const fade = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  transition("fade", duration, params);
export const fadeWhite = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  transition("fade-white", duration, params);
export const iris = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  transition("iris", duration, params);
export const irisOpen = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  transition("iris-open", duration, params);
export const irisClose = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  transition("iris-close", duration, params);
export const zoom = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  transition("zoom", duration, params);
export const spin = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  transition("spin", duration, params);
export const wipeDiagonal = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  transition("wipe-diagonal", duration, params);
export const wipeCurve = (duration?: AirTimeValue, params?: Readonly<Record<string, unknown>>): ChainableNode =>
  transition("wipe-curve", duration, params);
