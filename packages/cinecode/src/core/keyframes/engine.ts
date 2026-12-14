import { authoringIssue, AUTHORING_CODES } from "../validation/errors.js";
import type { AnimatableValue } from "../types/animatable.js";
import type { EasingDescriptor } from "../types/easing.js";
import { type FrameConversion, timeInputToFrames, createConversion } from "../time/convert.js";
import { type FramesMarker } from "../time/values.js";
import { mixColors, parseColor } from "../easing/colors.js";
import { interpolateKeyframeValue, keyframeProgress } from "./interpolate.js";
import { namedEasingDescriptor } from "../easing/curve.js";
import { quantizeFrame, timeQuantizeOptionsOf } from "../time-quantize.js";
import { resolveMorphKeyframes, type MorphKeyframe } from "../geometry/path-morph.js";
import type { KeyframeInterpolationInput } from "./types.js";

function resolveEasingInput(easing: unknown): EasingDescriptor | undefined {
  if (typeof easing === "string") return namedEasingDescriptor(easing) ?? undefined;
  return easing as EasingDescriptor | undefined;
}

export interface EngineKeyframe {
  readonly atFrames: number;
  readonly value: AnimatableValue;
  readonly interpolation?: KeyframeInterpolationInput;
  readonly easing?: EasingDescriptor;
}

export function createEngineKeyframe(
  atFrames: number,
  value: AnimatableValue,
  easing?: EasingDescriptor,
  interpolation?: KeyframeInterpolationInput,
): EngineKeyframe {
  const base: EngineKeyframe = { atFrames, value };
  return {
    ...base,
    ...(easing === undefined ? {} : { easing }),
    ...(interpolation === undefined ? {} : { interpolation }),
  };
}

export type AnimatablePropertyMap = Readonly<Record<string, readonly EngineKeyframe[]>>;

export function buildPropertyMap(
  entries: readonly (readonly [property: string, keyframes: readonly EngineKeyframe[]])[],
): AnimatablePropertyMap {
  const map: Record<string, readonly EngineKeyframe[]> = {};
  for (const [property, list] of entries) {
    map[property] = list;
  }
  return map;
}

export function validateKeyframes(
  property: string,
  keyframes: readonly EngineKeyframe[],
  position?: { file: string; line: number; column: number },
): void {
  for (let i = 1; i < keyframes.length; i += 1) {
    const previous = keyframes[i - 1]!;
    const current = keyframes[i]!;
    if (current.atFrames < previous.atFrames) {
      throw authoringIssue(
        AUTHORING_CODES.invalidKeyframes,
        `Keyframes for "${property}" are not sorted by time`,
        { position },
      );
    }
    if (current.atFrames === previous.atFrames) {
      throw authoringIssue(
        AUTHORING_CODES.invalidKeyframes,
        `Keyframes for "${property}" have a duplicate time at ${current.atFrames} frames`,
        { position },
      );
    }
  }
}

export function sortKeyframes(keyframes: readonly EngineKeyframe[]): readonly EngineKeyframe[] {
  return [...keyframes].sort((a, b) => a.atFrames - b.atFrames);
}

export interface InterpolationContext {
  readonly conversion: FrameConversion;
  readonly fps: number;
}

export function interpolateProperty(
  keyframes: readonly EngineKeyframe[],
  clipFrame: number,
  context: InterpolationContext,
): AnimatableValue {
  if (keyframes.length === 0) {
    throw new RangeError("interpolateProperty requires at least one keyframe");
  }
  const first = keyframes[0]!;
  if (clipFrame <= first.atFrames) {
    return first.value;
  }
  const last = keyframes[keyframes.length - 1]!;
  if (clipFrame >= last.atFrames) {
    return last.value;
  }
  let index = 0;
  for (let i = 1; i < keyframes.length; i += 1) {
    if (keyframes[i]!.atFrames > clipFrame) {
      index = i - 1;
      break;
    }
  }
  const from = keyframes[index]!;
  const to = keyframes[index + 1]!;
  const span = to.atFrames - from.atFrames;
  const localTime = span > 0 ? Math.min(1, Math.max(0, (clipFrame - from.atFrames) / span)) : 1;
  const easing = keyframeProgress(from.interpolation, from.easing, context.fps);
  const eased = evaluationSafe(easing(localTime));
  return interpolateValues(from.value, to.value, eased);
}

