import { createHash } from "node:crypto";
import type { AirDocument } from "./schema.js";

function normalizeValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "number") {
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeValue(item));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    const keys = Object.keys(value as Record<string, unknown>).sort();
    for (const key of keys) {
      if (key === "$schema") continue;
      const val = (value as Record<string, unknown>)[key];
      if (val !== undefined) {
        out[key] = normalizeValue(val);
      }
    }
    return out;
  }
  return value;
}

export function canonicalizeAir(air: AirDocument): string {
  return JSON.stringify(normalizeValue(air));
}

export function irHash(air: AirDocument): string {
  return createHash("sha256").update(canonicalizeAir(air)).digest("hex");
}
