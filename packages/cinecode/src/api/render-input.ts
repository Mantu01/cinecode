import { resolve } from "node:path";
import type { CinecodeConfig, Composition } from "../core/types/index.js";
import { normalizeConfig } from "../config/schema.js";
import { validateComposition } from "../core/validation/index.js";
import { compileAir, type AirDocument } from "../ir/index.js";
import { createError, ErrorCode } from "../errors/index.js";
import { createProjectResolver } from "../cli/resolve/project-resolver.js";
import { runValidation } from "../cli/gate/validation-engine.js";
import { getPluginRegistry } from "../plugin/registry.js";
import { loadProjectPlugins } from "../plugin/loader.js";
import type { RenderApiOptions } from "./render.js";

export interface ResolvedApiTarget {
  readonly target: Composition;
  readonly root: string;
  readonly configPath: string;
  readonly manifestPath: string;
  readonly mode: "file" | "project";
  readonly config: CinecodeConfig;
  readonly roots: { project: string; source: string; media: string; output: string; cache: string };
  readonly explicit: ReadonlySet<string>;
}

export async function resolveRenderApiTarget(options: RenderApiOptions): Promise<ResolvedApiTarget> {
  const inMemory =
    options.input ??
    options.air ??
    (typeof options.composition === "object" && options.composition !== null ? options.composition : undefined);

  if (inMemory !== undefined) {
    const target =
      "ir" in inMemory && inMemory.ir === "1"
        ? compileAir(inMemory as AirDocument)
        : (inMemory as Composition);
    if (!options.allowInvalid) {
      const validation = validateComposition(target);
      if (!validation.valid) {
        throw createError(
          ErrorCode.CC1013,
          { count: validation.errors.length },
          {
            fixHint: `Fix reported validation errors: ${validation.errors.map((e) => `[${e.code}] ${e.message}`).join("; ")}`,
          },
        );
      }
    }
    const root = options.root ?? options.projectRoot ?? options.cwd ?? process.cwd();
    const config = normalizeConfig({
      ...(options.mediaDir ? { mediaDir: options.mediaDir } : {}),
      ...(options.cacheDir ? { cacheDir: options.cacheDir } : {}),
    });
    const resolvedCache = options.cacheDir ? resolve(root, options.cacheDir) : resolve(root, config.cacheDir);
    return {
      target,
      root,
      configPath: "",
      manifestPath: "",
      mode: "file",
      config,
      roots: {
        project: root,
        source: resolve(root, config.sourceDir),
        media: resolve(root, options.mediaDir ?? config.mediaDir),
        output: resolve(root, config.outputDir),
        cache: resolvedCache,
      },
      explicit: new Set<string>(),
    };
  }

  const resolver = createProjectResolver({
    root: options.root ?? options.projectRoot ?? options.cwd,
    config: options.config,
    file: options.file ?? options.entry,
    composition: typeof options.composition === "string" ? options.composition : undefined,
    timeline: options.timeline,
    scene: options.scene,
    requireSelection: true,
  });
  const resolution = await resolver.resolve();

  if ("all" in resolution && typeof (resolution as { all?: unknown }).all === "function") {
    const validationReport = await runValidation(resolution, { mode: "all" });
    if (!validationReport.ok && !options.allowInvalid) {
      throw createError(
        ErrorCode.CC1013,
        { count: validationReport.errors.length },
        {
          location: { file: resolution.configPath },
          fixHint: `Fix reported validation errors: ${validationReport.errors.map((e) => `[${e.code}] ${e.message}`).join("; ")}`,
        },
      );
    }
  }

  const registry = getPluginRegistry();
  await loadProjectPlugins(resolution.config, registry, resolution.root);

  const targets = await resolution.selected();
  const selected = targets[0];
  if (!selected) {
    throw createError(
      ErrorCode.CC1009,
      { path: `${resolution.configPath ?? resolution.root} (no target selected)` },
      { fixHint: "Pass a target file or configure project.entry in cinecode.config.ts." },
    );
  }

  return {
    target: selected,
    root: resolution.root,
    configPath: resolution.configPath,
    manifestPath: resolution.manifestPath,
    mode: resolution.mode,
    config: resolution.config,
    roots: {
      ...resolution.context.roots,
      ...(options.cacheDir ? { cache: resolve(resolution.root, options.cacheDir) } : {}),
    },
    explicit: resolution.context.explicit,
  };
}
