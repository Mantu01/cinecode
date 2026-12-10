import fs from "node:fs";
import path from "node:path";
import { getPluginRegistry } from "./registry.js";
import { loadPluginFromFile } from "./loader.js";
import { invalidateModuleTransitive, invalidateUserModules } from "../loader/index.js";
import { logger } from "../observability/logger.js";

export interface PluginWatcherOptions {
  readonly rootDir?: string;
  onReload?: (pluginId: string) => void;
  onError?: (pluginId: string, error: unknown) => void;
  broadcastHmr?: (event: { type: string; pluginId: string }) => void;
}

interface WatchedPluginEntry {
  readonly watcher: fs.FSWatcher;
  timer?: NodeJS.Timeout;
}

export class PluginHotReloader {
  private watchers = new Map<string, WatchedPluginEntry>();
  private readonly options: PluginWatcherOptions;
  private closed = false;

  constructor(options: PluginWatcherOptions = {}) {
    this.options = options;
  }

  public watchPlugin(pluginId: string, filePath: string): void {
    const resolved = path.resolve(filePath);
    if (this.watchers.has(pluginId)) {
      this.unwatchPlugin(pluginId);
    }

    if (this.closed || !fs.existsSync(resolved)) return;

    try {
      const entry: WatchedPluginEntry = {
        watcher: fs.watch(resolved, () => {
          if (entry.timer) clearTimeout(entry.timer);
          entry.timer = setTimeout(async () => {
            entry.timer = undefined;
            if (!this.closed && this.watchers.has(pluginId)) {
              await this.reloadPlugin(pluginId, resolved);
            }
          }, 100);
        }),
      };
      this.watchers.set(pluginId, entry);
    // Note: handled: best-effort operation; failure is non-fatal
    } catch {
      // Note: watcher setup failure should not throw
    }
  }

  public unwatchPlugin(pluginId: string): void {
    const entry = this.watchers.get(pluginId);
    if (entry) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.watcher.close();
      this.watchers.delete(pluginId);
    }
  }

  public async reloadPlugin(pluginId: string, filePath: string): Promise<boolean> {
    const resolved = path.resolve(filePath);
    const registry = getPluginRegistry();
    const existing = registry.get(pluginId);

    try {
      invalidateModuleTransitive([resolved]);
      invalidateUserModules([resolved]);
      const freshPlugin = await loadPluginFromFile(resolved, {
        rootDir: this.options.rootDir,
      });

      if (existing) {
        try {
          await existing.plugin.teardown?.({
            options: existing.options,
            log: (msg: string) => logger.debug("plugin", `[Plugin:${pluginId}] ${msg}`),
          });
        // Note: handled: best-effort operation; failure is non-fatal
        } catch {
          // Note: plugin teardown error must not abort hot-reload
        }
      }

      registry.register(freshPlugin, existing?.options || {}, resolved);
      await registry.init();

      const resolvedId = freshPlugin.manifest.name;
      this.options.broadcastHmr?.({ type: "plugin:reloaded", pluginId: resolvedId });
      this.options.onReload?.(resolvedId);
      return true;
    } catch (err) {
      logger.error("plugin", `[Plugin:${pluginId}] Hot-reload failed:`, { error: String(err) });
      this.options.onError?.(pluginId, err);
      return false;
    }
  }

  public closeAll(): void {
    this.closed = true;
    for (const entry of this.watchers.values()) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.watcher.close();
    }
    this.watchers.clear();
  }
}
