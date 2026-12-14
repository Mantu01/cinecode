import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import type { Composition } from "../../core/types/index.js";
import type { ComponentRegistry } from "../../core/define/component-registry.js";
import type { MotionRegistry } from "../../core/define/motion-presets.js";
import type { ComponentDef } from "../../core/define/definitions.js";
import { createError, ErrorCode, isCinecodeError, isUserModuleLikeError, mapUserModuleError } from "../../errors/index.js";
import { recordDegradation } from "../../errors/degradations.js";
import { loadManifestProject, resolveEntryFile, validateManifestDocument, type ManifestProject } from "../../manifest/index.js";
import { loadProjectContext, type ProjectContext } from "./project-context.js";
import { loadComposition } from "./composition-loader.js";
import { tryLoadAirEntry } from "./air-project.js";
import { replaceProjectPluginRegistry } from "./resolver-targets.js";
import { invalid, selectFromFile, selectFromProject, type ResolveProjectOptions } from "./project-selection.js";
import type { ProjectResolution } from "./project-resolver-types.js";

export function manifestFailure(error: unknown, path: string): never {
  if (isCinecodeError(error)) throw error;
  const preserveCode = isUserModuleLikeError(error) && (
    error.code === "USER_MODULE_UNSUPPORTED_SYNTAX" ||
    error.code === "USER_MODULE_NOT_FOUND" ||
    error.code === "USER_MODULE_IMPORT_NOT_FOUND"
  );
  const mapped = mapUserModuleError(error, path);
  const finalErr = preserveCode
    ? mapped
    : createError(ErrorCode.CC1010, { path, reason: error instanceof Error ? error.message : String(error) }, {
        location: mapped.location ?? { file: path }, codeFrame: mapped.codeFrame, cause: mapped.cause ?? error,
      });
  recordDegradation({
    code: finalErr.code,
    what: "project manifest could not be loaded",
    reason: error instanceof Error ? error.message : String(error),
    input: finalErr.location?.file ?? path,
    instead: "no compositions were assembled from the manifest",
  });
  throw finalErr;
}

export function loadProjectConfig(options: ResolveProjectOptions, allowStandalone: boolean): Promise<ProjectContext> {
  return loadProjectContext({
    root: options.root,
    config: options.config,
    cwd: options.cwd,
    fresh: options.fresh,
    allowStandalone,
    allowErrors: options.forValidation === true,
    setOverrides: options.setOverrides,
  });
}

export async function buildFileProjectResolution(params: {
  readonly options: ResolveProjectOptions;
  readonly isReadOnly: boolean;
  readonly setHookProjectContext: (opts: { rootDir: string; mediaDir: string; readOnly: boolean }) => void;
  readonly componentRegistry: ComponentRegistry;
  readonly motionRegistry: MotionRegistry;
  readonly callbacks: Pick<ProjectResolution, "media" | "selected" | "all" | "targets" | "validateCompositions">;
}): Promise<ProjectResolution> {
  const { options, isReadOnly, setHookProjectContext, componentRegistry, motionRegistry, callbacks } = params;
  if (options.timeline !== undefined || options.scene !== undefined || options.all) {
    invalid("--timeline, --scene and --all select from the manifest and cannot be combined with --file");
  }
  const base = await loadProjectConfig(options, true);
  setHookProjectContext({ rootDir: base.root, mediaDir: base.roots.media, readOnly: isReadOnly });
  const filePath = isAbsolute(options.file!) ? options.file! : resolve(base.root, options.file!);
  if (!existsSync(filePath)) {
    throw createError(ErrorCode.CC1009, { path: filePath }, { location: { file: filePath } });
  }
  const compositions = await loadComposition(filePath, { fresh: options.fresh });
  const pluginRegistry = await replaceProjectPluginRegistry(base.config, base.root);
  return {
    mode: "file",
    root: base.root,
    configPath: base.configPath,
    config: base.config,
    source: base.source,
    context: base,
    manifestPath: filePath,
    manifest: null,
    selection: selectFromFile(compositions, options),
    compositions,
    ...callbacks,
    plugins: pluginRegistry.getAll(),
    pluginRegistry,
    componentRegistry,
    motionRegistry,
  };
}

