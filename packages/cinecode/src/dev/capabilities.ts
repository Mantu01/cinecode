import { existsSync, readFileSync } from "node:fs";
import { extname } from "node:path";
import { OUTPUT_PLANS, type RenderFormat } from "../core/output-plan.js";
import type { ChapterMarker, Clip, Composition, OutputDescriptor } from "../core/types/index.js";
import { compositionTotalFrames } from "../core/time/index.js";
import type { ManifestProject } from "../manifest/index.js";
import type { DevNodeKind, StudioWorkspaceMode } from "./types.js";

export interface StudioOutputSummary {
  readonly path?: string;
  readonly format: string;
  readonly quality?: string;
  readonly alpha?: boolean;
  readonly strategy?: string;
}

export interface StudioCapabilities {
  readonly workspaces: readonly StudioWorkspaceMode[];
  readonly primaryMode: StudioWorkspaceMode;
  readonly clipCountsByType: Readonly<Record<string, number>>;
  readonly totalClips: number;
  readonly hasAudio: boolean;
  readonly has3d: boolean;
  readonly hasMultiCamera: boolean;
  readonly hasText3d: boolean;
  readonly hasVector: boolean;
  readonly hasPdf: boolean;
  readonly hasDataViz: boolean;
  readonly hasParticle: boolean;
  readonly hasSubtitles: boolean;
  readonly hasCanvas: boolean;
  readonly hasVideo: boolean;
  readonly isSingleStill: boolean;
  readonly outputFormats: readonly string[];
  readonly outputs: readonly StudioOutputSummary[];
  readonly chapters: readonly ChapterMarker[];
  readonly audioBuses: readonly string[];
}

export interface NodeClassification {
  readonly kind: DevNodeKind;
  readonly manifestKind: "image" | "audio" | "scene" | "timeline";
  readonly primaryMode: StudioWorkspaceMode;
  readonly capabilities: StudioCapabilities;
}

const MARKER_SPECS: ReadonlyArray<readonly [string, string]> = [
  ["video", "video"], ["image", "image"], ["text", "text"],
  ["shape", "shape|rect|circle|ellipse|line|polygon|path"], ["solid", "solid"],
  ["group", "group"], ["scene", "sceneRef"], ["component", "component"],
  ["audio", "audio"], ["sound", "sound"], ["tts", "tts"],
  ["model3d", "model3d"], ["svg", "svg"], ["particle", "particle"],
  ["noise", "noise"], ["audioVisualizer", "audioVisualizer"], ["chromakey", "chromakey"],
  ["subtitle", "subtitle"], ["dataViz", "dataViz"], ["sticker", "sticker"],
  ["gradient-mesh", "gradientMesh"], ["meshwarp", "meshWarp"], ["text3d", "text3d"],
  ["multiCamera", "multiCamera"], ["adjustment", "adjustment"], ["canvas", "canvas"],
];

const STATIC_CLIP_MARKERS = MARKER_SPECS.map(([type, calls]) => [
  type,
  new RegExp(`\\b(?:${calls})\\s*\\(|type\\s*:\\s*["']${type}["']`, "g"),
] as const);

function collectClipsFromComposition(composition: Composition, counts: Record<string, number>): void {
  const visitClip = (clip: Clip): void => {
    counts[clip.type] = (counts[clip.type] ?? 0) + 1;
    if (clip.type === "group") {
      for (const child of clip.children) visitClip(child);
    } else if (clip.type === "scene" && clip.timeline) {
      for (const tr of clip.timeline.tracks) {
        for (const nested of tr.clips) visitClip(nested as Clip);
      }
    }
  };
  for (const track of composition.rootTimeline.tracks) {
    if (track.kind === "subtitle" && track.clips.length > 0) {
      counts.subtitle = (counts.subtitle ?? 0) + track.clips.length;
    }
    for (const clip of track.clips) visitClip(clip as Clip);
  }
}

function collectStaticSourceHints(filePath: string, counts: Record<string, number>): void {
  if (!existsSync(filePath)) return;
  try {
    const source = readFileSync(filePath, "utf8");
    for (const [clipType, pattern] of STATIC_CLIP_MARKERS) {
      pattern.lastIndex = 0;
      const matches = source.match(pattern);
      if (matches && matches.length > 0) counts[clipType] = (counts[clipType] ?? 0) + matches.length;
    }
  // Note: handled: unreadable or binary source file skips static clip inference
  } catch {
    // Note: best-effort static fallback
  }
}

