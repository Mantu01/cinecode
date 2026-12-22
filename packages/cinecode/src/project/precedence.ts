import { resolve } from "node:path";
import type { HardwareAcceleration, QualitySetting, RenderFormat, VideoCodec } from "../core/types/index.js";
import { DEFAULT_RENDER, parseMemoryBudgetMb } from "../config/defaults.js";
import { outputPlanFor } from "../core/output-plan.js";
import { createError, ErrorCode } from "../errors/index.js";
import { OUTPUT_SUBDIRS } from "./render.js";
import { createResourcePlan } from "../pipeline/resource-planner.js";
import type { ColorManagementInput, ExplainReport, PrecedenceOptions, ResolvedRenderParameters } from "./precedence-types.js";
import { validatePrecedenceConflicts } from "./precedence-validate.js";
import { field, resolveAuxiliaryParameters, resolveFrameWindowField } from "./precedence-fields.js";

function normalizeConcurrency(value: number | "auto"): number | "auto" {
  if (value === "auto") return value;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    throw createError(ErrorCode.CC1012, { reason: `Invalid concurrency: ${String(value)}` });
  }
  return Math.floor(parsed);
}

function parseResolutionPair(input: string): { width: number; height: number } {
  const match = input.match(/^(\d+)x(\d+)$/i);
  if (!match) throw createError(ErrorCode.CC1012, { reason: `Invalid resolution format: ${input}. Use WIDTHxHEIGHT (e.g. 1920x1080)` });
  return { width: parseInt(match[1]!, 10), height: parseInt(match[2]!, 10) };
}

