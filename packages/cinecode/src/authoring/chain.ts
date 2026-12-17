import type { MaskProps } from "../core/types/clips.js";
import type { BlendMode, ViewAngle } from "../core/types/visual.js";
import { assertKnownKeys } from "../core/clips/validate.js";
import { isFrames, type TimeInput } from "../core/time/values.js";
import { createError, ErrorCode } from "../errors/index.js";
import type { AirEditOp, AirNode, AirTimeValue } from "../ir/schema.js";
import type { ChainableNode, DuckOptions, KeyframeSpec, MediaInput, MotionSpec, OverlayOptions, SpeedRangeOptions } from "./types.js";

export { assertKnownKeys };

export function resolveMediaSrc(input: MediaInput): string {
  if (typeof input === "string") return input;
  if (input && typeof input === "object" && typeof input.path === "string") return input.path;
  throw createError(ErrorCode.CC1012, { reason: "expected a media path string or MediaRef object" });
}

export function unwrapNode(item: AirNode | ChainableNode): AirNode {
  return "node" in item ? item.node : item;
}

function normalizeAirTime(value: AirTimeValue): AirTimeValue {
  const raw = value as TimeInput;
  return isFrames(raw) ? (`${raw.__cinecode_frames}f` as AirTimeValue) : value;
}