export interface CapabilityCountOptions {
  readonly outputFormats?: readonly string[];
  readonly outputs?: readonly StudioOutputSummary[];
  readonly chapters?: readonly ChapterMarker[];
  readonly audioBuses?: readonly string[];
  readonly totalFrames?: number;
  readonly hasManifestAudio?: boolean;
  readonly hasImageEntries?: boolean;
  readonly hasTimelineEntries?: boolean;
  readonly defaultPrimary?: StudioWorkspaceMode;
}

function toOutputSummary(out: OutputDescriptor): StudioOutputSummary {
  const fmt = out.format ?? (extname(out.path).replace(/^\./, "").toLowerCase() || "mp4");
  const plan = OUTPUT_PLANS[fmt as RenderFormat];
  return {
    path: out.path,
    format: fmt,
    ...(out.quality ? { quality: out.quality } : {}),
    ...(plan ? { alpha: plan.alpha, strategy: plan.strategy } : {}),
  };
}

export function buildStudioCapabilitiesFromCounts(
  counts: Record<string, number>,
  options: CapabilityCountOptions = {},
): StudioCapabilities {
  const outputFormats = [...new Set((options.outputFormats ?? []).filter(Boolean))];
  const outputs: StudioOutputSummary[] = options.outputs && options.outputs.length > 0
    ? [...options.outputs]
    : outputFormats.map((fmt) => {
        const plan = OUTPUT_PLANS[fmt as RenderFormat];
        return { format: fmt, ...(plan ? { alpha: plan.alpha, strategy: plan.strategy } : {}) };
      });
  const totalClips = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const c = (type: string): number => counts[type] ?? 0;

  const hasMultiCamera = c("multiCamera") > 0;
  const hasText3d = c("text3d") > 0;
  const hasParticle = c("particle") > 0;
  const hasSubtitles = c("subtitle") > 0;
  const threeDCount = c("model3d") + c("text3d") + c("multiCamera");
  const vectorCount = c("svg") + c("shape");
  const dataCount = c("dataViz");
  const audioCount = c("audio") + c("sound") + c("tts") + c("audioVisualizer");
  const videoCount = c("video") + c("chromakey") + c("meshwarp");
  const has3d = threeDCount > 0;
  const hasVector = vectorCount > 0;
  const hasPdf = outputFormats.includes("pdf");
  const hasDataViz = dataCount > 0;
  const hasAudio = audioCount > 0 || Boolean(options.hasManifestAudio) || (options.audioBuses?.length ?? 0) > 0;
  const hasCanvas = c("canvas") > 0;
  const hasVideo = videoCount > 0;

  const otherVisual =
    c("text") + c("image") + c("solid") + c("particle") + c("noise") +
    c("subtitle") + c("adjustment") + c("canvas") + c("sticker") + c("gradient-mesh");

  const workspaces: StudioWorkspaceMode[] = [];
  const addWorkspace = (mode: StudioWorkspaceMode): void => {
    if (!workspaces.includes(mode)) workspaces.push(mode);
  };
  if (hasVideo || options.hasTimelineEntries || otherVisual > 0 || totalClips === 0) addWorkspace("timeline");
  if (has3d) addWorkspace("3d");
  if (hasVector || options.hasImageEntries || c("gradient-mesh") > 0 || c("sticker") > 0) addWorkspace("graphic");
  if (hasPdf) addWorkspace("document");
  if (hasAudio) addWorkspace("audio");
  if (hasDataViz) addWorkspace("dataviz");
  if (workspaces.length === 0) addWorkspace("timeline");

  const nonSpecializedVisual = otherVisual + videoCount;
  let primaryMode: StudioWorkspaceMode = options.defaultPrimary ?? "timeline";
  if (hasPdf && !has3d && !hasVideo && !hasDataViz) primaryMode = "document";
  else if (has3d && threeDCount >= nonSpecializedVisual && threeDCount >= dataCount) primaryMode = "3d";
  else if (hasDataViz && dataCount >= nonSpecializedVisual) primaryMode = "dataviz";
  else if (hasVector && nonSpecializedVisual === 0 && !has3d && !hasDataViz) primaryMode = "graphic";
  else if (options.hasImageEntries && !options.hasTimelineEntries && !hasVideo && !has3d) primaryMode = "graphic";
  else if (hasAudio && totalClips === audioCount && !options.hasTimelineEntries) primaryMode = "audio";

  const totalFrames = options.totalFrames ?? 0;
  const allStillFormats = outputFormats.length > 0 && outputFormats.every((f) => {
    const plan = OUTPUT_PLANS[f as RenderFormat];
    return plan ? plan.strategy === "still" || f === "svg" : f === "svg" || f === "png" || f === "jpg" || f === "webp";
  });
  const isSingleStill = Boolean(
    !hasAudio &&
    !hasVideo &&
    !hasMultiCamera &&
    (options.hasImageEntries || (totalFrames > 0 && totalFrames <= 1 && (hasVector || allStillFormats || !options.hasTimelineEntries))),
  );

  return {
    workspaces,
    primaryMode,
    clipCountsByType: counts,
    totalClips,
    hasAudio,
    has3d,
    hasMultiCamera,
    hasText3d,
    hasVector,
    hasPdf,
    hasDataViz,
    hasParticle,
    hasSubtitles,
    hasCanvas,
    hasVideo,
    isSingleStill,
    outputFormats,
    outputs,
    chapters: options.chapters ?? [],
    audioBuses: options.audioBuses ?? [],
  };
}

