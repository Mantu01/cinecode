import type { MaskProps } from "../core/types/clips.js";
import type { BlendMode } from "../core/types/visual.js";
import { isFrames, type TimeInput } from "../core/time/values.js";
import { createError, ErrorCode } from "../errors/index.js";
import type { AirEditOp, AirNode, AirTimeValue } from "../ir/schema.js";
import type { ChainableNode, DuckOptions, KeyframeSpec, MediaInput, MotionSpec, OverlayOptions, SpeedRangeOptions } from "./types.js";

export function assertKnownKeys(
  options: Record<string, unknown> | undefined,
  allowed: readonly string[],
  kind: string,
): void {
  if (!options) return;
  if (typeof options !== "object" || Array.isArray(options)) {
    throw createError(ErrorCode.CC1012, { reason: `${kind} options must be a plain object` });
  }
  for (const key of Object.keys(options)) {
    if (!allowed.includes(key)) {
      throw createError(ErrorCode.CC1014, {
        kind: `${kind} option`,
        name: key,
        available: allowed.join(", "),
      });
    }
  }
}

export function resolveMediaSrc(input: MediaInput): string {
  if (typeof input === "string") return input;
  if (input && typeof input === "object" && typeof input.path === "string") return input.path;
  throw createError(ErrorCode.CC1012, { reason: "expected a media path string or MediaRef object" });
}

export function unwrapNode(item: AirNode | ChainableNode): AirNode {
  return "node" in item ? item.node : item;
}

