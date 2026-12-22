import { basename, resolve } from "node:path";
import { CONFIG_FILENAMES } from "../../config/project.js";
import type { CinecodeConfig } from "../../core/types/index.js";
import {
  invalidateModuleTransitive,
  normalizeHmrTarget,
  recordReverseDep,
  type TransitiveInvalidationResult,
} from "../../loader/hmr-state.js";
import { isInsideDir } from "../../loader/resolve-specifier.js";
import type { ModuleGraph } from "../module-graph.js";

export interface ClassifiedChanges {
  readonly configFiles: readonly string[];
  readonly themeFiles?: readonly string[];
  readonly pluginFiles: readonly string[];
  readonly mediaFiles: readonly string[];
  readonly sourceFiles: readonly string[];
}

const CONFIG_NAME_SET = new Set<string>(CONFIG_FILENAMES as readonly string[]);

/** Splits changed paths into config, plugin, media, and source categories. */
export function classifyChanges(
  files: readonly string[],
  config: CinecodeConfig,
  rootDir: string,
  pluginSources: ReadonlyMap<string, string> = new Map(),
): ClassifiedChanges {
  const configFiles: string[] = [];
  const themeFiles: string[] = [];
  const pluginFiles: string[] = [];
  const mediaFiles: string[] = [];
  const sourceFiles: string[] = [];

  const themeFile = normalizeHmrTarget(resolve(rootDir, config.theme ?? "./cinecode.theme.ts"));
  const mediaRoot = resolve(rootDir, config.mediaDir ?? "./media");
  const sourcePluginsDir = resolve(rootDir, config.sourceDir ?? "./src", "plugins");
  const rootPluginsDir = resolve(rootDir, "plugins");
  const seen = new Set<string>();

  for (const rawFile of files) {
    const file = normalizeHmrTarget(rawFile);
    if (seen.has(file)) continue;
    seen.add(file);

    if (CONFIG_NAME_SET.has(basename(file))) {
      configFiles.push(file);
    } else if (file === themeFile) {
      themeFiles.push(file);
      sourceFiles.push(file);
    } else if (isInsideDir(mediaRoot, file)) {
      mediaFiles.push(file);
    } else if (
      pluginSources.has(file) ||
      isInsideDir(sourcePluginsDir, file) ||
      isInsideDir(rootPluginsDir, file)
    ) {
      pluginFiles.push(file);
    } else {
      sourceFiles.push(file);
    }
  }

  return { configFiles, themeFiles, pluginFiles, mediaFiles, sourceFiles };
}

/** Merges static fallback edges into the shared tracker and runs transitive BFS invalidation. */
export function invalidateTransitiveGraph(
  changedFiles: readonly string[],
  graph: ModuleGraph,
  rootDir: string,
): TransitiveInvalidationResult {
  for (const [child, parents] of graph.getStaticReverseDeps()) {
    if (!isInsideDir(rootDir, child)) continue;
    for (const parent of parents) {
      if (isInsideDir(rootDir, parent)) {
        recordReverseDep(child, parent);
      }
    }
  }
  return invalidateModuleTransitive(changedFiles);
}
