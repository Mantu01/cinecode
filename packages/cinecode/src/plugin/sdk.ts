import type {
  CinecodePlugin,
  HookHandler,
  HookName,
  PluginKind,
  PluginManifest,
} from "./types.js";

/** Current plugin SDK contract version checked by the plugin loader. */
export const PLUGIN_API_VERSION = "1.0.0";

export interface DefinePluginInput {
  readonly manifest: PluginManifest;
  readonly hooks?: CinecodePlugin["hooks"];
  readonly setup?: CinecodePlugin["setup"];
  readonly teardown?: CinecodePlugin["teardown"];
}

/**
 * Authoring helper for plugin authors. Gives full type inference on
 * manifests, hooks, and lifecycle.
 *
 * @example
 * ```ts
 * import { definePlugin, PLUGIN_API_VERSION } from "cinecode";
 * export default definePlugin({
 *   manifest: { name: "hello", version: "1.0.0", kind: "effect", apiVersion: `^${PLUGIN_API_VERSION}` },
 * });
 * ```
 */
export function definePlugin(input: DefinePluginInput): CinecodePlugin {
  return { manifest: input.manifest, hooks: input.hooks, setup: input.setup, teardown: input.teardown };
}

/**
 * Identity helper providing static typing for a plugin manifest.
 *
 * @example
 * ```ts
 * import { defineManifest } from "cinecode";
 * const manifest = defineManifest({ name: "hello", version: "1.0.0", kind: "effect" });
 * ```
 */
export function defineManifest(manifest: PluginManifest): PluginManifest {
  return manifest;
}

/**
 * Typed tuple constructor for registering a named plugin lifecycle hook.
 *
 * @example
 * ```ts
 * import { hook } from "cinecode";
 * const entry = hook("beforeRender", () => {});
 * ```
 */
export function hook<K extends HookName>(name: K, handler: HookHandler<K>): { readonly hook: K; readonly handler: HookHandler<K> } {
  return { hook: name, handler };
}

/**
 * Creates an effect plugin from a name, version, and hook handlers.
 *
 * @example
 * ```ts
 * import { effectPlugin } from "cinecode";
 * export default effectPlugin("vignette-plus", "1.0.0", {});
 * ```
 */
export function effectPlugin(name: string, version: string, hooks: CinecodePlugin["hooks"]): CinecodePlugin {
  return definePlugin({ manifest: { name, version, kind: "effect" }, hooks });
}

/**
 * Creates a transition plugin from a name, version, and hook handlers.
 *
 * @example
 * ```ts
 * import { transitionPlugin } from "cinecode";
 * export default transitionPlugin("swipe", "1.0.0", {});
 * ```
 */
export function transitionPlugin(name: string, version: string, hooks: CinecodePlugin["hooks"]): CinecodePlugin {
  return definePlugin({ manifest: { name, version, kind: "transition" }, hooks });
}

/**
 * Creates an audio processor plugin from a name, version, and hook handlers.
 *
 * @example
 * ```ts
 * import { audioProcessorPlugin } from "cinecode";
 * export default audioProcessorPlugin("limiter", "1.0.0", {});
 * ```
 */
export function audioProcessorPlugin(name: string, version: string, hooks: CinecodePlugin["hooks"]): CinecodePlugin {
  return definePlugin({ manifest: { name, version, kind: "audioProcessor" }, hooks });
}

/**
 * Creates a CLI command plugin from a name, version, and hook handlers.
 *
 * @example
 * ```ts
 * import { commandPlugin } from "cinecode";
 * export default commandPlugin("export-srt", "1.0.0", {});
 * ```
 */
export function commandPlugin(name: string, version: string, hooks: CinecodePlugin["hooks"]): CinecodePlugin {
  return definePlugin({ manifest: { name, version, kind: "command" }, hooks });
}

export const PLUGIN_KINDS: readonly PluginKind[] = [
  "effect",
  "transition",
  "audioProcessor",
  "mediaSource",
  "renderer",
  "command",
  "encoder",
  "decoder",
  "imageProcessor",
];
