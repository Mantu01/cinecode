import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { extname, isAbsolute, resolve } from "node:path";
import { createError, ErrorCode } from "../../errors/index.js";
import { isSupportedVideoExtension, probeMediaFile } from "../../media/inspector.js";
import type { VisualClip } from "../../core/types/index.js";
import { parseTimeArgument } from "../../project/render.js";
import { compositionTotalFrames } from "../../core/time/index.js";
import { allClips } from "../../core/types/tracks.js";
import {runReport, reportResolution } from "../output/run-report.js";
import { createProjectResolver } from "../../project/resolver.js";
import { resolveRenderParameters } from "../../project/precedence.js";
import { describeExplainReport } from "../../project/explain.js";
import { referenceWarnings } from "../../manifest/references.js";
import type { PreflightContext } from "../gate/preflight.js";
import { generateDeepGraph } from "./inspect-graph.js";
import {
  describeAudioClip,
  describeVisualClip,
  getClipEndFrame,
  getClipStartFrame,
  manifestClipDurationFrames,
  serializeClipMetadata,
  summarizeCompositionInventory,
} from "./inspect-describe.js";

export { manifestClipDurationFrames };

interface InspectOptions {
  composition?: string;
  file?: string;
  timeline?: string;
  scene?: string;
  frame?: number;
  time?: string;
  config?: string;
  root?: string;
  json?: boolean;
  deep?: boolean;
  depth?: number;
  format?: "dot" | "mermaid" | "ascii";
  artifact?: string;
  compareDigest?: string;
}

