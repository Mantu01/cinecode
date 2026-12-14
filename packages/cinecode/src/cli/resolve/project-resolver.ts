import type { Composition } from "../../core/types/index.js";
import { createComponentRegistry, type ComponentRegistry } from "../../core/define/component-registry.js";
import { createMotionRegistry, type MotionRegistry } from "../../core/define/motion-presets.js";
import { createMediaCache } from "../../media/cache.js";
import { createMediaResolver } from "../../media/index.js";
import {
  assembleTimelineComposition,
  composeAudioComposition,
  composeSceneComposition,
  type ResolvedTarget,
} from "../../manifest/index.js";
import { mediaIgnore } from "../shared/shared.js";
import { validateComposition, type CompositionValidation } from "../../core/validation/index.js";
import { buildResolvedProjectTargets } from "./resolver-targets.js";
import {
  assertSelectors,
  invalid,
  describeResolution,
  type ResolveProjectOptions,
} from "./project-selection.js";
import { buildDirectoryProjectResolution, buildFileProjectResolution } from "./project-build.js";
import type { MediaAccess, ProjectResolution } from "./project-resolver-types.js";

export * from "./project-selection.js";
export * from "./project-resolver-types.js";

/** One resolution per invocation; repeated reads reuse the same promises. */
export class ProjectResolver {
  private readonly moduleCache = new Map<string, unknown>();
  private readonly componentRegistry: ComponentRegistry = createComponentRegistry();
  private readonly motionRegistry: MotionRegistry = createMotionRegistry();
  private pending: Promise<ProjectResolution> | undefined;
  private mediaPending: Promise<MediaAccess> | undefined;
  private selectedPending: Promise<readonly Composition[]> | undefined;
  private allPending: Promise<readonly Composition[]> | undefined;
  private targetsPending: Promise<readonly ResolvedTarget[]> | undefined;
  private validationPending: Promise<readonly CompositionValidation[]> | undefined;
  private resolved: ProjectResolution | undefined;

  constructor(private readonly options: ResolveProjectOptions) {}

  resolve(): Promise<ProjectResolution> {
    this.pending ??= this.build();
    return this.pending;
  }

  media(): Promise<MediaAccess> {
    this.mediaPending ??= this.buildMedia();
    return this.mediaPending;
  }

  selected(): Promise<readonly Composition[]> {
    this.selectedPending ??= this.buildSelected();
    return this.selectedPending;
  }

  targets(): Promise<readonly ResolvedTarget[]> {
    this.targetsPending ??= this.buildTargets();
    return this.targetsPending;
  }

  private async buildTargets(): Promise<readonly ResolvedTarget[]> {
    const resolution = await this.resolve();
    return buildResolvedProjectTargets({
      mode: resolution.mode,
      manifest: resolution.manifest,
      compositions: resolution.compositions,
      selectedCompositions: () => this.selected(),
      selection: resolution.selection,
      options: this.options,
    });
  }

  all(): Promise<readonly Composition[]> {
    this.allPending ??= this.buildAll();
    return this.allPending;
  }

  validateCompositions(): Promise<readonly CompositionValidation[]> {
    this.validationPending ??= (async () => {
      const results = (await this.all()).map((composition) =>
        validateComposition(composition, { componentRegistry: this.componentRegistry }),
      );
      if (this.resolved) {
        (this.resolved as { compositionValidation?: readonly CompositionValidation[] }).compositionValidation = results;
      }
      return results;
    })();
    return this.validationPending;
  }

  private async buildMedia(): Promise<MediaAccess> {
    const project = await this.resolve();
    const { createMemoryCacheBackend } = await import("../../dev/memory-cache-backend.js");
    const cache = this.options.readOnly === true
      ? (createMemoryCacheBackend(project.config.dev.memoryBudgetMb) as unknown as ReturnType<typeof createMediaCache>)
      : createMediaCache(project.context.roots.cache);
    await cache.initialize();
    const catalog = createMediaResolver({
      sourceDir: project.context.roots.source,
      mediaDir: project.context.roots.media,
      projectRoot: project.root,
      allowCoLocatedMedia: project.config.allowCoLocatedMedia,
      cache,
      cloudMedia: project.config.cloudMedia,
      ignore: mediaIgnore(project.config),
      manifest: project.manifest?.manifest,
      compositions: project.compositions,
    });
    await catalog.initialize();
    return { index: catalog.index, catalog, cache, root: project.root };
  }

  private async buildSelected(): Promise<readonly Composition[]> {
    const resolution = await this.resolve();
    if (resolution.mode === "file") {
      return resolution.compositions.filter((composition) => composition.name === resolution.selection.id);
    }
    if (resolution.manifest === null && resolution.compositions.length > 0) {
      return resolution.compositions;
    }
    const selection = resolution.selection;
    if (selection.kind === "all") {
      return Promise.all(selection.ids.map((id) => assembleTimelineComposition(resolution.manifest!, id)));
    }
    if (selection.kind === "scene") return [await composeSceneComposition(resolution.manifest!, selection.id!)];
    if (selection.kind === "audio") return [await composeAudioComposition(resolution.manifest!, selection.id!)];
    if (selection.kind === "timeline") return [await assembleTimelineComposition(resolution.manifest!, selection.id!)];
    if (selection.kind === "none") return [];
    invalid("No timeline or scene selected", resolution.manifestPath);
  }

  private async buildAll(): Promise<readonly Composition[]> {
    const resolution = await this.resolve();
    if (resolution.mode === "file" || (resolution.manifest === null && resolution.compositions.length > 0)) {
      return resolution.compositions;
    }
    const project = resolution.manifest!;
    const timelines = await Promise.all(
      (project.manifest.timelines ?? []).map((entry) => assembleTimelineComposition(project, entry.id)),
    );
    const scenes = await Promise.all(
      (project.manifest.scenes ?? []).map((entry) => composeSceneComposition(project, entry.id)),
    );
    return [...timelines, ...scenes];
  }

  private async build(): Promise<ProjectResolution> {
    const { options } = this;
    assertSelectors(options);

    const isReadOnly = options.readOnly === true;
    const { setHookProjectContext } = await import("../../loader/index.js");
    const callbacks = {
      media: () => this.media(),
      selected: () => this.selected(),
      all: () => this.all(),
      targets: () => this.targets(),
      validateCompositions: () => this.validateCompositions(),
    };

    if (options.file) {
      const resolution = await buildFileProjectResolution({
        options,
        isReadOnly,
        setHookProjectContext,
        componentRegistry: this.componentRegistry,
        motionRegistry: this.motionRegistry,
        callbacks,
      });
      this.resolved = resolution;
      return resolution;
    }

    if (options.composition !== undefined) {
      invalid("--composition selects a composition inside --file; it cannot be used without --file");
    }

    const resolution = await buildDirectoryProjectResolution({
      options,
      isReadOnly,
      setHookProjectContext,
      moduleCache: this.moduleCache,
      componentRegistry: this.componentRegistry,
      motionRegistry: this.motionRegistry,
      callbacks,
    });
    this.resolved = resolution;
    return resolution;
  }

  /** Plain record for machine output. */
  describe(): Record<string, unknown> | undefined {
    if (!this.resolved) return undefined;
    return describeResolution(this.resolved);
  }
}

export function createProjectResolver(options: ResolveProjectOptions): ProjectResolver {
  return new ProjectResolver(options);
}

export async function resolveProject(options: ResolveProjectOptions): Promise<ProjectResolution> {
  return createProjectResolver(options).resolve();
}