export async function buildDirectoryProjectResolution(params: {
  readonly options: ResolveProjectOptions;
  readonly isReadOnly: boolean;
  readonly setHookProjectContext: (opts: { rootDir: string; mediaDir: string; readOnly: boolean }) => void;
  readonly moduleCache: Map<string, unknown>;
  readonly componentRegistry: ComponentRegistry;
  readonly motionRegistry: MotionRegistry;
  readonly callbacks: Pick<ProjectResolution, "media" | "selected" | "all" | "targets" | "validateCompositions">;
}): Promise<ProjectResolution> {
  const { options, isReadOnly, setHookProjectContext, moduleCache, componentRegistry, motionRegistry, callbacks } = params;
  const context = await loadProjectConfig(options, false);
  const { config } = context;
  setHookProjectContext({ rootDir: context.root, mediaDir: context.roots.media, readOnly: isReadOnly });

  let airEntry: Awaited<ReturnType<typeof tryLoadAirEntry>> = null;
  try {
    airEntry = await tryLoadAirEntry(context, options.fresh, isReadOnly, {
      componentRegistry,
      motionRegistry,
    });
  } catch (error) {
    if (!options.forValidation) {
      manifestFailure(error, resolveEntryFile(config.project?.entry ?? "./main.ts", context.root));
    }
  }
  if (airEntry) {
    const pluginRegistry = await replaceProjectPluginRegistry(config, context.root);
    return {
      mode: "project",
      root: context.root,
      configPath: context.configPath,
      config,
      source: context.source,
      context,
      manifestPath: airEntry.entryPath,
      manifest: null,
      selection: { kind: "timeline", id: airEntry.composition.name, ids: [airEntry.composition.name] },
      compositions: [airEntry.composition] as readonly Composition[],
      ...callbacks,
      plugins: pluginRegistry.getAll(),
      pluginRegistry,
      componentRegistry,
      motionRegistry,
    };
  }

  let project: ManifestProject;
  try {
    project = await loadManifestProject(config, context.root, { fresh: options.fresh });
  } catch (error) {
    if (!options.forValidation) {
      manifestFailure(error, resolveEntryFile(config.project?.entry ?? "./main.ts", context.root));
    }
    project = { rootDir: context.root, entryPath: resolveEntryFile(config.project?.entry ?? "./main.ts", context.root), config, manifest: { images: [], audio: [], scenes: [], timelines: [] }, hasManifest: false };
  }

  if (!project.hasManifest && !options.forValidation) {
    throw createError(ErrorCode.CC1009, { path: project.entryPath }, {
      location: { file: project.entryPath },
      fixHint: `Create ${project.entryPath} exporting defineMain({ timelines, scenes }), or render a standalone file with --file <path>`,
    });
  }

  const validation = await validateManifestDocument(project.rawManifest ?? project.manifest, {
    rootDir: context.root,
    manifestPath: project.entryPath,
    config,
    moduleCache,
  });
  for (const modExport of moduleCache.values()) {
    if (modExport && typeof modExport === "object" && (modExport as { kind?: unknown }).kind === "component") {
      componentRegistry.register(modExport as ComponentDef<Record<string, unknown>>);
    }
  }
  for (const m of project.manifest.motions ?? []) {
    motionRegistry.register(m);
  }
  project = { ...project, validation, moduleCache };

  if (!validation.valid && validation.errors.length > 0 && !options.forValidation) {
    const first = validation.errors[0]!;
    Object.assign(first, { issues: validation.errors }); // Note: attach aggregate issues array to primary error
    throw first;
  }

  const manifest = project.manifest;
  const populated = [manifest.timelines, manifest.scenes, manifest.images, manifest.audio, manifest.characters, manifest.motions].some(
    (entries) => (entries?.length ?? 0) > 0,
  );
  if (!populated && !options.forValidation) {
    throw createError(ErrorCode.CC1010, {
      path: project.entryPath,
      reason: `manifest at ${project.entryPath} (read from config at ${context.configPath}) registers no timelines, scenes, images, audio, characters or motions; export defineMain(...) or use --file`,
    }, { location: { file: project.entryPath } });
  }

  const pluginRegistry = await replaceProjectPluginRegistry(config, context.root);

  return {
    mode: "project",
    root: context.root,
    configPath: context.configPath,
    config,
    source: context.source,
    context,
    manifestPath: project.entryPath,
    manifest: project,
    validation,
    selection: options.forValidation && !options.timeline && !options.scene && !options.all
      ? { kind: "all", ids: (project.manifest.timelines ?? []).map((t) => t.id) }
      : selectFromProject(project, options, context.configPath),
    compositions: [],
    ...callbacks,
    plugins: pluginRegistry.getAll(),
    pluginRegistry,
    componentRegistry,
    motionRegistry,
  };
}
