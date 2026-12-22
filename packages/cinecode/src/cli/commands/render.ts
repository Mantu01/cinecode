import { OUTPUT_FORMATS, OUTPUT_PLANS } from "../../core/output-plan.js";
import type { QualitySetting, RenderFormat, VideoCodec } from "../../core/types/index.js";
import type { ManifestEntryBase } from "../../core/types/manifest.js";
import { assembleTimelineComposition, findEntry } from "../../manifest/index.js";
import { createProjectResolver } from "../../project/resolver.js";
import type { PreflightContext } from "../gate/preflight.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { UsageError } from "../../errors/usage-error.js";
import { isCancellation } from "../../errors/exit-codes.js";
import { runReport, reportResolution } from "../output/run-report.js";
import { renderTable } from "../output/table.js";
import { orchestrateRender, type RenderCliOptions, type RenderTargetItem } from "../pipeline/render-run.js";

type TargetEntryRecord = ManifestEntryBase & {
  width?: number;
  height?: number;
  fps?: number;
  format?: RenderFormat;
  codec?: VideoCodec;
  quality?: QualitySetting;
  duration?: number | string;
};

function targetItem(
  kind: RenderTargetItem["kind"],
  id: string,
  composition: RenderTargetItem["composition"],
  entry?: TargetEntryRecord,
  fallback?: Partial<RenderTargetItem>,
): RenderTargetItem {
  return {
    id,
    name: entry?.name ?? fallback?.name ?? id,
    kind,
    composition,
    ...(entry ? { entry } : {}),
    width: entry?.width ?? fallback?.width,
    height: entry?.height ?? fallback?.height,
    fps: entry?.fps ?? fallback?.fps,
    format: entry?.format ?? fallback?.format,
    codec: entry?.codec ?? fallback?.codec,
    quality: entry?.quality ?? fallback?.quality,
    duration: entry?.duration ?? fallback?.duration ?? composition.duration,
  };
}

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
  if (options.listFormats) {
    const formats = OUTPUT_FORMATS.map((f) => OUTPUT_PLANS[f]);
    if (!runReport.isMachine()) {
      const rows = formats.map((plan) => [
        plan.format,
        plan.strategy,
        plan.codecs.join(", ") || "-",
        plan.alpha ? "yes" : "no",
        plan.description,
      ]);
      runReport.diagnostic(renderTable(rows, { headers: ["FORMAT", "STRATEGY", "CODECS", "ALPHA", "DESCRIPTION"], separator: true }));
    }
    runReport.result({ formats });
    runReport.note(`${formats.length} format(s) listed`);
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
        targets.push(targetItem(pre.kind === "file" ? "composition" : pre.kind, pre.id, pre.composition!, pre.entry as TargetEntryRecord | undefined, {
          name: pre.name, width: pre.width, height: pre.height, fps: pre.fps,
          format: pre.format as RenderFormat | undefined, codec: pre.codec as VideoCodec | undefined,
          quality: pre.quality as QualitySetting | undefined, duration: pre.duration,
        }));
      }
    } else if (resolved.mode === "file" || !resolved.manifest) {
      for (const comp of await resolved.selected()) {
        targets.push(targetItem("composition", comp.name, comp, undefined, {
          width: comp.width, height: comp.height, fps: comp.fps, duration: comp.duration,
        }));
      }
    } else if (resolved.selection.kind === "scene") {
      const entry = findEntry(resolved.manifest.manifest.scenes ?? [], resolved.selection.id!, "scene");
      const comp = (await resolved.selected())[0]!;
      targets.push(targetItem("scene", entry.id, comp, entry as TargetEntryRecord));
    } else {
      const timelines = resolved.manifest.manifest.timelines ?? [];
      for (const id of resolved.selection.ids) {
        const entry = findEntry(timelines, id, "timeline");
        const comp = await assembleTimelineComposition(resolved.manifest, entry.id);
        targets.push(targetItem("timeline", entry.id, comp, entry as TargetEntryRecord));
      }
    }

    await orchestrateRender(resolved, targets, options);
  } catch (error) {
    if (isCancellation(error)) throw createError(ErrorCode.CC4003, {}, { cause: error });
    throw error;
  }
  if (options.dryRun || options.explain) {
    runReport.note(options.explain ? "parameters explained" : "dry run: plan printed");
  }
  runReport.result({ rendered: runReport.artifactCount() });
}