export function wrapNode<T extends AirNode>(raw: T): ChainableNode<T> {
  const frozen = Object.freeze({ ...raw }) as T;
  const cloneWith = (patch: Record<string, unknown>): ChainableNode<T> =>
    wrapNode({ ...frozen, ...patch } as T);
  const existingTransform = (): Record<string, unknown> =>
    "transform" in frozen && frozen.transform && typeof frozen.transform === "object"
      ? (frozen.transform as Record<string, unknown>)
      : {};

  return Object.freeze({
    node: frozen,
    at: (time: AirTimeValue) => cloneWith({ at: normalizeAirTime(time) }),
    for: (duration: AirTimeValue) => cloneWith({ for: normalizeAirTime(duration) }),
    after: (ref: string) => cloneWith({ after: ref }),
    during: (from: string, to: string) => cloneWith({ during: [from, to] }),
    stagger: (step: AirTimeValue) => cloneWith({ stagger: normalizeAirTime(step) }),
    enter: (motion: MotionSpec) => {
      assertKnownKeys(motion as Record<string, unknown>, ["from", "to", "over", "delay"], "enter");
      const dur = motion.over !== undefined ? normalizeAirTime(motion.over) : 0.5;
      const delay = motion.delay !== undefined ? normalizeAirTime(motion.delay) : undefined;
      return cloneWith({
        transitionIn: {
          name: "fade",
          duration: dur,
          params: {
            mode: "motion",
            ...(motion.from ? { from: motion.from } : {}),
            ...(motion.to ? { to: motion.to } : {}),
            ...(delay !== undefined ? { delay } : {}),
          },
        },
      });
    },
    exit: (motion: MotionSpec) => {
      assertKnownKeys(motion as Record<string, unknown>, ["from", "to", "over", "delay"], "exit");
      const dur = motion.over !== undefined ? normalizeAirTime(motion.over) : 0.5;
      const delay = motion.delay !== undefined ? normalizeAirTime(motion.delay) : undefined;
      return cloneWith({
        transitionOut: {
          name: "fade",
          duration: dur,
          params: {
            mode: "motion",
            ...(motion.from ? { from: motion.from } : {}),
            ...(motion.to ? { to: motion.to } : {}),
            ...(delay !== undefined ? { delay } : {}),
          },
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
        return Object.freeze({
          at: normalizeAirTime(kf.at),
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
    z: (value: number) => cloneWith({ transform: Object.freeze({ ...existingTransform(), z: value }) }),
    rotateX: (degrees: number) => cloneWith({ transform: Object.freeze({ ...existingTransform(), rotateX: degrees }) }),
    rotateY: (degrees: number) => cloneWith({ transform: Object.freeze({ ...existingTransform(), rotateY: degrees }) }),
    rotateZ: (degrees: number) => cloneWith({ transform: Object.freeze({ ...existingTransform(), rotateZ: degrees }) }),
    perspective: (px: number) => cloneWith({ transform: Object.freeze({ ...existingTransform(), perspective: px }) }),
    angle: (view: ViewAngle) => cloneWith({ angle: view }),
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
    offset: (time: AirTimeValue) => cloneWith({ offset: normalizeAirTime(time) }),
    trim: ((
      value: AirTimeValue | { readonly start?: AirTimeValue; readonly end?: AirTimeValue },
      end?: AirTimeValue,
    ) => {
      if (end !== undefined) {
        const edits = "edits" in frozen && Array.isArray(frozen.edits) ? (frozen.edits as readonly AirEditOp[]) : [];
        return cloneWith({
          edits: Object.freeze([
            ...edits,
            Object.freeze({ op: "trim", start: normalizeAirTime(value as AirTimeValue), end: normalizeAirTime(end) }),
          ]),
        });
      }
      if (typeof value === "object" && value !== null && !isFrames(value as TimeInput)) {
        const obj = value as { readonly start?: AirTimeValue; readonly end?: AirTimeValue };
        return cloneWith({
          trim: Object.freeze({
            ...(obj.start !== undefined ? { start: normalizeAirTime(obj.start) } : {}),
            ...(obj.end !== undefined ? { end: normalizeAirTime(obj.end) } : {}),
          }),
        });
      }
      const norm = normalizeAirTime(value as AirTimeValue);
      if (frozen.type === "video") {
        const edits = "edits" in frozen && Array.isArray(frozen.edits) ? (frozen.edits as readonly AirEditOp[]) : [];
        return cloneWith({ edits: Object.freeze([...edits, Object.freeze({ op: "trim", start: 0, end: norm })]) });
      }
      return cloneWith({ trim: norm });
    }) as ChainableNode<T>["trim"],
    split: (at: AirTimeValue) => {
      const edits = "edits" in frozen && Array.isArray(frozen.edits) ? (frozen.edits as readonly AirEditOp[]) : [];
      return cloneWith({ edits: Object.freeze([...edits, Object.freeze({ op: "split", at: normalizeAirTime(at) })]) });
    },
    remove: (from: AirTimeValue, to: AirTimeValue) => {
      const edits = "edits" in frozen && Array.isArray(frozen.edits) ? (frozen.edits as readonly AirEditOp[]) : [];
      return cloneWith({
        edits: Object.freeze([...edits, Object.freeze({ op: "remove", from: normalizeAirTime(from), to: normalizeAirTime(to) })]),
      });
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
            ...(range.from !== undefined ? { from: normalizeAirTime(range.from) } : {}),
            ...(range.to !== undefined ? { to: normalizeAirTime(range.to) } : {}),
          }),
        ]),
      });
    },
    overlay: (source: MediaInput, options: OverlayOptions = {}) => {
      assertKnownKeys(options as Record<string, unknown>, ["at", "for", "track", "replaceAudio"], "overlay");
      const edits = "edits" in frozen && Array.isArray(frozen.edits) ? (frozen.edits as readonly AirEditOp[]) : [];
      return cloneWith({
        edits: Object.freeze([
          ...edits,
          Object.freeze({
            op: "overlay",
            src: resolveMediaSrc(source),
            ...(options.at !== undefined ? { at: normalizeAirTime(options.at) } : {}),
            ...(options.for !== undefined ? { for: normalizeAirTime(options.for) } : {}),
            ...(options.track !== undefined ? { track: options.track } : {}),
            ...(options.replaceAudio !== undefined ? { replaceAudio: options.replaceAudio } : {}),
          }),
        ]),
      });
    },
    fade: (value: Parameters<ChainableNode<T>["fade"]>[0]) => {
      if (typeof value === "object" && value !== null && !isFrames(value as TimeInput)) {
        const obj = value as { readonly in?: AirTimeValue; readonly out?: AirTimeValue };
        return cloneWith({
          fade: Object.freeze({
            ...(obj.in !== undefined ? { in: normalizeAirTime(obj.in) } : {}),
            ...(obj.out !== undefined ? { out: normalizeAirTime(obj.out) } : {}),
          }),
        });
      }
      return cloneWith({ fade: normalizeAirTime(value as AirTimeValue) });
    },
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