function evaluationSafe(progress: number): number {
  if (!Number.isFinite(progress)) {
    return 1;
  }
  return Math.min(1, Math.max(0, progress));
}

export function interpolateValues(from: AnimatableValue, to: AnimatableValue, t: number): AnimatableValue {
  return interpolateKeyframeValue(from, to, t) as AnimatableValue;
}

export function colorAt(from: string, to: string, t: number): string {
  return mixColors(from, to, t);
}

export function sampleHexString(hex: string): { r: number; g: number; b: number } {
  const rgba = parseColor(hex);
  return { r: rgba.r, g: rgba.g, b: rgba.b };
}

export { timeInputToFrames };

type RawKeyframeEntry =
  | readonly [time: number | string | FramesMarker, value: unknown, easing?: unknown]
  | {
      readonly at?: number | string | FramesMarker;
      readonly atFrames?: number;
      readonly value: unknown;
      readonly easing?: unknown;
      readonly interpolation?: unknown;
    };

function parseRawKeyframeEntry(entry: RawKeyframeEntry, conversion: FrameConversion): EngineKeyframe {
  if (Array.isArray(entry)) {
    const tuple = entry as readonly [number | string | FramesMarker, unknown, unknown?];
    return createEngineKeyframe(
      timeInputToFrames(tuple[0], conversion),
      tuple[1] as AnimatableValue,
      resolveEasingInput(tuple[2]),
    );
  }
  const obj = entry as {
    readonly at?: number | string | FramesMarker;
    readonly atFrames?: number;
    readonly value: unknown;
    readonly easing?: unknown;
    readonly interpolation?: unknown;
  };
  const atFrames =
    obj.atFrames !== undefined ? Math.round(obj.atFrames) : timeInputToFrames(obj.at ?? 0, conversion);
  return createEngineKeyframe(
    atFrames,
    obj.value as AnimatableValue,
    resolveEasingInput(obj.easing),
    obj.interpolation as KeyframeInterpolationInput | undefined,
  );
}

/** Resolves a keyframe track (`[time, value, easing?]` or `{ at, value, easing? }`) at a local frame. */
export function resolveAnimatedProp<T = AnimatableValue>(
  keyframes: readonly unknown[],
  localFrame: number,
  fps: number,
  conversion: FrameConversion = createConversion(fps),
): T | undefined {
  if (!Array.isArray(keyframes) || keyframes.length === 0) return undefined;
  const engineKfs = keyframes.map((entry) => parseRawKeyframeEntry(entry as RawKeyframeEntry, conversion));
  const sorted = sortKeyframes(engineKfs);
  return interpolateProperty(sorted, localFrame, { conversion, fps }) as T;
}

function resolveKeyframeOverrides(
  rawKeyframes: unknown,
  localFrame: number,
  fps: number,
  conversion: FrameConversion,
): Record<string, unknown> {
  if (!rawKeyframes) return {};
  const entries: [string, readonly unknown[]][] = Array.isArray(rawKeyframes)
    ? (rawKeyframes as unknown as [string, readonly unknown[]][])
    : Object.entries(rawKeyframes as Record<string, readonly unknown[]>);
  const overrides: Record<string, unknown> = {};
  for (const [prop, track] of entries) {
    if (!Array.isArray(track) || track.length === 0) continue;
    const value = resolveAnimatedProp(track, localFrame, fps, conversion);
    if (value !== undefined) overrides[prop] = value;
  }
  return overrides;
}

function assignNestedProperty(target: Record<string, unknown>, prop: string, value: unknown): void {
  if (!prop.includes(".")) {
    target[prop] = value;
    return;
  }
  const parts = prop.split(".");
  let current: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const seg = parts[i]!;
    const existing = current[seg];
    current[seg] = existing && typeof existing === "object" ? { ...(existing as Record<string, unknown>) } : {};
    current = current[seg] as Record<string, unknown>;
  }
  current[parts[parts.length - 1]!] = value;
}