export async function inspectCommand(
  entryOrOptions?: string | InspectOptions,
  maybeOptions?: InspectOptions,
  maybeContext?: PreflightContext,
): Promise<void> {
  const isPositional = typeof entryOrOptions === "string";
  const hasTrailingOptions = entryOrOptions === undefined && typeof maybeOptions === "object" && maybeOptions !== null;
  const options = (isPositional || hasTrailingOptions ? (maybeOptions ?? {}) : (entryOrOptions ?? {})) as InspectOptions;
  const context = isPositional || hasTrailingOptions ? maybeContext : (maybeOptions as unknown as PreflightContext | undefined);
  const file = isPositional ? entryOrOptions : options.file;

  const resolution = context?.resolution ?? await createProjectResolver({
    root: options.root,
    config: options.config,
    file,
    composition: options.composition,
    timeline: options.timeline,
    scene: options.scene,
    requireSelection: true,
  }).resolve();
  if (!context?.resolution) reportResolution(resolution, true);

  const composition = (await resolution.selected())[0]!;
  const timelineValidation = (await resolution.validateCompositions()).find(
    (entry) => entry.composition === composition.name,
  );
  const { parameters, explain } = resolveRenderParameters({
    selection: {
      name: composition.name,
      width: composition.width,
      height: composition.height,
      fps: composition.fps,
      duration: composition.duration,
    },
    project: {
      root: resolution.root,
      configPath: resolution.configPath,
      manifestPath: resolution.manifestPath,
      mode: resolution.mode,
      selection: resolution.selection.id ? `${resolution.selection.kind} ${resolution.selection.id}` : resolution.selection.kind,
      config: resolution.config,
      roots: resolution.context.roots,
    },
    explicit: resolution.context.explicit,
  });
  const explained = describeExplainReport(explain);
  runReport.result({ explain: explained });
  runReport.explain(explained);

  const fps = parameters.fps.value;
  const width = parameters.width.value;
  const height = parameters.height.value;
  const totalFrames = compositionTotalFrames(composition);

  let targetFrame: number | null = null;
  if (options.frame !== undefined && options.time !== undefined) {
    throw createError(ErrorCode.CC0001, { reason: "error: option '--frame' cannot be used with option '--time'" });
  }
  if (options.frame !== undefined) {
    if (!Number.isFinite(options.frame) || options.frame < 0) {
      throw createError(ErrorCode.CC0001, { reason: `Frame index must be non-negative, got ${String(options.frame)}` });
    }
    targetFrame = options.frame;
  }
  if (options.time) targetFrame = parseTimeArgument(options.time, fps);

  const references = resolution.manifest ? referenceWarnings(resolution.manifest.manifest) : [];
  for (const warning of references) runReport.warn(warning.code, warning.message, resolution.manifestPath);
  const manifestChars = resolution.manifest?.manifest.characters ?? [];
  const manifestMotions = resolution.manifest?.manifest.motions ?? [];

  if (options.artifact) {
    const artPath = isAbsolute(options.artifact) ? options.artifact : resolve(resolution.root, options.artifact);
    if (!existsSync(artPath)) {
      throw createError(ErrorCode.CC2001, { path: artPath });
    }
    const digest = await new Promise<string>((resolveHash, rejectHash) => {
      const hash = createHash("sha256");
      createReadStream(artPath)
        .on("data", (chunk) => hash.update(chunk))
        .on("end", () => resolveHash(hash.digest("hex")))
        .on("error", rejectHash);
    });
    const matches = options.compareDigest ? digest === options.compareDigest : undefined;
    let color = null;
    if (isSupportedVideoExtension(extname(artPath).slice(1))) {
      try {
        color = (await probeMediaFile(artPath)).colorTags ?? null;
      } catch (err) {
        runReport.warn(
          ErrorCode.CC2002,
          `Unable to probe media artifact color tags: ${err instanceof Error ? err.message : String(err)}`,
          artPath,
        );
      }
    }
    runReport.result({ determinism: { artifact: artPath, digest, expectedDigest: options.compareDigest, matches }, color });
    if (!options.json && !runReport.isMachine()) {
      runReport.diagnostic(color
        ? `Color tags: matrix=${color.matrix ?? "—"} primaries=${color.primaries ?? "—"} transfer=${color.transfer ?? "—"} range=${color.range ?? "—"}`
        : "Color tags: none (not a video file or untagged)");
    }
    if (options.compareDigest && !matches) {
      runReport.warn("CC1013", `Determinism check failed: expected ${options.compareDigest}, got ${digest}`);
    }
  }

  if (options.deep) {
    const graphStr = generateDeepGraph(composition, options.format || "ascii", options.depth);
    if (options.json || runReport.isMachine()) {
      runReport.result({
        composition: composition.name,
        deep: true,
        format: options.format || "ascii",
        graph: graphStr,
      });
      return;
    }
    if (!runReport.isMachine()) runReport.diagnostic(graphStr);
    return;
  }

  const clips = allClips(composition.rootTimeline);
  const inventory = summarizeCompositionInventory(composition);
  const output = {
    composition: composition.name,
    resolution: `${width}x${height}`,
    fps,
    duration: composition.duration,
    totalFrames,
    background: composition.background,
    references: references.map((warning) => ({ code: warning.code, severity: warning.severity, message: warning.message })),
    ...(manifestChars.length > 0 ? { characters: manifestChars } : {}),
    ...(manifestMotions.length > 0 ? { motions: manifestMotions } : {}),
    validation: timelineValidation
      ? {
          valid: timelineValidation.valid,
          errors: timelineValidation.errors,
          warnings: timelineValidation.warnings,
        }
      : undefined,
    clips: clips.map((clip) => serializeClipMetadata(clip, fps, composition.duration)),
    ...inventory,
  };
  runReport.result(output);

  if (options.json) return;

  runReport.diagnostic(`Composition: ${composition.name} (${composition.width}\u00d7${composition.height} @ ${fps}fps, ${composition.duration ?? "?"}s, ${totalFrames} frames)`);
  runReport.diagnostic(`Background: ${composition.background}`);
  const m3d = inventory.materials3d;
  if (m3d.modelCount + m3d.text3dCount + m3d.multiCameraCount > 0) {
    runReport.diagnostic(`3D & Materials: ${m3d.modelCount} model(s), ${m3d.text3dCount} text3d, ${m3d.multiCameraCount} multiCamera, ${m3d.cameras} camera(s), ${m3d.materialOverrides} material override(s)`);
  }
  const bus = inventory.audioBuses;
  if (bus.trackCount + bus.audioClipCount + bus.soundClipCount + bus.ttsClipCount > 0) {
    runReport.diagnostic(`Audio Buses: ${bus.trackCount} track(s), ${bus.audioClipCount} audio, ${bus.soundClipCount} sound, ${bus.ttsClipCount} tts (${bus.sampleRate}Hz, ${bus.channels}ch)`);
  }
  if (manifestChars.length > 0) {
    runReport.diagnostic(`Characters (${manifestChars.length}): ${manifestChars.map((c) => c.componentId ? `${c.id} -> ${c.componentId}` : c.id).join(", ")}`);
  }
  if (manifestMotions.length > 0) {
    runReport.diagnostic(`Motions (${manifestMotions.length}): ${manifestMotions.map((m) => m.preset ? `${m.id} (${m.preset})` : m.id).join(", ")}`);
  }
  if (timelineValidation) {
    runReport.diagnostic(
      `Validation: ${timelineValidation.errors.length} error(s), ${timelineValidation.warnings.length} warning(s)`,
    );
    for (const issue of [...timelineValidation.errors, ...timelineValidation.warnings]) {
      const where = [issue.clipName ? `clip ${issue.clipName}` : "", issue.trackName ? `track ${issue.trackName}` : "", issue.timecode ?? ""]
        .filter(Boolean)
        .join(", ");
      runReport.diagnostic(`  ${issue.severity} [${issue.code}] ${issue.message}${where ? ` (${where})` : ""}`);
    }
  }
  if (references.length > 0) {
    runReport.diagnostic("Reference warnings:");
    for (const warning of references) runReport.diagnostic(`  warn [${warning.code}] ${warning.message}`);
  }
  runReport.diagnostic("");

  for (const clip of clips) {
    const isActive = targetFrame === null || (targetFrame >= getClipStartFrame(clip, fps) && targetFrame < getClipEndFrame(clip, fps, composition.duration));
    if (!isActive) continue;
    const lines = clip.type === "audio" || clip.type === "sound" || clip.type === "tts"
      ? describeAudioClip(clip, fps, composition.duration)
      : describeVisualClip(clip as VisualClip, fps, composition.duration);
    for (const line of lines) runReport.diagnostic(line);
  }
}