function collectCompositionMeta(
  compList: readonly Composition[],
  formats: string[],
  outputs: StudioOutputSummary[],
  chapters: ChapterMarker[],
  audioBuses: Set<string>,
): number {
  let maxFrames = 0;
  for (const comp of compList) {
    maxFrames = Math.max(maxFrames, compositionTotalFrames(comp));
    for (const out of comp.outputs ?? []) {
      const summary = toOutputSummary(out);
      formats.push(summary.format);
      outputs.push(summary);
    }
    for (const ch of comp.chapters ?? []) chapters.push(ch);
    if ((comp.audioPlacements?.length ?? 0) > 0) audioBuses.add("master");
    for (const tr of comp.rootTimeline.tracks) {
      if (tr.kind === "audio") audioBuses.add(tr.name ?? "audio");
    }
    for (const sc of comp.audio?.sidechains ?? []) audioBuses.add(sc.sidechainTrackName);
  }
  return maxFrames;
}

/** Computes project-wide StudioCapabilities from manifest and resolved compositions. */
export function computeStudioCapabilities(
  project: ManifestProject,
  compositions?: readonly Composition[] | ReadonlyMap<string, Composition>,
  trackedFilesByNode?: ReadonlyMap<string, readonly string[]>,
): StudioCapabilities {
  const counts: Record<string, number> = {};
  const formats: string[] = [];
  const outputs: StudioOutputSummary[] = [];
  const chapters: ChapterMarker[] = [];
  const audioBuses = new Set<string>();

  if (project.config?.render?.format) formats.push(project.config.render.format);
  for (const tl of project.manifest?.timelines ?? []) if (tl.format) formats.push(tl.format);
  for (const img of project.manifest?.images ?? []) if (img.format) formats.push(img.format);

  const compList = compositions instanceof Map
    ? [...compositions.values()]
    : Array.isArray(compositions)
      ? (compositions as readonly Composition[])
      : undefined;
  let maxFrames = 0;
  if (compList && compList.length > 0) {
    for (const comp of compList) {
      collectClipsFromComposition(comp, counts);
      if ((comp.audioPlacements?.length ?? 0) > 0) counts.audio = (counts.audio ?? 0) + comp.audioPlacements!.length;
    }
    maxFrames = collectCompositionMeta(compList, formats, outputs, chapters, audioBuses);
  } else if (trackedFilesByNode) {
    const visited = new Set<string>();
    for (const files of trackedFilesByNode.values()) {
      for (const file of files) {
        if (!visited.has(file)) {
          visited.add(file);
          collectStaticSourceHints(file, counts);
        }
      }
    }
  }

  return buildStudioCapabilitiesFromCounts(counts, {
    outputFormats: formats,
    outputs,
    chapters,
    audioBuses: [...audioBuses],
    totalFrames: maxFrames,
    hasManifestAudio: (project.manifest?.audio?.length ?? 0) > 0,
    hasImageEntries: (project.manifest?.images?.length ?? 0) > 0,
    hasTimelineEntries: (project.manifest?.timelines?.length ?? 0) > 0,
  });
}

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
    const capabilities = buildStudioCapabilitiesFromCounts(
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