/** Resolves animated EffectRef keyframe parameters onto static params at a clip-local frame. */
export function resolveEffectParams(
  params: Readonly<Record<string, unknown>> | undefined,
  keyframes: unknown,
  localFrame: number,
  fps: number,
): Record<string, AnimatableValue> {
  const base: Record<string, unknown> = params ? { ...params } : {};
  if (!keyframes) return base as Record<string, AnimatableValue>;
  const conversion = createConversion(fps);
  const overrides = resolveKeyframeOverrides(keyframes, localFrame, fps, conversion);
  for (const [prop, value] of Object.entries(overrides)) {
    assignNestedProperty(base, prop, value);
  }
  return base as Record<string, AnimatableValue>;
}

export function resolveClipKeyframes<T extends object>(
  clip: T,
  frame: number,
  fps: number,
  timelineFrame?: number,
): T {
  const clipRecord = clip as Record<string, unknown>;
  const hasMorph = Array.isArray(clipRecord.morphKeyframes) && clipRecord.morphKeyframes.length > 0;
  if (!clipRecord.keyframes && !hasMorph) return clip;
  const conversion = createConversion(fps);
  const clipStart =
    typeof clipRecord.start === "number"
      ? Math.round(clipRecord.start * fps)
      : typeof clipRecord.start === "string"
        ? timeInputToFrames(clipRecord.start, conversion)
        : 0;
  const domain = clipRecord.keyframeTimeDomain ?? clipRecord.keyframeSpace;
  const rawLocal = domain === "timeline" ? (timelineFrame ?? frame) : frame - clipStart;
  let durationFrames: number | undefined;
  if (clipRecord.loop) {
    if (typeof clipRecord.duration === "number") {
      durationFrames = Math.max(1, Math.round(clipRecord.duration * fps));
    } else if (typeof clipRecord.duration === "string") {
      durationFrames = Math.max(1, timeInputToFrames(clipRecord.duration, conversion));
    } else if (clipRecord.end !== undefined) {
      const endF =
        typeof clipRecord.end === "number"
          ? Math.round(clipRecord.end * fps)
          : timeInputToFrames(clipRecord.end as string, conversion);
      durationFrames = Math.max(1, endF - clipStart);
    }
  }
  const qLocal = quantizeFrame(
    rawLocal,
    {
      ...timeQuantizeOptionsOf(clipRecord as {
        readonly timeStep?: number;
        readonly holdFrames?: number;
        readonly timeScale?: number;
        readonly loop?: boolean | "pingpong";
        readonly muted?: boolean;
      }),
      ...(durationFrames !== undefined ? { durationFrames } : {}),
    },
  );
  if (qLocal === null) return clip;
  const overrides = clipRecord.keyframes
    ? resolveKeyframeOverrides(clipRecord.keyframes, qLocal, fps, conversion)
    : {};
  if (Object.keys(overrides).length === 0 && !hasMorph) return clip;

  const result: Record<string, unknown> = { ...clipRecord };
  if (hasMorph) {
    result.shapeType = "path";
    result.path = resolveMorphKeyframes(clipRecord.morphKeyframes as readonly MorphKeyframe[], qLocal, fps, conversion);
  }
  for (const [prop, value] of Object.entries(overrides)) {
    if (
      clipRecord.type !== "camera2d" &&
      !prop.includes(".") &&
      (prop === "x" || prop === "y" || prop === "rotation" || prop === "skewX" || prop === "skewY" || prop === "pivotUnit")
    ) {
      result.transform = { ...(result.transform as Record<string, unknown> | undefined), [prop]: value };
    } else if (prop === "pivot.x" || prop === "pivot.y") {
      const existingTransform = (result.transform as Record<string, unknown> | undefined) ?? {};
      const existingPivot = (existingTransform.pivot as Record<string, unknown> | undefined) ?? {};
      const axis = prop === "pivot.x" ? "x" : "y";
      result.transform = { ...existingTransform, pivot: { ...existingPivot, [axis]: value } };
    } else if (!prop.includes(".") && prop === "pivot") {
      result.transform = { ...(result.transform as Record<string, unknown> | undefined), pivot: value };
    } else if (!prop.includes(".") && prop === "scale") {
      result.transform = { ...(result.transform as Record<string, unknown> | undefined), scaleX: value, scaleY: value };
    } else {
      assignNestedProperty(result, prop, value);
    }
  }
  return result as T;
}
