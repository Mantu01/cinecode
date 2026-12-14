import { listPresets } from "../../encoder/platform-presets.js";
import type { QualitySetting, RenderFormat, VideoCodec } from "../../core/types/index.js";
import type { ManifestEntryBase } from "../../core/types/manifest.js";
import { assembleTimelineComposition, findEntry } from "../../manifest/index.js";
import { createProjectResolver, reportResolution } from "../resolve/project-resolver.js";
import type { PreflightContext } from "../gate/preflight.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { UsageError } from "../shared/usage-error.js";
import { isCancellation } from "../shared/exit-codes.js";
import { runReport } from "../output/run-report.js";
import { renderTable } from "../output/table.js";
import { orchestrateRender, type RenderCliOptions, type RenderTargetItem } from "../pipeline/render-run.js";

export async function renderCommand(rawOptions: RenderCliOptions, context?: PreflightContext): Promise<void> {
  const aliasBag = rawOptions as RenderCliOptions & { time?: string; rangeFlag?: string };
  const options: RenderCliOptions = {
    ...rawOptions,
    from: rawOptions.from ?? aliasBag.time,
    range: rawOptions.range ?? aliasBag.rangeFlag,
  };
  if (options.resume && (options.noCache || options.cache === false)) {
    throw new UsageError("--resume requires the frame cache. Remove --no-cache or use --fresh.");
  }
  if (options.fresh && options.resume) {
    throw new UsageError("Conflicting flags: --fresh and --resume cannot be used together.");
  }
  if (options.noEffects === true && options.effects !== undefined && options.effects !== "") {
    throw new UsageError("Conflicting flags: --no-effects and --effects cannot be used together.");
  }
  if (options.listPresets) {
    const presets = listPresets();
    if (!runReport.isMachine()) {
      const rows = presets.map((preset) => [
        preset.id,
        `${preset.width}x${preset.height}@${preset.fps}`,
        `${preset.format}/${preset.video.codec}`,
        `CRF ${preset.video.crf}`,
        preset.description,
      ]);
      runReport.diagnostic(renderTable(rows, { headers: ["PRESET", "RESOLUTION", "FORMAT", "QUALITY", "DESCRIPTION"], separator: true }));
    }
    runReport.result({ presets });
    runReport.note(`${presets.length} preset(s) listed`);
    return;
  }
  const resolved = context?.resolution ?? await createProjectResolver({
    root: options.root,
    config: options.config,
    file: options.file,
    composition: options.composition,
    timeline: options.timeline,
    scene: options.scene,
    all: options.all,
    requireSelection: true,
    allowAll: true,
  }).resolve();
  if (!context?.resolution) {
    reportResolution(resolved, (options as { verbose?: boolean }).verbose === true);
  }

  if (!options.dryRun && !options.explain) runReport.expectArtifact("video");

  try {
    const targets: RenderTargetItem[] = [];
    if (context?.targets && context.targets.length > 0 && context.targets.every((t) => t.composition !== undefined)) {
      for (const pre of context.targets) {
        const entry = pre.entry as ManifestEntryBase | undefined;
        const entryRecord = entry as (ManifestEntryBase & { width?: number; height?: number; fps?: number; format?: RenderFormat; codec?: VideoCodec; quality?: QualitySetting; duration?: number }) | undefined;
        targets.push({
          id: pre.id,
          name: entry?.name ?? pre.name ?? pre.id,
          kind: pre.kind === "file" ? "composition" : pre.kind,
          composition: pre.composition!,
          ...(entry ? { entry } : {}),
          width: entryRecord?.width ?? pre.width,
          height: entryRecord?.height ?? pre.height,
          fps: entryRecord?.fps ?? pre.fps,
          format: (entryRecord?.format ?? pre.format) as RenderFormat | undefined,
          codec: (entryRecord?.codec ?? pre.codec) as VideoCodec | undefined,
          quality: (entryRecord?.quality ?? pre.quality) as QualitySetting | undefined,
          duration: entryRecord?.duration ?? pre.duration ?? pre.composition!.duration,
        });
      }
    } else if (resolved.mode === "file" || !resolved.manifest) {
      const comps = await resolved.selected();
      for (const comp of comps) {
        targets.push({
          id: comp.name,
          name: comp.name,
          kind: "composition",
          composition: comp,
          width: comp.width,
          height: comp.height,
          fps: comp.fps,
          duration: comp.duration,
        });
      }
    } else if (resolved.selection.kind === "scene") {
      const scenes = resolved.manifest!.manifest.scenes ?? [];
      const entry = findEntry(scenes, resolved.selection.id!, "scene");
      const comp = (await resolved.selected())[0]!;
      const sceneRecord = entry as ManifestEntryBase & { width?: number; height?: number; fps?: number; format?: RenderFormat; codec?: VideoCodec; quality?: QualitySetting; duration?: number };
      targets.push({
        id: entry.id,
        name: entry.name,
        kind: "scene",
        composition: comp,
        entry,
        width: sceneRecord.width,
        height: sceneRecord.height,
        fps: sceneRecord.fps,
        format: sceneRecord.format,
        codec: sceneRecord.codec,
        quality: sceneRecord.quality,
        duration: sceneRecord.duration ?? comp.duration,
      });
    } else {
      const timelines = resolved.manifest!.manifest.timelines ?? [];
      for (const id of resolved.selection.ids) {
        const entry = findEntry(timelines, id, "timeline");
        const comp = await assembleTimelineComposition(resolved.manifest!, entry.id);
        const timelineRecord = entry as ManifestEntryBase & { width?: number; height?: number; fps?: number; format?: RenderFormat; codec?: VideoCodec; quality?: QualitySetting; duration?: number };
        targets.push({
          id: entry.id,
          name: entry.name,
          kind: "timeline",
          composition: comp,
          entry,
          width: timelineRecord.width,
          height: timelineRecord.height,
          fps: timelineRecord.fps,
          format: timelineRecord.format,
          codec: timelineRecord.codec,
          quality: timelineRecord.quality,
          duration: timelineRecord.duration ?? comp.duration,
        });
      }
    }

    await orchestrateRender(resolved, targets, options);
  } catch (error) {
    if (isCancellation(error)) {
      throw createError(ErrorCode.CC4003, {}, { cause: error });
    }
    throw error;
  }
  if (options.dryRun || options.explain) {
    runReport.note(options.explain ? "parameters explained" : "dry run: plan printed");
  }
  runReport.result({ rendered: runReport.artifactCount() });
}
