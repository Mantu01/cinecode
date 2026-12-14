import { parseTimeInput } from "../core/time-input.js";
import { resolveMotionSpec, type MotionRegistry } from "../core/define/motion-presets.js";
import type { KeyframeMap, TransitionRef } from "../core/types/index.js";
import { createError, ErrorCode } from "../errors/index.js";
import type { AirTimeValue } from "./schema.js";

type KeyframeEntry = readonly [time: number, value: unknown, easing?: string];
type MotionValues = Readonly<Record<string, unknown>>;

export interface MotionLoweringInput {
  readonly rawKeyframes?: Readonly<
    Record<string, readonly { readonly at: AirTimeValue; readonly value: unknown; readonly easing?: string }[]>
  >;
  readonly transitionIn?: TransitionRef;
  readonly transitionOut?: TransitionRef;
  readonly baseVisual: {
    readonly x?: number;
    readonly y?: number;
    readonly opacity?: number;
    readonly scale?: number;
    readonly rotation?: number;
  };
  readonly duration: number;
  readonly fps: number;
}

export interface MotionLoweringOutput {
  readonly keyframes?: KeyframeMap;
  readonly transitionIn?: TransitionRef;
  readonly transitionOut?: TransitionRef;
}

function resolveAirSeconds(val: unknown, fps: number, fallback: number): number {
  if (val === undefined) return fallback;
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const parsed = parseTimeInput(val, fps);
    if (!parsed.ok) {
      throw createError(ErrorCode.CC1305, { pointer: "/", reason: `invalid duration "${val}"` });
    }
    return parsed.time.seconds;
  }
  return fallback;
}

function isMotionDescriptor(ref: TransitionRef | undefined): boolean {
  if (!ref?.params) return false;
  return "from" in ref.params || "to" in ref.params || "delay" in ref.params;
}

function baseValueForProp(prop: string, base: MotionLoweringInput["baseVisual"]): number {
  if (prop === "opacity") return base.opacity ?? 1;
  if (prop === "scale") return base.scale ?? 1;
  if (prop === "rotation") return base.rotation ?? 0;
  if (prop === "x") return base.x ?? 0;
  if (prop === "y") return base.y ?? 0;
  return 0;
}

function resolvePropValue(prop: string, rawVal: unknown, fallback: number, isOffset: boolean): number {
  if (typeof rawVal !== "number" || !Number.isFinite(rawVal)) return fallback;
  return isOffset ? fallback + rawVal : rawVal;
}

function mergePropertyEntries(
  tracks: Map<string, KeyframeEntry[]>,
  prop: string,
  additions: readonly KeyframeEntry[],
): void {
  const existing = tracks.get(prop) ?? [];
  const byTime = new Map<number, KeyframeEntry>();
  for (const item of existing) byTime.set(item[0], item);
  for (const item of additions) {
    if (!byTime.has(item[0])) byTime.set(item[0], item);
  }
  tracks.set(
    prop,
    [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([, entry]) => entry),
  );
}

function collectMotionProps(fromObj: MotionValues, toObj: MotionValues): readonly string[] {
  const props = new Set<string>([...Object.keys(fromObj), ...Object.keys(toObj)]);
  if (props.size === 0) props.add("opacity");
  return [...props];
}

function applyEnterMotion(
  tracks: Map<string, KeyframeEntry[]>,
  ref: TransitionRef,
  base: MotionLoweringInput["baseVisual"],
  duration: number,
  fps: number,
): void {
  const params = (ref.params ?? {}) as { from?: MotionValues; to?: MotionValues; over?: unknown; delay?: unknown };
  const fromObj: MotionValues = params.from ?? {};
  const toObj: MotionValues = params.to ?? {};
  const overSec = resolveAirSeconds(params.over, fps, typeof ref.duration === "number" ? ref.duration : 0.5);
  const delaySec = resolveAirSeconds(params.delay, fps, 0);
  const t0 = Math.min(duration, Math.max(0, delaySec));
  const t1 = Math.min(duration, Math.max(t0, delaySec + Math.max(0, overSec)));

  for (const prop of collectMotionProps(fromObj, toObj)) {
    const rest = baseValueForProp(prop, base);
    const isOffset = prop === "x" || prop === "y";
    const fromDefault = prop === "opacity" && !(prop in fromObj) && !(prop in toObj) ? 0 : rest;
    const fromVal = prop in fromObj ? resolvePropValue(prop, fromObj[prop], rest, isOffset) : fromDefault;
    const toVal = prop in toObj ? resolvePropValue(prop, toObj[prop], rest, isOffset) : rest;
    const entries: KeyframeEntry[] = t0 > 0 ? [[0, fromVal], [t0, fromVal], [t1, toVal]] : [[0, fromVal], [t1, toVal]];
    mergePropertyEntries(tracks, prop, entries);
  }
}

