import type { Timeline, TrackKind } from "../types/tracks.js";
import type { InferredCinecodeConfig } from "../../config/zod-schema.js";
import { validateAuthoringConfig, assertNotCompositionExport } from "../../config/validator.js";

export interface ComponentDef<P> {
  readonly kind: "component";
  readonly name: string;
  readonly build: (props: P) => Timeline;
}

export function defineComponent<P = Record<string, unknown>>(name: string, build: (props: P) => Timeline): ComponentDef<P> {
  return { kind: "component", name, build };
}

export interface SoundDef<P> {
  readonly kind: "sound";
  readonly name: string;
  readonly duration?: number;
  readonly generate: (context: SoundContext, params: P) => void;
}

export interface SoundContext {
  readonly sampleRate: number;
  readonly channels: 1 | 2;
  readonly duration: number;
  readonly gain: number;
  readonly seed: number;
  readonly id: string;
  readonly startSample: number;
  readonly lengthSamples: number;
  readonly write: (sampleIndex: number, left: number, right?: number) => void;
}

export function defineSound<P = Record<string, unknown>>(
  name: string,
  generate: (context: SoundContext, params: P) => void,
  options?: { duration?: number },
): SoundDef<P> {
  return { kind: "sound", name, duration: options?.duration, generate };
}

const DEFINED_CONFIG_SYMBOL = Symbol.for("cinecode.definedConfig");

/**
 * Type-safe helper for cinecode.config.ts. Validates authoring options at definition time.
 */
export function defineConfig(config: InferredCinecodeConfig): InferredCinecodeConfig {
  assertNotCompositionExport(config);
  const { errors } = validateAuthoringConfig(config);
  if (errors.length > 0) throw errors[0];
  Object.defineProperty(config, DEFINED_CONFIG_SYMBOL, { value: true, enumerable: false, configurable: true });
  return config;
}

export function trackKind(value: "visual" | "audio"): TrackKind {
  return value;
}
