import type { EffectRef, KeyframeMap, Transform } from "../types/index.js";
import type { MotionEntry } from "../types/manifest.js";
import type { MotionDef } from "./definitions.js";

export type MotionPresetName = string;

export interface ResolvedMotionSpec {
  readonly preset?: string;
  readonly transform?: Partial<Transform>;
  readonly effects?: readonly EffectRef[];
  readonly keyframes?: KeyframeMap;
  readonly easing?: string;
}

export type MotionSource = MotionEntry | MotionDef;

/** Project-scoped registry of authored `defineMotion` / manifest motion specs. */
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

export function motionSet(initial: readonly MotionSource[] = []): MotionRegistry {
  return new MotionRegistry(initial);
}

/** Resolves a registered motion id from `MotionRegistry` into keyframes, transform, and effects. */
export function resolveMotion(
  ref: string,
  registry?: MotionRegistry,
): ResolvedMotionSpec | null {
  const entry = registry?.resolve(ref);
  if (!entry) return null;
  const entryKf = entry.keyframes as KeyframeMap | undefined;
  const entryEffects = entry.effects as readonly EffectRef[] | undefined;
  const entryTransform = entry.transform as Partial<Transform> | undefined;
  return {
    ...(entry.preset ? { preset: entry.preset } : {}),
    ...(entryTransform ? { transform: entryTransform } : {}),
    ...(entryEffects ? { effects: entryEffects } : {}),
    ...(entryKf ? { keyframes: entryKf } : {}),
    ...(entry.easing ? { easing: entry.easing } : {}),
  };
}
