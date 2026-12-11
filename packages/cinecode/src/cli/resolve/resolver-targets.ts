import type { CinecodeConfig, Composition } from "../../core/types/index.js";
import { outputPlanFor } from "../../core/output-plan.js";
import { resolveTarget, type ManifestProject, type ResolvedTarget } from "../../manifest/index.js";
import { loadProjectPlugins } from "../../plugin/loader.js";
import { PluginRegistry, setPluginRegistry, teardownPluginRegistry } from "../../plugin/registry.js";
import type { ResolveProjectOptions } from "./project-selection.js";

/** Tears down any previous global PluginRegistry before loading replacement plugins. */
export async function replaceProjectPluginRegistry(config: CinecodeConfig, root: string): Promise<PluginRegistry> {
  await teardownPluginRegistry();
  const pluginRegistry = new PluginRegistry();
  setPluginRegistry(pluginRegistry);
  await loadProjectPlugins(config, pluginRegistry, root);
  return pluginRegistry;
}

/** Builds normalized render targets for standalone files and manifest projects. */
export async function buildResolvedProjectTargets(params: {
  readonly mode: "project" | "file";
  readonly manifest: ManifestProject | null;
  readonly compositions: readonly Composition[];
  readonly selectedCompositions: () => Promise<readonly Composition[]>;
  readonly selection: { readonly kind: string; readonly id?: string; readonly ids: readonly string[] };
  readonly options: ResolveProjectOptions;
}): Promise<readonly ResolvedTarget[]> {
  if (params.mode === "file" || (params.manifest === null && params.compositions.length > 0)) {
    const selected = await params.selectedCompositions();
    return selected.map((comp) => {
      const dur = (typeof comp.duration === "number" ? comp.duration : comp.contentDuration) ?? 0;
      const fps = comp.fps || 30;
      return {
        id: comp.name,
        kind: "timeline" as const,
        entry: { id: comp.name },
        composition: comp,
        geometry: {
          width: comp.width,
          height: comp.height,
          fps,
          background: typeof comp.background === "string" ? comp.background : "#000000",
          duration: dur,
          contentDuration: comp.contentDuration ?? (typeof comp.duration === "number" ? comp.duration : 0),
          totalFrames: Math.round(dur * fps),
          truncate: false,
          format: "mp4" as const,
          quality: "medium" as const,
          outputPlan: { format: "mp4" as const, plan: outputPlanFor("mp4"), alpha: false, inputPixFmt: "rgb0" as const },
        },
        outputPlan: { format: "mp4" as const, plan: outputPlanFor("mp4"), alpha: false, inputPixFmt: "rgb0" as const },
        audioPlacement: comp.audioPlacements ?? [],
        format: "mp4" as const,
        codec: undefined,
        quality: "medium" as const,
      };
    });
  }

  const project = params.manifest!;
  const flags = {
    width: params.options.width,
    height: params.options.height,
    fps: params.options.fps,
    format: params.options.format,
    codec: params.options.codec,
    quality: params.options.quality,
    alpha: params.options.alpha,
  };
  if (params.selection.kind === "all") {
    return Promise.all(params.selection.ids.map((id) => resolveTarget(project, id, { flags })));
  }
  if (params.selection.id) {
    return [await resolveTarget(project, params.selection.id, { flags })];
  }
  return [];
}
