import type { AudioBuffer } from "../../audio/types.js";
import type { AnyTrack, Timeline, TrackKind } from "../types/tracks.js";
import type { Clip, Composition, MainManifest } from "../types/index.js";
import type { InferredCinecodeConfig } from "../../config/zod-schema.js";
import { validateConfigWithZod } from "../../config/zod-schema.js";
import { validateAuthoringConfig, assertNotCompositionExport } from "../../config/validator.js";
import { containsEnvPlaceholder, DEFERRED_ENV_CONFIG_SYMBOL } from "../../config/envsubst.js";
import { ErrorCode } from "../../errors/code-enum.js";
import { brandDefinition } from "../../manifest/brands.js";
import { deepFreezeManifest, validateMainDefinition } from "../../manifest/contract.js";
import type { ComponentRegistry } from "./component-registry.js";

export interface ComponentDefOptions {
  readonly timeStep?: number;
  readonly holdFrames?: number;
  readonly timeScale?: number;
  readonly compositing?: "passthrough" | "isolated";
  readonly registry?: ComponentRegistry;
}

export type ComponentViewBuilder<P> = (props: P) => Timeline | Clip | readonly Clip[];
export type ComponentViews<P> = Readonly<Record<string, ComponentViewBuilder<P> | Timeline | Clip | readonly Clip[]>>;

export interface ComponentDef<P> {
  readonly kind: "component";
  readonly name: string;
  readonly build: (props: P) => Timeline;
  readonly views?: ComponentViews<P>;
  readonly defaultAngle?: string;
  readonly timeStep?: number;
  readonly holdFrames?: number;
  readonly timeScale?: number;
  readonly compositing?: "passthrough" | "isolated";
}

function coerceComponentTimeline(built: unknown, label: string): Timeline {
  if (built && typeof built === "object") {
    if ("tracks" in built && Array.isArray((built as Timeline).tracks)) {
      return built as Timeline;
    }
    if ("rootTimeline" in built && (built as { rootTimeline?: unknown }).rootTimeline) {
      return (built as { rootTimeline: Timeline }).rootTimeline;
    }
    if ("node" in built && "for" in built) {
      const inner = (built as { node: unknown }).node;
      return { name: label, tracks: [{ name: label, kind: "visual", clips: [inner as import("../types/clips.js").VisualClip] }] };
    }
    if ("type" in built) {
      return { name: label, tracks: [{ name: label, kind: "visual", clips: [built as import("../types/clips.js").VisualClip] }] };
    }
  }
  if (Array.isArray(built)) {
    const clips = built.map((c) => (c && typeof c === "object" && "node" in c ? (c as { node: unknown }).node : c)) as import("../types/clips.js").VisualClip[];
    return { name: label, tracks: [{ name: label, kind: "visual", clips }] };
  }
  return { name: label, tracks: [] };
}

export function defineComponent<P = Record<string, unknown>>(
  name: string,
  buildOrViews: ((props: P) => Timeline | Clip | readonly Clip[]) | ComponentViews<P>,
  options: ComponentDefOptions & { readonly defaultAngle?: string } = {},
): ComponentDef<P> {
  const { registry, defaultAngle = "front", ...meta } = options;
  const isViewMap = typeof buildOrViews === "object" && buildOrViews !== null;
  const viewsMap = isViewMap ? (buildOrViews as ComponentViews<P>) : undefined;
  const build = (props: P): Timeline => {
    if (!viewsMap) {
      const out = (buildOrViews as (p: P) => unknown)(props);
      return coerceComponentTimeline(out, name);
    }
    const keys = Object.keys(viewsMap);
    const chosen = viewsMap[defaultAngle] ?? viewsMap.front ?? (keys[0] ? viewsMap[keys[0]] : undefined);
    const raw = typeof chosen === "function" ? (chosen as ComponentViewBuilder<P>)(props) : chosen;
    return coerceComponentTimeline(raw, `${name}:${defaultAngle}`);
  };
  const def: ComponentDef<P> = {
    kind: "component",
    name,
    build,
    ...(viewsMap ? { views: viewsMap, defaultAngle } : {}),
    ...meta,
  };
  if (registry) registry.register(def);
  return def;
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

export interface CharacterDef<P = Record<string, unknown>> {
  readonly kind: "character";
  readonly id?: string;
  readonly name?: string;
  readonly componentId?: string;
  readonly rigRoot?: string;
  readonly mouthVisemes?: readonly string[] | Readonly<Record<string, string>>;
  readonly assetTags?: readonly string[];
  readonly motionRefs?: readonly string[];
  readonly build?: (props: P) => Timeline | Composition | Clip | readonly Clip[];
  readonly props?: P;
}

export interface MotionDef {
  readonly kind: "motion";
  readonly id?: string;
  readonly name?: string;
  readonly preset?: string;
  readonly transform?: Record<string, unknown>;
  readonly effects?: readonly Record<string, unknown>[];
  readonly keyframes?: Record<string, unknown>;
  readonly duration?: number | string;
  readonly easing?: string;
  readonly props?: Record<string, unknown>;
}

/**
 * Defines and brands a reusable character rig descriptor for manifest `characters` entries.
 */
export function defineCharacter<P = Record<string, unknown>>(
  def: Omit<CharacterDef<P>, "kind">,
): CharacterDef<P> {
  return brandDefinition({ kind: "character", ...def }, "character");
}

/**
 * Defines and brands a reusable motion preset descriptor for manifest `motions` entries.
 */
export function defineMotion(def: Omit<MotionDef, "kind">): MotionDef {
  return brandDefinition({ kind: "motion", ...def }, "motion");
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

function stripEnvLeafValues(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripEnvLeafValues);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (typeof child === "string" && containsEnvPlaceholder(child)) continue;
      out[key] = stripEnvLeafValues(child);
    }
    return out;
  }
  return value;
}

/**
 * Type-safe helper for cinecode.config.ts. Validates authoring options at definition time,
 * deferring strict scalar value/bounds checks when `${ENV}` placeholders require runtime substitution.
 */
export function defineConfig(config: InferredCinecodeConfig): InferredCinecodeConfig {
  assertNotCompositionExport(config);
  if (containsEnvPlaceholder(config)) {
    const structural = validateConfigWithZod(stripEnvLeafValues(config));
    const hasUnknownKeys = structural.errors.some((issue) => issue.code === "unrecognized_keys");
    if (hasUnknownKeys) {
      const { errors } = validateAuthoringConfig(stripEnvLeafValues(config) as Record<string, unknown>);
      const keyError = errors.find((err) => err.code === ErrorCode.CC1002);
      if (keyError) throw keyError;
    }
    Object.defineProperty(config, DEFERRED_ENV_CONFIG_SYMBOL, { value: true, enumerable: false, configurable: true });
    return config;
  }
  const { errors } = validateAuthoringConfig(config);
  if (errors.length > 0) throw errors[0];
  Object.defineProperty(config, DEFINED_CONFIG_SYMBOL, { value: true, enumerable: false, configurable: true });
  return config;
}

export function trackKind(value: "visual" | "audio"): TrackKind {
  return value;
}
