import type { Composition } from "../types/composition.js";
import type { VisualClip } from "../types/clips.js";

/**
 * Deterministic composition serialization: keys are emitted in sorted order so
 * the same composition always serializes identically.
 */
export function serializeComposition(composition: Composition, pretty = false): string {
  return JSON.stringify(sortKeys(composition), null, pretty ? 2 : undefined);
}

export function serializeClip(clip: VisualClip): string {
  return JSON.stringify(sortKeys(clip));
}

export function serializeStable(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) sorted[key] = sortKeys(record[key]);
    return sorted;
  }
  return value;
}
