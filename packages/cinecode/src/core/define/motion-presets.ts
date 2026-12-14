import type { EffectRef, KeyframeMap, Transform } from "../types/index.js";
import type { MotionEntry } from "../types/manifest.js";
import type { MotionDef } from "./definitions.js";

export type MotionPresetName = "bounce" | "float" | "popIn" | "fadeIn" | "slideUp" | "squashStretch";

export interface ResolvedMotionSpec {
  readonly preset?: string;
  readonly transform?: Partial<Transform>;
  readonly effects?: readonly EffectRef[];
  readonly keyframes?: KeyframeMap;
  readonly easing?: string;
}

const BUILTIN_MOTION_PRESETS: Readonly<Record<string, ResolvedMotionSpec>> = {
  bounce: {
    easing: "easeOutBounce",
    keyframes: {
      y: [
        [0, -24, "easeOut"],
        [0.45, 0, "easeInOut"],
        [0.7, -8, "easeOut"],
        [1, 0],
      ],
    },
  },
  float: {
    keyframes: {
      y: [
        [0, 0, "easeInOut"],
        [0.5, -12, "easeInOut"],
        [1, 0, "easeInOut"],
      ],
    },
  },
  popIn: {
    easing: "easeOutBack",
    keyframes: {
      scale: [
        [0, 0.25, "easeOutBack"],
        [0.35, 1.05, "easeOut"],
        [0.6, 1],
      ],
      opacity: [
        [0, 0, "easeOut"],
        [0.2, 1],
      ],
    },
  },
  fadeIn: {
    keyframes: {
      opacity: [
        [0, 0, "easeOut"],
        [0.4, 1],
      ],
    },
  },
  slideUp: {
    keyframes: {
      y: [
        [0, 36, "easeOutCubic"],
        [0.45, 0],
      ],
      opacity: [
        [0, 0, "easeOut"],
        [0.3, 1],
      ],
    },
  },
  squashStretch: {
    keyframes: {
      scaleX: [
        [0, 1.18, "easeOut"],
        [0.3, 0.9, "easeInOut"],
        [0.65, 1],
      ],
      scaleY: [
        [0, 0.84, "easeOut"],
        [0.3, 1.12, "easeInOut"],
        [0.65, 1],
      ],
    },
  },
};

export type MotionSource = MotionEntry | MotionDef;

export class MotionRegistry {
  private readonly entries = new Map<string, MotionSource>();

  constructor(initial: readonly MotionSource[] = []) {
    for (const item of initial) this.register(item);
  }

  register(entry: MotionSource): this {
    const id = entry.id ?? (entry as { name?: string }).name;
    if (id) this.entries.set(id.toLowerCase(), entry);
    return this;
  }

  resolve(ref: string): MotionSource | undefined {
    return this.entries.get(ref.toLowerCase());
  }

  list(): readonly string[] {
    return [...this.entries.keys()].sort();
  }
}

export function createMotionRegistry(initial: readonly MotionSource[] = []): MotionRegistry {
  return new MotionRegistry(initial);
}

export function resolveMotionSpec(
  refOrPreset: string,
  registry?: MotionRegistry,
): ResolvedMotionSpec | null {
  const entry = registry?.resolve(refOrPreset);
  const presetKey = entry?.preset ?? refOrPreset;
  const presetSpec = BUILTIN_MOTION_PRESETS[presetKey];
  if (!entry && !presetSpec) return null;
  const entryKf = entry?.keyframes as KeyframeMap | undefined;
  const entryEffects = entry?.effects as readonly EffectRef[] | undefined;
  const entryTransform = entry?.transform as Partial<Transform> | undefined;
  return {
    ...(entry?.preset ?? (presetSpec ? presetKey : undefined) ? { preset: entry?.preset ?? presetKey } : {}),
    ...(presetSpec?.transform || entryTransform ? { transform: { ...(presetSpec?.transform ?? {}), ...(entryTransform ?? {}) } } : {}),
    ...(presetSpec?.effects || entryEffects ? { effects: [...(presetSpec?.effects ?? []), ...(entryEffects ?? [])] } : {}),
    ...(presetSpec?.keyframes || entryKf ? { keyframes: { ...(presetSpec?.keyframes ?? {}), ...(entryKf ?? {}) } } : {}),
    ...(entry?.easing ?? presetSpec?.easing ? { easing: entry?.easing ?? presetSpec?.easing } : {}),
  };
}