export function resolveRenderParameters(options: PrecedenceOptions): {
  parameters: ResolvedRenderParameters;
  explain: ExplainReport;
} {
  const flags = options.flags ?? {};
  const sel = options.selection;
  const project = options.project;
  const config = project?.config;
  const explicit = options.explicit ?? new Set<string>();
  const isStill = options.kind === "still";

  const flagFormat = flags.format !== undefined ? { value: flags.format, source: "--format" } : undefined;
  const selFormat = sel?.format !== undefined ? { value: sel.format, source: "selection" } : undefined;
  // Note: still is an image; render.format describes video output and never applies here
  const cfgFormat = !isStill && explicit.has("render.format") && config?.render?.format !== undefined
    ? { value: config.render.format, key: "render.format" }
    : undefined;
  const defaultFormat: RenderFormat = isStill ? "png" : "mp4";
  const format = field(flagFormat, selFormat, cfgFormat, defaultFormat);
  const formatPlan = outputPlanFor(format.value);

  const flagCodec = flags.codec !== undefined ? { value: flags.codec, source: "--codec" } : undefined;
  const selCodec = sel?.codec !== undefined ? { value: sel.codec, source: "selection" } : undefined;
  // Note: project-wide codec never overrides the resolved format's codec list
  const cfgCodec =
    explicit.has("render.codec") &&
    config?.render?.codec !== undefined &&
    formatPlan.codecs.includes(config.render.codec)
      ? { value: config.render.codec, key: "render.codec" }
      : undefined;
  const codec = field(flagCodec, selCodec, cfgCodec, (formatPlan.codecs[0] as VideoCodec) ?? "h264");

  let flagW: { value: number; source: string } | undefined;
  let flagH: { value: number; source: string } | undefined;
  if (flags.resolution) {
    const pair = parseResolutionPair(flags.resolution);
    flagW = { value: pair.width, source: "--resolution" };
    flagH = { value: pair.height, source: "--resolution" };
  } else {
    if (flags.width !== undefined) flagW = { value: flags.width, source: "--width" };
    if (flags.height !== undefined) flagH = { value: flags.height, source: "--height" };
  }
  const width = field(
    flagW,
    sel?.width !== undefined ? { value: sel.width, source: "selection" } : undefined,
    explicit.has("video.width") && config?.video?.width !== undefined ? { value: config.video.width, key: "video.width" } : undefined,
    1920,
  );
  const height = field(
    flagH,
    sel?.height !== undefined ? { value: sel.height, source: "selection" } : undefined,
    explicit.has("video.height") && config?.video?.height !== undefined ? { value: config.video.height, key: "video.height" } : undefined,
    1080,
  );
  const fps = field(
    flags.fps !== undefined ? { value: flags.fps, source: "--fps" } : undefined,
    sel?.fps !== undefined ? { value: sel.fps, source: "selection" } : undefined,
    explicit.has("video.fps") && config?.video?.fps !== undefined ? { value: config.video.fps, key: "video.fps" } : undefined,
    30,
  );
  const quality = field(
    flags.quality !== undefined ? { value: flags.quality, source: "--quality" } : undefined,
    sel?.quality !== undefined ? { value: sel.quality, source: "selection" } : undefined,
    explicit.has("render.quality") && config?.render?.quality !== undefined ? { value: config.render.quality, key: "render.quality" } : undefined,
    (flags.preview ? "preview" : "medium") as QualitySetting,
  );
  const crf = field(
    flags.crf !== undefined ? { value: flags.crf, source: "--crf" } : undefined,
    undefined,
    explicit.has("render.crf") && config?.render?.crf !== undefined ? { value: config.render.crf, key: "render.crf" } : undefined,
    23,
  );
  const bitrate = field(
    flags.bitrate !== undefined ? { value: String(flags.bitrate), source: "--bitrate" } : undefined,
    undefined,
    explicit.has("render.bitrate") && config?.render?.bitrate !== undefined ? { value: String(config.render.bitrate), key: "render.bitrate" } : undefined,
    undefined as string | undefined,
  );
  const concurrency = field(
    flags.concurrency !== undefined ? { value: normalizeConcurrency(flags.concurrency as number | "auto"), source: "--concurrency" } : undefined,
    undefined,
    explicit.has("render.concurrency") && config?.render?.concurrency !== undefined ? { value: config.render.concurrency, key: "render.concurrency" } : undefined,
    "auto" as number | "auto",
  );
  const chunkSize = field(
    flags.chunkSize !== undefined ? { value: flags.chunkSize, source: "--chunk-size" } : undefined,
    undefined,
    explicit.has("render.chunkSize") && config?.render?.chunkSize !== undefined ? { value: config.render.chunkSize, key: "render.chunkSize" } : undefined,
    DEFAULT_RENDER.chunkSize,
  );
  const hardwareAcceleration = field(
    flags.hardwareAcceleration !== undefined ? { value: flags.hardwareAcceleration, source: "--hardware-acceleration" } : undefined,
    undefined,
    explicit.has("render.hardwareAcceleration") && config?.render?.hardwareAcceleration !== undefined ? { value: config.render.hardwareAcceleration, key: "render.hardwareAcceleration" } : undefined,
    DEFAULT_RENDER.hardwareAcceleration as HardwareAcceleration,
  );

  const parsedFlagBudget = flags.memoryBudget !== undefined
    ? (typeof flags.memoryBudget === "number" ? flags.memoryBudget : parseMemoryBudgetMb(flags.memoryBudget))
    : undefined;
  const parsedCfgBudget = explicit.has("render.memoryBudget") && config?.render?.memoryBudget !== undefined
    ? (typeof config.render.memoryBudget === "number" ? config.render.memoryBudget : parseMemoryBudgetMb(config.render.memoryBudget))
    : undefined;
  const memoryBudgetMb = field(
    parsedFlagBudget !== undefined ? { value: parsedFlagBudget, source: "--memory-budget" } : undefined,
    undefined,
    parsedCfgBudget !== undefined ? { value: parsedCfgBudget, key: "render.memoryBudget" } : undefined,
    undefined as number | undefined,
  );
  const alpha = field(
    flags.alpha !== undefined ? { value: flags.alpha, source: "--alpha" } : undefined,
    undefined,
    explicit.has("render.alpha") && config?.render?.alpha !== undefined ? { value: config.render.alpha, key: "render.alpha" } : undefined,
    formatPlan.defaultAlpha === true,
  );
  const colorManagement = field(
    flags.colorManagement !== undefined ? { value: flags.colorManagement, source: "--color" } : undefined,
    undefined,
    explicit.has("render.colorManagement") && config?.render?.colorManagement !== undefined ? { value: config.render.colorManagement, key: "render.colorManagement" } : undefined,
    "srgb" as ColorManagementInput,
  );
  const twoPass = field(
    flags.twoPass !== undefined ? { value: flags.twoPass, source: "--two-pass" } : undefined,
    undefined,
    explicit.has("render.twoPass") && config?.render?.twoPass !== undefined ? { value: config.render.twoPass, key: "render.twoPass" } : undefined,
    false,
  );

  const frameWindow = resolveFrameWindowField(flags, sel, config, explicit, fps.value, isStill);
  const targetExt = isStill ? formatPlan.extension || `.${format.value}` : formatPlan.extension;
  const outName = sel?.id ?? sel?.name ?? "output";
  const previewSuffix = flags.preview || quality.value === "preview" ? ".preview" : "";
  const subFolder = isStill ? OUTPUT_SUBDIRS.images : OUTPUT_SUBDIRS.videos;
  const defaultDir = project?.roots?.output ?? (project?.root ? resolve(project.root, config?.outputDir ?? "output") : resolve("output"));
  const fallbackPath = resolve(defaultDir, subFolder, `${outName}${previewSuffix}${targetExt}`);

  const outputPath = field(
    flags.out !== undefined ? { value: resolve(project?.root ?? ".", flags.out), source: "--out" } : undefined,
    undefined,
    undefined,
    fallbackPath,
  );
  const overwrite = field(
    flags.overwrite !== undefined ? { value: flags.overwrite, source: "--overwrite" } : undefined,
    undefined,
    explicit.has("render.overwrite") && config?.render?.overwrite !== undefined ? { value: config.render.overwrite, key: "render.overwrite" } : undefined,
    false,
  );

  const aux = resolveAuxiliaryParameters(flags, config, explicit);
  const renderFontsMode = config?.render?.fonts ?? "auto";
  const resolvedStrictFonts = aux.strictFonts.origin !== "default"
    ? aux.strictFonts
    : renderFontsMode === "strict"
      ? { ...aux.strictFonts, value: true, origin: "config" as const, source: "render.fonts", originLabel: "config (render.fonts)" }
      : renderFontsMode === "permissive"
        ? { ...aux.strictFonts, value: false, origin: "config" as const, source: "render.fonts", originLabel: "config (render.fonts)" }
        : { ...aux.strictFonts, value: quality.value === "final" || quality.value === "lossless" };
  const effectivePolicy = aux.frameErrorPolicy.value === "auto"
    ? (resolvedStrictFonts.value || quality.value === "final" || quality.value === "lossless" ? "abort" : "placeholder")
    : aux.frameErrorPolicy.value;

  const parameters: ResolvedRenderParameters = {
    width, height, fps, format, codec, quality, crf, bitrate, concurrency, chunkSize,
    hardwareAcceleration, memoryBudgetMb, alpha, colorManagement, twoPass, outputPath,
    frameWindow, overwrite, ...aux,
    strictFonts: resolvedStrictFonts,
    frameErrorPolicy: { ...aux.frameErrorPolicy, value: effectivePolicy },
  };
  validatePrecedenceConflicts(parameters);

  const resourcePlan = createResourcePlan({
    width: parameters.width.value,
    height: parameters.height.value,
    frameCount: frameWindow.value.totalFrames,
    concurrency: parameters.concurrency.value,
    chunkSize: parameters.chunkSize.value,
    memoryBudgetMb: parameters.memoryBudgetMb.value,
  });

  const explain: ExplainReport = {
    root: project?.root ?? "",
    configPath: project?.configPath ?? "",
    manifestPath: project?.manifestPath ?? "",
    mode: project?.mode ?? "file",
    selection: project?.selection ?? (sel?.id ? `timeline ${sel.id}` : sel?.name ? `composition ${sel.name}` : "none"),
    frameWindow: frameWindow.value,
    parameters,
    resourcePlan,
  };
  return { parameters, explain };
}
