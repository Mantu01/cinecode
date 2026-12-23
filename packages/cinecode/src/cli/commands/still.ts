import { existsSync, statSync } from "node:fs";
import { resolve, extname } from "node:path";
import { compositionTotalFrames } from "../../core/time/index.js";
import { renderStill, setMediaCacheForRenderer } from "../../renderer/engine.js";
import { emitPdf, emitStill, emitSvg } from "../../formats/emit.js";
import {runReport, reportResolution } from "../output/run-report.js";
import { createProjectResolver } from "../../project/resolver.js";
import { registerProjectFonts } from "../../renderer/text/fonts.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { resolveRenderParameters } from "../../project/precedence.js";
import { describeExplainReport, formatExplainReport } from "../../project/explain.js";
import { FRAME_FORMATS, outputPlanFor, type RenderFormat } from "../../core/output-plan.js";
import { stillScore } from "../../core/quality.js";
import { assertRenderableFormat } from "../../project/format-preflight.js";
import type { StillImageFormat } from "../../formats/still.js";
import { parseTimeArgument, resolveOutputPath } from "../../project/render.js";

export interface StillOptions {
  composition?: string;
  file?: string;
  timeline?: string;
  scene?: string;
  frame?: number;
  time?: string;
  out?: string;
  format?: RenderFormat;
  config?: string;
  root?: string;
  seed?: number;
  overwrite?: boolean;
  dryRun?: boolean;
  explain?: boolean;
  resolution?: string;
  width?: number;
  height?: number;
  transparent?: boolean;
  quality?: number;
}

/** Narrows the resolved format to a still image; the preflight already rejected others. */
function asStillFormat(format: RenderFormat): RenderFormat {
  if (!FRAME_FORMATS.includes(format)) throw createError(ErrorCode.CC1012, { reason: `${format} is not a single-frame format` });
  return format;
}

