import { createError, ErrorCode } from "../errors/codes.js";
import type { ExtensionRegistry } from "../extensions/index.js";
import type { EffectProcessor } from "../effects/engine.js";
import type { TransitionProcessor } from "../transitions/engine.js";
import { HOOK_NAMES } from "./types.js";
import type { CinecodePlugin, HookDataMap, HookName } from "./types.js";

export const CINECODE_PLUGIN_API_MAJOR = 1;

export function normalizeHandlers<K extends HookName>(
  value: CinecodePlugin["hooks"] extends undefined ? undefined : NonNullable<CinecodePlugin["hooks"]>[K],
): readonly ((data: HookDataMap[K]) => void | Promise<void>)[] {
  if (!value) return [];
  return Array.isArray(value)
    ? (value as readonly ((data: HookDataMap[K]) => void | Promise<void>)[])
    : [value as (data: HookDataMap[K]) => void | Promise<void>];
}

export function assertFrameCapability(plugin: CinecodePlugin): void {
  const permissions = plugin.manifest.permissions;
  if (permissions && !permissions.includes("frame:process")) {
    throw createError(ErrorCode.CC8002, {
      plugin: plugin.manifest.name,
      reason: "plugin registers frame processors but its permissions do not include frame:process",
    });
  }
}

export function registerPluginExtensions(
  registry: ExtensionRegistry,
  plugin: CinecodePlugin,
  effects: readonly string[] = (plugin.effects ?? []).map((effect) => effect.name),
  transitions: readonly string[] = (plugin.transitions ?? []).map((transition) => transition.name),
): void {
  const name = plugin.manifest.name;
  const selectedEffects = new Set(effects);
  const selectedTransitions = new Set(transitions);
  for (const effect of plugin.effects ?? []) {
    const slot = registry.slot<EffectProcessor>("effect");
    if (selectedEffects.has(effect.name)) slot.register(effect.name, effect);
    slot.register(`${name}/${effect.name}`, effect);
    slot.register(`${name}:${effect.name}`, effect);
  }
  for (const transition of plugin.transitions ?? []) {
    const slot = registry.slot<TransitionProcessor>("transition");
    if (selectedTransitions.has(transition.name)) slot.register(transition.name, transition);
    slot.register(`${name}/${transition.name}`, transition);
    slot.register(`${name}:${transition.name}`, transition);
  }
}

export function validatePluginManifest(plugin: CinecodePlugin): string {
  const name = plugin.manifest?.name;
  if (!name || typeof name !== "string") {
    throw createError(ErrorCode.CC8002, { plugin: String(name ?? "unknown"), reason: "manifest.name must be a non-empty string" });
  }
  if (!plugin.manifest.version || typeof plugin.manifest.version !== "string") {
    throw createError(ErrorCode.CC8002, { plugin: name, reason: "manifest.version must be a semver string" });
  }
  if (!plugin.manifest.kind || typeof plugin.manifest.kind !== "string") {
    throw createError(ErrorCode.CC8002, { plugin: name, reason: "manifest.kind must be a plugin kind" });
  }
  if (plugin.manifest.apiVersion) {
    const major = Number.parseInt(plugin.manifest.apiVersion.split(".")[0] ?? "", 10);
    if (Number.isFinite(major) && major > CINECODE_PLUGIN_API_MAJOR) {
      throw createError(ErrorCode.CC8002, {
        plugin: name,
        reason: `plugin API major ${major} is newer than supported major ${CINECODE_PLUGIN_API_MAJOR}. Upgrade Cinecode or use a compatible plugin.`,
      });
    }
  }
  if (typeof plugin.setup !== "undefined" && typeof plugin.setup !== "function") {
    throw createError(ErrorCode.CC8002, { plugin: name, reason: "setup must be a function when present" });
  }
  if (typeof plugin.teardown !== "undefined" && typeof plugin.teardown !== "function") {
    throw createError(ErrorCode.CC8002, { plugin: name, reason: "teardown must be a function when present" });
  }
  if (plugin.hooks) {
    for (const key of Object.keys(plugin.hooks)) {
      if (!(HOOK_NAMES as readonly string[]).includes(key)) {
        throw createError(ErrorCode.CC8002, { plugin: name, reason: `unknown hook "${key}"` });
      }
    }
  }
  return name;
}
