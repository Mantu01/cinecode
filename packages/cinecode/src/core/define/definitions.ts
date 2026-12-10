import type { AudioBuffer } from "../../audio/types.js";
import type { AnyTrack, Timeline, TrackKind } from "../types/tracks.js";
import type { Clip, Composition, MainManifest } from "../types/index.js";
import type { InferredCinecodeConfig } from "../../config/zod-schema.js";
import { validateAuthoringConfig, assertNotCompositionExport } from "../../config/validator.js";
import { brandDefinition } from "../../manifest/brands.js";
import { deepFreezeManifest, validateMainDefinition } from "../../manifest/contract.js";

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

export interface SceneDef<P = Record<string, unknown>> {
  readonly kind: "scene";
  readonly name: string;
  readonly duration?: number | string;
  readonly build: (props: P) => Timeline | Composition | Clip | readonly Clip[];
}

export interface SceneDefOptions<P = Record<string, unknown>> {
  readonly name?: string;
  readonly duration?: number | string;
  readonly build: (props: P) => Timeline | Composition | Clip | readonly Clip[];
}

export interface ImageBuildContext {
  readonly width: number;
  readonly height: number;
  readonly baseWidth: number;
  readonly baseHeight: number;
  readonly name?: string;
  readonly seed: number;
}

export interface ImageDef<C = ImageBuildContext> {
  readonly kind: "image";
  readonly width?: number;
  readonly height?: number;
  readonly background?: string;
  readonly build: (context: C) => Clip | readonly Clip[];
}

export interface ImageDefOptions<C = ImageBuildContext> {
  readonly width?: number;
  readonly height?: number;
  readonly background?: string;
  readonly build: (context: C) => Clip | readonly Clip[];
}

export interface AudioBuildContext {
  readonly sampleRate: number;
  readonly channels: 1 | 2;
  readonly duration: number;
  readonly gain: number;
  readonly seed: number;
  readonly id: string;
}

export interface AudioDef {
  readonly kind: "audio";
  readonly src?: string;
  readonly sampleRate?: number;
  readonly channels?: 1 | 2;
  readonly duration?: number;
  readonly gain?: number;
  readonly build?: (context: AudioBuildContext) => AudioBuffer | Promise<AudioBuffer>;
  readonly generate?: (context: SoundContext, params: unknown) => void;
}

export type AudioDefInput =
  | ((context: AudioBuildContext) => AudioBuffer | Promise<AudioBuffer>)
  | {
      readonly src?: string;
      readonly sampleRate?: number;
      readonly channels?: 1 | 2;
      readonly duration?: number;
      readonly gain?: number;
      readonly build?: (context: AudioBuildContext) => AudioBuffer | Promise<AudioBuffer>;
      readonly generate?: (context: SoundContext, params: unknown) => void;
    };

export interface TimelineDefInput {
  readonly id?: string;
  readonly name?: string;
  readonly tracks: readonly AnyTrack[];
  readonly offset?: number | string;
  readonly speed?: number;
  readonly duration?: number | string;
}

/**
 * Type-safe helper for main.ts. Validates, brands, and freezes the manifest collections.
 */
export function defineMain<T extends MainManifest>(manifest: T): Readonly<T> {
  const validated = validateMainDefinition(manifest) as T;
  brandDefinition(validated as object, "main");
  return deepFreezeManifest(validated);
}

/**
 * Brands a timeline object, builder descriptor, or timeline factory function for manifest consumption.
 */
export function defineTimeline<
  T extends
    | Timeline
    | TimelineDefInput
    | ((props?: Record<string, unknown>) => Timeline)
    | { readonly kind?: "timeline"; readonly build: (props?: Record<string, unknown>) => Timeline },
>(input: T): T {
  if (typeof input === "object" && input !== null && !("tracks" in input) && "build" in input) {
    const wrapped = { ...input, kind: "timeline" as const };
    return brandDefinition(wrapped as object, "timeline") as unknown as T;
  }
  const normalized =
    typeof input === "object" && input !== null && "id" in input && !("name" in input) && typeof input.id === "string"
      ? { ...input, name: input.id }
      : input;
  return brandDefinition(normalized as object, "timeline") as T;
}

/**
 * Defines and brands a reusable manifest scene from an options object or `(name, build, options)`.
 */
export function defineScene<P = Record<string, unknown>>(
  nameOrDef: string | SceneDefOptions<P> | ((props: P) => Timeline | Composition | Clip | readonly Clip[]),
  buildOrOptions?: ((props: P) => Timeline | Composition | Clip | readonly Clip[]) | { readonly duration?: number | string },
  options?: { readonly duration?: number | string },
): SceneDef<P> {
  let resolved: SceneDef<P>;
  if (typeof nameOrDef === "function") {
    const opts = typeof buildOrOptions === "object" && buildOrOptions !== null ? buildOrOptions : undefined;
    resolved = {
      kind: "scene",
      name: nameOrDef.name || "scene",
      ...(opts?.duration !== undefined ? { duration: opts.duration } : {}),
      build: nameOrDef,
    };
  } else if (typeof nameOrDef === "string") {
    const build = typeof buildOrOptions === "function" ? buildOrOptions : () => ({ tracks: [] });
    resolved = {
      kind: "scene",
      name: nameOrDef,
      ...(options?.duration !== undefined ? { duration: options.duration } : {}),
      build,
    };
  } else {
    resolved = {
      kind: "scene",
      name: nameOrDef.name ?? "scene",
      ...(nameOrDef.duration !== undefined ? { duration: nameOrDef.duration } : {}),
      build: nameOrDef.build,
    };
  }
  return brandDefinition(resolved, "scene");
}

/**
 * Defines and brands a still-image generator for manifest `images` entries.
 */
export function defineImage<C = ImageBuildContext>(
  buildOrDef: ((context: C) => Clip | readonly Clip[]) | ImageDefOptions<C>,
): ImageDef<C> {
  const resolved: ImageDef<C> =
    typeof buildOrDef === "function"
      ? { kind: "image", build: buildOrDef }
      : {
          kind: "image",
          build: buildOrDef.build,
          ...(buildOrDef.width !== undefined ? { width: buildOrDef.width } : {}),
          ...(buildOrDef.height !== undefined ? { height: buildOrDef.height } : {}),
          ...(buildOrDef.background !== undefined ? { background: buildOrDef.background } : {}),
        };
  return brandDefinition(resolved, "image");
}

/**
 * Defines and brands a procedural or file-backed audio generator for manifest `audio` entries.
 */
export function defineAudio(def: AudioDefInput): AudioDef {
  const resolved: AudioDef =
    typeof def === "function"
      ? { kind: "audio", build: def }
      : {
          kind: "audio",
          ...(def.src !== undefined ? { src: def.src } : {}),
          ...(def.sampleRate !== undefined ? { sampleRate: def.sampleRate } : {}),
          ...(def.channels !== undefined ? { channels: def.channels } : {}),
          ...(def.duration !== undefined ? { duration: def.duration } : {}),
          ...(def.gain !== undefined ? { gain: def.gain } : {}),
          ...(def.build !== undefined ? { build: def.build } : {}),
          ...(def.generate !== undefined ? { generate: def.generate } : {}),
        };
  return brandDefinition(resolved, "audio");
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
