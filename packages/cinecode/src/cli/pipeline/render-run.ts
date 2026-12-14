import { existsSync, statSync } from "node:fs";
import { join, dirname, resolve, isAbsolute, extname } from "node:path";
import type { AudioPlacement, Composition } from "../../core/types/index.js";
import { resolveVideoEncoding } from "../../core/quality.js";
import { ensureDir, resolveOutputPath, startCompositionRender } from "../shared/shared.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { runReport } from "../output/run-report.js";
import { resolveRenderParameters } from "../resolve/precedence.js";
import { describeExplainReport, formatExplainReport } from "../resolve/explain.js";
import { outputPlanFor } from "../../core/output-plan.js";
import { assertRenderableFormat } from "../gate/format-preflight.js";
import type { ProjectResolution } from "../resolve/project-resolver.js";
import { runValidation } from "../gate/validation-engine.js";
import { pendingDegradations, recordDegradation } from "../../errors/degradations.js";
import { normalizeColorManagement } from "../shared/color-management.js";
import { expandRenderTargets } from "./render-outputs.js";
import {
  applyPostProcessingOverrides,
  assertFormatFlags,
  attachProgress,
  buildProfileTargetEntry,
  emitProfileSummary,
  type RenderCliOptions,
  type RenderTargetItem,
} from "./render-run-aux.js";

export { assertFormatFlags, type RenderCliOptions, type RenderTargetItem };