function applyExitMotion(
  tracks: Map<string, KeyframeEntry[]>,
  ref: TransitionRef,
  base: MotionLoweringInput["baseVisual"],
  duration: number,
  fps: number,
): void {
  const params = (ref.params ?? {}) as { from?: MotionValues; to?: MotionValues; over?: unknown; delay?: unknown };
  const fromObj: MotionValues = params.from ?? {};
  const toObj: MotionValues = params.to ?? {};
  const overSec = resolveAirSeconds(params.over, fps, typeof ref.duration === "number" ? ref.duration : 0.5);
  const delaySec = resolveAirSeconds(params.delay, fps, 0);
  const t1 = Math.max(0, duration - Math.max(0, delaySec));
  const t0 = Math.max(0, t1 - Math.max(0, overSec));

  for (const prop of collectMotionProps(fromObj, toObj)) {
    const rest = baseValueForProp(prop, base);
    const isOffset = prop === "x" || prop === "y";
    const toDefault = prop === "opacity" && !(prop in fromObj) && !(prop in toObj) ? 0 : rest;
    const fromVal = prop in fromObj ? resolvePropValue(prop, fromObj[prop], rest, isOffset) : rest;
    const toVal = prop in toObj ? resolvePropValue(prop, toObj[prop], rest, isOffset) : toDefault;
    const entries: KeyframeEntry[] = t1 < duration ? [[t0, fromVal], [t1, toVal], [duration, toVal]] : [[t0, fromVal], [t1, toVal]];
    mergePropertyEntries(tracks, prop, entries);
  }
}

/** Lowers explicit `.animate()` tracks and `.enter()`/`.exit()` motion specs into Core keyframes. */
export function lowerMotionAndKeyframes(input: MotionLoweringInput): MotionLoweringOutput {
  const tracks = new Map<string, KeyframeEntry[]>();

  if (input.rawKeyframes) {
    for (const [prop, list] of Object.entries(input.rawKeyframes)) {
      const entries: KeyframeEntry[] = list.map((kf) => {
        const sec = resolveAirSeconds(kf.at, input.fps, 0);
        return kf.easing !== undefined ? [sec, kf.value, kf.easing] : [sec, kf.value];
      });
      mergePropertyEntries(tracks, prop, entries);
    }
  }

  let transitionIn = input.transitionIn;
  if (isMotionDescriptor(transitionIn)) {
    applyEnterMotion(tracks, transitionIn!, input.baseVisual, input.duration, input.fps);
    transitionIn = undefined;
  }

  let transitionOut = input.transitionOut;
  if (isMotionDescriptor(transitionOut)) {
    applyExitMotion(tracks, transitionOut!, input.baseVisual, input.duration, input.fps);
    transitionOut = undefined;
  }

  let keyframes: KeyframeMap | undefined;
  if (tracks.size > 0) {
    const map: Record<string, readonly KeyframeEntry[]> = {};
    for (const [prop, entries] of tracks) {
      map[prop] = entries;
    }
    keyframes = map;
  }

  return {
    ...(keyframes ? { keyframes } : {}),
    ...(transitionIn ? { transitionIn } : {}),
    ...(transitionOut ? { transitionOut } : {}),
  };
}

/** Resolves an AIR `motionRef` preset/manifest entry onto keyframes, transform, and effects. */
export function resolveAirMotionBindings(
  motionRef: string | undefined,
  registry: MotionRegistry | undefined,
  fps: number,
  duration: number,
): {
  readonly keyframes?: Readonly<Record<string, readonly { readonly at: AirTimeValue; readonly value: unknown; readonly easing?: string }[]>>;
  readonly transform?: Readonly<Record<string, unknown>>;
  readonly effects?: readonly LowerableEffectLike[];
} | null {
  if (!motionRef) return null;
  const spec = resolveMotionSpec(motionRef, registry);
  if (!spec) {
    throw createError(ErrorCode.CC3007, {
      kind: "motion",
      id: motionRef,
      available: registry?.list().join(", ") || "bounce, float, popIn, fadeIn, slideUp, squashStretch",
    });
  }
  const rawKeyframes: Record<string, readonly { readonly at: AirTimeValue; readonly value: unknown; readonly easing?: string }[]> = {};
  if (spec.keyframes) {
    for (const [prop, entries] of Object.entries(spec.keyframes)) {
      rawKeyframes[prop] = entries.map((entry) => {
        if (Array.isArray(entry)) {
          const [t, val, easing] = entry as [number | string, unknown, string?];
          const atNum = typeof t === "number" ? Math.max(0, t) * Math.max(0.001, duration) : resolveAirSeconds(t, fps, 0);
          return { at: atNum, value: val, ...(easing ? { easing } : spec.easing ? { easing: spec.easing } : {}) };
        }
        const rec = entry as { at?: number | string; value: unknown; easing?: string };
        return {
          at: resolveAirSeconds(rec.at, fps, 0),
          value: rec.value,
          ...(rec.easing ? { easing: rec.easing } : spec.easing ? { easing: spec.easing } : {}),
        };
      });
    }
  }
  return {
    ...(Object.keys(rawKeyframes).length > 0 ? { keyframes: rawKeyframes } : {}),
    ...(spec.transform ? { transform: spec.transform as Readonly<Record<string, unknown>> } : {}),
    ...(spec.effects ? { effects: spec.effects as unknown as readonly LowerableEffectLike[] } : {}),
  };
}

interface LowerableEffectLike {
  readonly name: string;
  readonly enabled?: boolean;
  readonly params?: Readonly<Record<string, unknown>>;
}
