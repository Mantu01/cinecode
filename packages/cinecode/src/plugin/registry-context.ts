import { recordDegradation } from "../errors/degradations.js";
import { logger } from "../observability/logger.js";
import type { ExtensionRegistry } from "../extensions/index.js";
import type { EffectProcessor } from "../effects/engine.js";
import type { TransitionProcessor } from "../transitions/engine.js";
import type { HookName, PluginContext, RegisteredPlugin } from "./types.js";

export async function runWithHookTimeout(
  promise: Promise<void>,
  timeoutMs: number,
  pluginName: string,
  hook: HookName,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<void>((resolvePromise) => {
    timer = setTimeout(() => {
      recordDegradation({
        code: "CC8003",
        what: "plugin hook timeout",
        reason: `${pluginName} hook ${hook} exceeded ${timeoutMs}ms; continuing`,
        instead: "hook execution skipped",
      });
      resolvePromise();
    }, timeoutMs);
  });
  try {
    await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function buildPluginContext(params: {
  readonly entry: RegisteredPlugin;
  readonly extensionRegistry: ExtensionRegistry;
  readonly registerFeature: (featureName: string, pluginName: string, handler: unknown) => void;
  readonly getFeature: (featureName: string) => unknown;
}): PluginContext {
  const { entry, extensionRegistry, registerFeature, getFeature } = params;
  const pluginName = entry.plugin.manifest.name;
  return {
    options: entry.options,
    log: (message: string) => {
      logger.debug("plugin", `[plugin:${pluginName}] ${message}`);
    },
    registerEffect: (effect: EffectProcessor) => {
      registerFeature(effect.name, pluginName, effect);
      if (getFeature(effect.name) === effect) {
        extensionRegistry.slot<EffectProcessor>("effect").register(effect.name, effect);
      }
      extensionRegistry.slot<EffectProcessor>("effect").register(`${pluginName}/${effect.name}`, effect);
      extensionRegistry.slot<EffectProcessor>("effect").register(`${pluginName}:${effect.name}`, effect);
    },
    registerTransition: (transition: TransitionProcessor) => {
      registerFeature(transition.name, pluginName, transition);
      if (getFeature(transition.name) === transition) {
        extensionRegistry.slot<TransitionProcessor>("transition").register(transition.name, transition);
      }
      extensionRegistry.slot<TransitionProcessor>("transition").register(`${pluginName}/${transition.name}`, transition);
      extensionRegistry.slot<TransitionProcessor>("transition").register(`${pluginName}:${transition.name}`, transition);
    },
  };
}