export function wrapNode<T extends AirNode>(raw: T): ChainableNode<T> {
  const frozen = Object.freeze({ ...raw }) as T;
  const cloneWith = (patch: Record<string, unknown>): ChainableNode<T> =>
    wrapNode({ ...frozen, ...patch } as T);

  return Object.freeze({
    node: frozen,
    at: (time: AirTimeValue) => cloneWith({ at: time }),
    for: (duration: AirTimeValue) => cloneWith({ for: duration }),
    after: (ref: string) => cloneWith({ after: ref }),
    during: (from: string, to: string) => cloneWith({ during: [from, to] }),
    stagger: (step: AirTimeValue) => cloneWith({ stagger: step }),
    enter: (motion: MotionSpec) => {
      assertKnownKeys(motion as Record<string, unknown>, ["from", "to", "over", "delay"], "enter");
      const dur = motion.over ?? 0.5;
      return cloneWith({
        transitionIn: {
          name: "fade",
          duration: dur,
          ...(motion.from || motion.to || motion.delay !== undefined ? { params: { ...motion } } : {}),
        },
      });
    },
    exit: (motion: MotionSpec) => {
      assertKnownKeys(motion as Record<string, unknown>, ["from", "to", "over", "delay"], "exit");
      const dur = motion.over ?? 0.5;
      return cloneWith({
        transitionOut: {
          name: "fade",
          duration: dur,
          ...(motion.from || motion.to || motion.delay !== undefined ? { params: { ...motion } } : {}),
        },
      });
    },
    animate: (property: string, frames: readonly KeyframeSpec[]) => {
      if (typeof property !== "string" || property.trim().length === 0) {
        throw createError(ErrorCode.CC1012, { reason: "animate() property must be a non-empty string" });
      }
      if (!Array.isArray(frames) || frames.length === 0) {
        throw createError(ErrorCode.CC1012, { reason: `animate("${property}") requires at least one keyframe` });
      }
      const normalized = frames.map((kf) => {
        assertKnownKeys(kf as Record<string, unknown>, ["at", "value", "easing"], "animate");
        const rawAt = kf.at as TimeInput;
        const atValue: AirTimeValue = isFrames(rawAt) ? `${rawAt.__cinecode_frames}f` : (rawAt as AirTimeValue);
        return Object.freeze({
          at: atValue,
          value: kf.value,
          ...(kf.easing !== undefined ? { easing: kf.easing } : {}),
        });
      });
      const existingMap =
        "keyframes" in frozen && frozen.keyframes && typeof frozen.keyframes === "object"
          ? (frozen.keyframes as Record<string, readonly unknown[]>)
          : {};
      const merged = [...(existingMap[property] ?? []), ...normalized];
      const nextMap = Object.freeze({ ...existingMap, [property]: Object.freeze(merged) });
      return cloneWith({ keyframes: nextMap });
    },
    effect: (name: string, params?: Readonly<Record<string, unknown>>) => {
      const existing = "effects" in frozen && Array.isArray(frozen.effects) ? frozen.effects : [];
      return cloneWith({
        effects: Object.freeze([...existing, Object.freeze({ name, ...(params ? { params } : {}) })]),
      });
    },
    mask: (mask: MaskProps) => cloneWith({ mask }),
    matte: (source: string, kind: "alpha" | "luminance" = "alpha") => cloneWith({ matte: Object.freeze({ kind, source }) }),
    blend: (mode: BlendMode) => cloneWith({ blend: mode }),
    opacity: (value: number) => cloneWith({ opacity: value }),
    position: (x: number | string, y: number | string) => cloneWith({ position: Object.freeze({ x, y }) }),
    anchor: (value: Parameters<ChainableNode<T>["anchor"]>[0]) => cloneWith({ anchor: value }),
    scale: (value: number) => cloneWith({ scale: value }),
    rotation: (degrees: number) => cloneWith({ rotation: degrees }),
    pivot: (x: number, y: number, unit: "px" | "percent" = "px") =>
      cloneWith({ pivot: Object.freeze({ x, y }), pivotUnit: unit }),
    skew: (skewX: number, skewY?: number) =>
      cloneWith({ skewX, ...(skewY !== undefined ? { skewY } : {}) }),
    parent: (parentId: string) => cloneWith({ parentId }),
    cadence: (timeStep: number, holdFrames?: number) =>
      cloneWith({ timeStep, ...(holdFrames !== undefined ? { holdFrames } : {}) }),
    depth: (value: number) => cloneWith({ depth: value }),
    parallax: (x: number, y?: number) =>
      cloneWith({ parallax: y === undefined ? x : Object.freeze({ x, y }) }),
    motion: (ref: string) => cloneWith({ motionRef: ref }),
    character: (ref: string) => cloneWith({ characterRef: ref }),
    id: (value: string) => cloneWith({ id: value }),
    marker: (name: string) => cloneWith({ marker: name }),
    volume: (value: number) => cloneWith({ volume: value }),
    offset: (time: AirTimeValue) => cloneWith({ offset: time }),
    trim: ((
      value: AirTimeValue | { readonly start?: AirTimeValue; readonly end?: AirTimeValue },
      end?: AirTimeValue,
    ) => {
      if (end !== undefined) {
        const edits = "edits" in frozen && Array.isArray(frozen.edits) ? (frozen.edits as readonly AirEditOp[]) : [];
        return cloneWith({ edits: Object.freeze([...edits, Object.freeze({ op: "trim", start: value as AirTimeValue, end })]) });
      }
      return cloneWith({ trim: value });
    }) as ChainableNode<T>["trim"],
    split: (at: AirTimeValue) => {
      const edits = "edits" in frozen && Array.isArray(frozen.edits) ? (frozen.edits as readonly AirEditOp[]) : [];
      return cloneWith({ edits: Object.freeze([...edits, Object.freeze({ op: "split", at })]) });
    },
    remove: (from: AirTimeValue, to: AirTimeValue) => {
      const edits = "edits" in frozen && Array.isArray(frozen.edits) ? (frozen.edits as readonly AirEditOp[]) : [];
      return cloneWith({ edits: Object.freeze([...edits, Object.freeze({ op: "remove", from, to })]) });
    },
    speed: (factor: number, range: SpeedRangeOptions = {}) => {
      assertKnownKeys(range as Record<string, unknown>, ["from", "to"], "speed");
      const edits = "edits" in frozen && Array.isArray(frozen.edits) ? (frozen.edits as readonly AirEditOp[]) : [];
      return cloneWith({
        edits: Object.freeze([
          ...edits,
          Object.freeze({
            op: "speed",
            factor,
            ...(range.from !== undefined ? { from: range.from } : {}),
            ...(range.to !== undefined ? { to: range.to } : {}),
          }),
        ]),
      });
    },
    overlay: (source: MediaInput, options: OverlayOptions = {}) => {
      assertKnownKeys(options as Record<string, unknown>, ["at", "for", "track", "replaceAudio"], "overlay");
      const edits = "edits" in frozen && Array.isArray(frozen.edits) ? (frozen.edits as readonly AirEditOp[]) : [];
      return cloneWith({
        edits: Object.freeze([...edits, Object.freeze({ op: "overlay", src: resolveMediaSrc(source), ...options })]),
      });
    },
    fade: (value: Parameters<ChainableNode<T>["fade"]>[0]) => cloneWith({ fade: value }),
    duck: (source: string, options: DuckOptions = {}) => {
      assertKnownKeys(
        options as Record<string, unknown>,
        ["by", "threshold", "ratio", "attackMs", "releaseMs"],
        "duck",
      );
      return cloneWith({ duck: Object.freeze({ source, ...options }) });
    },
  });
}
