import type { ChapterMarker, Composition } from "../core/types/index.js";
import type { DevNodeKind, StudioWorkspaceMode } from "./types.js";
import {
  buildStudioCapabilitiesFromCounts,
  collectClipsFromComposition,
  collectCompositionMeta,
  collectStaticSourceHints,
  type NodeClassification,
  type StudioCapabilities,
  type StudioOutputSummary,
} from "./capabilities.js";

export interface NodeClassificationOptions {
  readonly composition?: Composition;
  readonly files?: readonly string[];
  readonly outputFormats?: readonly string[];
  readonly hasAudioRef?: boolean;
}

/** Classifies a single manifest entry into its Studio DevNodeKind and capabilities. */
export function classifyDevNode(
  manifestKind: "image" | "audio" | "scene" | "timeline",
  options: NodeClassificationOptions,
): NodeClassification {
  if (manifestKind === "audio") {
    const capabilities: StudioCapabilities = buildStudioCapabilitiesFromCounts(
      { audio: 1 },
      { hasManifestAudio: true, defaultPrimary: "audio", outputFormats: options.outputFormats, audioBuses: ["master"] },
    );
    return { kind: "audio", manifestKind, primaryMode: "audio", capabilities };
  }

  const counts: Record<string, number> = {};
  const formats: string[] = [...(options.outputFormats ?? [])];
  const outputs: StudioOutputSummary[] = [];
  const chapters: ChapterMarker[] = [];
  const audioBuses = new Set<string>();
  let totalFrames = 0;
  if (options.composition) {
    collectClipsFromComposition(options.composition, counts);
    totalFrames = collectCompositionMeta([options.composition], formats, outputs, chapters, audioBuses);
  } else {
    for (const file of options.files ?? []) collectStaticSourceHints(file, counts);
  }

  const primaryMode: StudioWorkspaceMode = "timeline";
  void primaryMode;
  const capabilities = buildStudioCapabilitiesFromCounts(counts, {
    outputFormats: formats,
    outputs,
    chapters,
    audioBuses: [...audioBuses],
    totalFrames,
    hasManifestAudio: options.hasAudioRef,
    hasImageEntries: manifestKind === "image",
    hasTimelineEntries: manifestKind === "timeline",
    defaultPrimary: manifestKind === "image" ? "graphic" : "timeline",
  });

  let kind: DevNodeKind = manifestKind;
  if (capabilities.hasPdf && (manifestKind === "timeline" || formats.includes("pdf"))) kind = "document";
  else if (capabilities.primaryMode === "3d") kind = "3d";
  else if (capabilities.primaryMode === "dataviz") kind = "data";
  else if (capabilities.primaryMode === "graphic" && capabilities.hasVector) kind = "vector";

  return { kind, manifestKind, primaryMode: capabilities.primaryMode, capabilities };
}
