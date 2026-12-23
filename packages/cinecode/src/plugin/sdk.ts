import type {
  CinecodePlugin,
  HookHandler,
  HookName,
  PluginKind,
  PluginManifest,
} from "./types.js";

import { CINECODE_VERSION } from "../version.js";
import { PLUGIN_API_VERSION } from "../contracts.js";
export { PLUGIN_API_VERSION };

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
 * import { audioPlugin } from "cinecode";
 * export default audioPlugin("limiter", "1.0.0", {});
 * ```
 */
export function audioPlugin(name: string, version: string, hooks: CinecodePlugin["hooks"]): CinecodePlugin {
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

export interface DeprecationCheckResult {
  isDeprecated: boolean;
  isIncompatible: boolean;
  message?: string;
  replacement?: string;
}

export function compareSemver(v1: string, v2: string): number {
  const parse = (v: string) => v.replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const p1 = parse(v1);
  const p2 = parse(v2);
  for (let i = 0; i < 3; i++) {
    const diff = (p1[i] ?? 0) - (p2[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function checkPluginDeprecation(
  manifest: PluginManifest,
  currentEngineVersion = CINECODE_VERSION,
): DeprecationCheckResult {
  let isDeprecated = false;
  let isIncompatible = false;
  let message: string | undefined;

  if (manifest.deprecated) {
    isDeprecated = true;
    message = typeof manifest.deprecated === "string" ? manifest.deprecated : `Plugin '${manifest.name}' is deprecated.`;
  }

  if (manifest.minEngineVersion && compareSemver(currentEngineVersion, manifest.minEngineVersion) < 0) {
    isIncompatible = true;
    message = `Plugin '${manifest.name}' requires minimum engine version ${manifest.minEngineVersion}, but running ${currentEngineVersion}.`;
  }

  if (manifest.maxEngineVersion && compareSemver(currentEngineVersion, manifest.maxEngineVersion) > 0) {
    isIncompatible = true;
    message = `Plugin '${manifest.name}' only supports up to engine version ${manifest.maxEngineVersion}, but running ${currentEngineVersion}.`;
  }

  return {
    isDeprecated,
    isIncompatible,
    message,
    replacement: manifest.replacement,
  };
}

export function formatDeprecationNotice(manifest: PluginManifest, result: DeprecationCheckResult): string {
  const lines = [
    `┌────────────────────────────────────────────────────────┐`,
    `│ WARNING: Deprecated Plugin Detected                   │`,
    `│ Plugin: ${manifest.name.padEnd(46)} │`,
  ];
  if (result.message) lines.push(`│ ${result.message.padEnd(54)} │`);
  if (manifest.deprecatedSince) lines.push(`│ Deprecated since: ${manifest.deprecatedSince.padEnd(36)} │`);
  if (result.replacement) lines.push(`│ Recommended replacement: ${result.replacement.padEnd(29)} │`);
  lines.push(`└────────────────────────────────────────────────────────┘`);
  return lines.join("\n");
}