export async function stillCommand(options: StillOptions, context?: import("../gate/preflight.js").PreflightContext): Promise<void> {
  const project = context?.resolution ?? await createProjectResolver({
    root: options.root,
    config: options.config,
    file: options.file,
    composition: options.composition,
    timeline: options.timeline,
    scene: options.scene,
    requireSelection: true,
  }).resolve();
  if (!context?.resolution) {
    reportResolution(project, (options as { verbose?: boolean }).verbose === true);
  }
  const composition = (await project.selected())[0]!;

  const fps = composition.fps || 30;
  const totalFrames = Math.max(1, compositionTotalFrames(composition));
  if (options.frame !== undefined && options.time !== undefined) {
    throw createError(ErrorCode.CC0001, { reason: "error: option '--frame' cannot be used with option '--time'" });
  }
  if (options.frame !== undefined) {
    if (!Number.isInteger(options.frame) || options.frame < 0) {
      throw createError(ErrorCode.CC0001, { reason: `Frame index must be a non-negative integer, got ${options.frame}` });
    }
    if (options.frame >= totalFrames) {
      throw createError(ErrorCode.CC0001, { reason: `Frame index ${options.frame} is out of range for composition with ${totalFrames} frames [0..${totalFrames - 1}]` });
    }
  }
  if (options.time !== undefined) {
    const parsedTime = parseTimeArgument(options.time, fps);
    if (parsedTime < 0) {
      throw createError(ErrorCode.CC0001, { reason: `Time '${options.time}' resolves to negative frame ${parsedTime}` });
    }
    if (parsedTime >= totalFrames) {
      throw createError(ErrorCode.CC0001, { reason: `Time '${options.time}' resolves to frame ${parsedTime}, which is out of range for composition with ${totalFrames} frames [0..${totalFrames - 1}]` });
    }
  }

  const fontResult = registerProjectFonts(project.config.fonts, {
    projectRoot: project.root,
    mediaDir: project.config.mediaDir ?? "media",
  });
  if (fontResult.errors.length > 0) {
    const font = fontResult.errors[0]!;
    throw createError(
      ErrorCode.CC3006,
      { family: font.family, missing: font.message || "font file unavailable" },
      {
        location: { file: font.path },
        fixHint: "Fix the font entry path or use a supported .ttf/.otf/.ttc file inside the media root.",
      },
    );
  }
  for (const warn of fontResult.warnings) {
    runReport.warn(ErrorCode.CC3006, warn.message ?? `Font warning for '${warn.family}'`, warn.path);
  }

  const { parameters, explain } = resolveRenderParameters({
    flags: {
      resolution: options.resolution,
      width: options.width,
      height: options.height,
      alpha: options.transparent === true ? true : undefined,
      format: options.format as import("../../core/types/index.js").RenderFormat | undefined,
      out: options.out,
      from: options.frame !== undefined ? options.frame : options.time,
      seed: options.seed,
    },
    selection: {
      id: project.selection.id,
      name: composition.name,
      width: composition.width,
      height: composition.height,
      fps: composition.fps,
      duration: composition.duration,
      workArea: composition.workArea,
    },
    project: {
      root: project.root,
      configPath: project.configPath,
      manifestPath: project.manifestPath,
      mode: project.mode,
      selection: project.selection.id ? `${project.selection.kind} ${project.selection.id}` : project.selection.kind,
      config: project.config,
      roots: project.context.roots,
    },
    explicit: project.context.explicit,
    kind: "still",
  });

  const explained = describeExplainReport(explain);
  runReport.result({ explain: explained });
  runReport.explain(explained);
  assertRenderableFormat({
    command: "still",
    format: parameters.format.value,
    fromFrame: parameters.frameWindow.value.from,
    toFrame: parameters.frameWindow.value.to,
    totalFrames: parameters.frameWindow.value.totalFrames,
  });

  if (options.explain || options.dryRun) {
    runReport.result({
      composition: composition.name,
      frame: parameters.frameWindow.value.from,
      output: resolve(parameters.outputPath.value),
      format: parameters.format.value,
      explain: explained,
      dryRun: options.dryRun === true,
    });
    if (!runReport.isMachine()) runReport.diagnostic(formatExplainReport(explain));
    return;
  }

  const media = await project.media();
  setMediaCacheForRenderer(media.cache);

  const frame = options.frame !== undefined
    ? options.frame
    : options.time !== undefined
      ? parseTimeArgument(options.time, fps)
      : (composition.workArea?.inFrame ?? 0);

  const format = asStillFormat(parameters.format.value);
  const plan = outputPlanFor(format);
  let out = parameters.outputPath.value;

  if (options.out) {
    const rawOut = resolve(project.root, options.out);
    if (existsSync(rawOut) && statSync(rawOut).isDirectory()) {
      throw createError(ErrorCode.CC1003, {
        key: "out",
        path: rawOut,
        reason: "a file path must not be an existing directory",
      });
    }
    const givenExt = extname(out);
    if (plan.extension && givenExt.toLowerCase() !== plan.extension.toLowerCase()) {
      runReport.warn(
        ErrorCode.CC1012,
        `Output extension for format '${format}' should be '${plan.extension}'; corrected '${givenExt}' to '${plan.extension}'`,
        out,
      );
    out = out.slice(0, out.length - givenExt.length) + plan.extension;
    }
  }

  const overwrite = options.overwrite ?? project.config.render?.overwrite ?? project.config.overwrite ?? false;
  out = await resolveOutputPath(out, overwrite);

  if (options.transparent === true && !plan.alpha) {
    throw createError(ErrorCode.CC1008, {
      format,
      supported: "png, webp, avif, svg, pdf",
      reason: `Format '${format}' does not support transparency (--transparent)`,
    });
  }
  const keepAlpha = options.transparent === true ? true : plan.defaultAlpha === true;
  const userSetDims = options.width !== undefined || options.height !== undefined || options.resolution !== undefined;
  const imgScale = !userSetDims && project.config.images?.scaleFactor ? project.config.images.scaleFactor : 1;
  const resolvedComp = {
    ...composition,
    width: Math.max(1, Math.round(parameters.width.value * imgScale)),
    height: Math.max(1, Math.round(parameters.height.value * imgScale)),
    fps: parameters.fps.value,
  };
  runReport.expectArtifact("image");

  if (format === "svg" || format === "pdf") {
    const vectorOpts = {
      rootDir: project.root,
      mediaDir: project.config.mediaDir ?? "media",
      sourceDir: project.config.sourceDir ?? "src",
    };
    const pages = format === "svg"
      ? (await emitSvg(resolvedComp, out, frame, { optimize: true, ...vectorOpts }), 1)
      : (await emitPdf(resolvedComp, out, { frames: [frame], title: resolvedComp.name, ...vectorOpts })).pages;
    runReport.artifact({
      kind: "image",
      path: resolve(out),
      units: pages,
      unit: format === "pdf" ? "page" : "frame",
    });
    runReport.result({ composition: composition.name, frame, output: resolve(out), format });
    if (!runReport.isMachine()) {
      const label = format === "pdf" ? "hybrid PDF" : "vector SVG";
      runReport.diagnostic(`Rendered ${label} frame ${frame} (${resolvedComp.width}x${resolvedComp.height}) to ${out}`);
    }
    return;
  }

  const canvas = await renderStill(resolvedComp, frame, options.seed, { alpha: keepAlpha });
  const png = (canvas as { toBuffer(mime: "image/png"): Buffer }).toBuffer("image/png");
  await emitStill(png, out, format as StillImageFormat, {
    alpha: keepAlpha,
    quality: stillScore({ quality: options.quality, configImagesQuality: project.config.images?.quality }),
  });
  runReport.artifact({ kind: "image", path: resolve(out), units: 1, unit: "frame" });
  runReport.result({ composition: composition.name, frame, output: resolve(out), format });
  if (!runReport.isMachine()) {
    runReport.diagnostic(`Rendered frame ${frame} (${resolvedComp.width}x${resolvedComp.height}) to ${out}`);
  }
}