export async function orchestrateRender(
  resolution: ProjectResolution,
  targets: readonly RenderTargetItem[],
  options: RenderCliOptions,
): Promise<void> {
  const { config, root, configPath, manifestPath, mode } = resolution;
  const cacheDir = resolution.context.roots.cache;
  const outputDir = resolution.context.roots.output;
  const audioPlacements: AudioPlacement[] = [];
  const overwrite = options.overwrite ?? config.render?.overwrite ?? config.overwrite ?? false;

  const expandedTargets = expandRenderTargets(targets, options, root);

  for (const target of expandedTargets) {
    const targetFlags = {
      ...options,
      ...(target.crf !== undefined && options.crf === undefined ? { crf: target.crf } : {}),
      ...(target.defaultSingleFrame ? { from: options.from ?? "0", to: options.to ?? "1" } : {}),
    };
    const { parameters, preset } = resolveRenderParameters({
      flags: targetFlags,
      selection: {
        id: target.id, name: target.name, width: target.width, height: target.height,
        fps: target.fps, format: target.format, codec: target.codec, quality: target.quality,
        duration: target.duration ?? target.composition.duration,
        workArea: target.composition.workArea,
      },
      project: { root, configPath, manifestPath, mode, selection: `${target.kind} ${target.id}`, config, roots: resolution.context.roots },
      explicit: resolution.context.explicit,
    });
    assertRenderableFormat({
      command: "render",
      format: parameters.format.value,
      fromFrame: parameters.frameWindow.value.from,
      toFrame: parameters.frameWindow.value.to,
      preset: preset?.id,
    });
    assertFormatFlags(parameters.format.value, targetFlags);
  }

  let explicitOutDir: string | undefined;
  let singleOutFile: string | undefined;

  if (options.out) {
    const rawOut = isAbsolute(options.out) ? options.out : resolve(root, options.out);
    if (expandedTargets.length > 1) {
      if (existsSync(rawOut) && statSync(rawOut).isFile()) {
        throw createError(ErrorCode.CC1003, {
          key: "out",
          path: rawOut,
          reason: "a directory path must not be an existing file",
        });
      }
      explicitOutDir = rawOut;
      await ensureDir(explicitOutDir);
    } else if (expandedTargets.length === 1) {
      if (existsSync(rawOut) && statSync(rawOut).isDirectory()) {
        throw createError(ErrorCode.CC1003, {
          key: "out",
          path: rawOut,
          reason: "a file path must not be an existing directory",
        });
      }
      singleOutFile = rawOut;
    }
  }

  if ("all" in resolution && typeof (resolution as { all?: unknown }).all === "function") {
    const validationReport = await runValidation(resolution, { mode: "all", strict: options.strict === true });
    if (!validationReport.ok || (options.strict === true && validationReport.warnings.length > 0)) {
      if (options.allowInvalid && validationReport.errors.length > 0) {
        recordDegradation({
          code: ErrorCode.CC4001,
          what: "rendering with validation errors",
          reason: `${validationReport.errors.length} validation error(s) reported`,
          input: resolution.configPath,
          instead: "render proceeding because --allow-invalid was set",
        });
      } else {
        const problems = [...validationReport.errors, ...(options.strict === true ? validationReport.warnings : [])];
        throw createError(
          ErrorCode.CC1013,
          { count: problems.length },
          {
            location: { file: resolution.configPath },
            fixHint: `Fix reported validation issues: ${problems.map(e => `[${e.code}] ${e.message}`).join("; ")}`,
          },
        );
      }
    }
  }

  const profileTargets: Array<Record<string, unknown>> = [];
  for (const target of expandedTargets) {
    if (!runReport.isMachine()) {
      runReport.diagnostic(`\n▶ ${target.kind === "scene" ? "Scene" : target.kind === "timeline" ? "Timeline" : "Composition"}: ${target.id} — ${target.name ?? target.id}`);
    }
    audioPlacements.push(...(target.composition.audioPlacements ?? []));

    const targetFlags = {
      ...options,
      ...(target.crf !== undefined && options.crf === undefined ? { crf: target.crf } : {}),
      ...(target.defaultSingleFrame ? { from: options.from ?? "0", to: options.to ?? "1" } : {}),
    };
    const { parameters, explain, preset } = resolveRenderParameters({
      flags: targetFlags,
      selection: {
        id: target.id,
        name: target.name,
        width: target.width,
        height: target.height,
        fps: target.fps,
        format: target.format,
        codec: target.codec,
        quality: target.quality,
        duration: target.duration ?? target.composition.duration,
      },
      project: { root, configPath, manifestPath, mode, selection: `${target.kind} ${target.id}`, config, roots: resolution.context.roots },
      explicit: resolution.context.explicit,
    });

    const explained = describeExplainReport(explain);
    runReport.result({ explain: explained });
    runReport.explain(explained);
    runReport.result({ chunkSize: parameters.chunkSize.value, hardwareAcceleration: parameters.hardwareAcceleration.value });
    assertRenderableFormat({
      command: "render",
      format: parameters.format.value,
      fromFrame: parameters.frameWindow.value.from,
      toFrame: parameters.frameWindow.value.to,
      preset: preset?.id,
    });
    assertFormatFlags(parameters.format.value, targetFlags);

    const plan = outputPlanFor(parameters.format.value);
    const previewSuffix = options.preview || parameters.quality.value === "preview" ? ".preview" : "";
    let targetOutputPath: string;

    if (target.explicitOutputPath) {
      targetOutputPath = target.explicitOutputPath;
    } else if (explicitOutDir) {
      const filename = `${target.id}${previewSuffix}${plan.extension}`;
      targetOutputPath = join(explicitOutDir, filename);
    } else if (singleOutFile) {
      const givenExt = extname(singleOutFile);
      if (plan.extension && givenExt.toLowerCase() !== plan.extension.toLowerCase()) {
        runReport.warn(
          ErrorCode.CC1012,
          `Output extension for format '${parameters.format.value}' should be '${plan.extension}'; corrected '${givenExt}' to '${plan.extension}'`,
          singleOutFile,
        );
        targetOutputPath = singleOutFile.slice(0, singleOutFile.length - givenExt.length) + plan.extension;
      } else {
        targetOutputPath = singleOutFile;
      }
    } else {
      targetOutputPath = parameters.outputPath.value;
    }

    if (options.dryRun || options.explain) {
      if (!runReport.isMachine()) runReport.diagnostic(formatExplainReport(explain));
      continue;
    }

    await ensureDir(cacheDir);
    await ensureDir(outputDir);

    const outputPath = await resolveOutputPath(targetOutputPath, overwrite);
    await ensureDir(dirname(outputPath));

    const resolved: Composition = {
      ...target.composition,
      width: parameters.width.value,
      height: parameters.height.value,
      fps: parameters.fps.value,
      postProcessing: applyPostProcessingOverrides(target.composition.postProcessing, options),
    };

    const job = startCompositionRender({
      composition: resolved,
      outputPath,
      config,
      seed: options.seed,
      concurrency: parameters.concurrency.value,
      chunkSize: parameters.chunkSize.value,
      memoryBudgetMb: parameters.memoryBudgetMb.value,
      overwrite,
      fresh: options.fresh,
      resume: options.resume,
      cache: options.cache,
      noCache: options.cache === false || options.noCache === true,
      encoding: {
        ...resolveVideoEncoding({
          render: {
            ...config.render,
            codec: parameters.codec.value,
            crf: parameters.crf.value,
            hardwareAcceleration: options.deterministic ? "off" : parameters.hardwareAcceleration.value,
          },
          quality: parameters.quality.value,
          cacheDir,
        }),
      },
      format: parameters.format.value,
      maxPages: options.maxPages ?? target.defaultMaxPages,
      content: config.render?.content,
      fromFrame: parameters.frameWindow.value.from,
      toFrame: parameters.frameWindow.value.to,
      twoPass: parameters.twoPass.value,
      alpha: parameters.alpha.value,
      bitrateKbps: parameters.bitrate.value ? parseInt(parameters.bitrate.value, 10) : undefined,
      forceAudio: options.withAudio === true,
      audioCodec: options.audioCodec,
      audioBitrateKbps: options.audioBitrate,
      colorManagement: parameters.colorManagement.value,
      allowInvalidTimeline: options.allowInvalid === true,
      fonts: config.fonts,
      projectRoot: root,
      mediaDir: config.mediaDir ?? "media",
      strictFonts: options.deterministic === true || options.strict === true,
      deterministic: options.deterministic === true,
      terminalProgress: false,
      gifQuality: options.gifQuality,
      gifDither: options.gifDither,
      gifMaxFrames: options.gifMaxFrames,
      verbose: options.verbose === true,
      entryPath: manifestPath,
      configPath,
    });
    attachProgress(job);
    const renderStartMs = Date.now();
    const result = await job.promise;
    if (options.profile === true) {
      profileTargets.push(
        buildProfileTargetEntry(target.id, parameters.format.value, parameters.fps.value, Date.now() - renderStartMs, result),
      );
    }
    runReport.artifact({
      kind: plan.strategy === "sequence" ? "sequence" : "video",
      path: result.outputPath,
      units: Math.max(1, Math.round(result.duration * parameters.fps.value)),
      unit: "frames",
    });
    runReport.result({ failedFrames: result.failedFrames ?? 0 });
    if (result.budgetStats) {
      runReport.result({ budget: result.budgetStats });
    }
    const cmNormalized = normalizeColorManagement(parameters.colorManagement.value);
    runReport.result({
      colorManagement: {
        workingColorSpace: cmNormalized?.workingColorSpace ?? "srgb",
        outputColorSpace: cmNormalized?.outputColorSpace ?? "srgb",
        enabled: cmNormalized?.enabled ?? false,
      },
      alpha: {
        enabled: parameters.alpha.value === true,
        mode: parameters.alpha.value === true ? "straight" : "none",
      },
    });
    if (result.audioStats) {
      runReport.result({ audioStats: result.audioStats });
      if (!runReport.isMachine() && result.audioStats.integratedLufs !== undefined) {
        const tp = result.audioStats.truePeakDb !== undefined ? `${result.audioStats.truePeakDb.toFixed(2)} dBTP` : "n/a";
        runReport.diagnostic(`Audio loudness: ${result.audioStats.integratedLufs.toFixed(2)} LUFS, true peak: ${tp}`);
      }
    }
    if (result.containerVerification) {
      runReport.result({ containerVerification: result.containerVerification });
    }
  }

  const sampleRate = config.audio?.sampleRate ?? 48000;
  const channels = config.audio?.channels ?? 2;
  runReport.result({ audioPlacements, audio: { sampleRate, channels } });
  if (options.profile === true) emitProfileSummary(profileTargets);

  if (options.strict === true && pendingDegradations().length > 0) {
    const degs = pendingDegradations();
    const count = degs.length;
    const first = degs[0]!;
    throw createError(ErrorCode.CC1013, {
      count,
      reason: `Strict mode failed with ${count} degradation(s): [${first.code}] ${first.what} - ${first.reason}`,
    });
  }
}
