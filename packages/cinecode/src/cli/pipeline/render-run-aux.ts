import type { AudioMuxCodec } from "../../audio/muxer.js";
import type {
  Composition,
  HardwareAcceleration,
  PostProcessEffectConfig,
  PostProcessingConfig,
  QualitySetting,
  RenderFormat,
  VideoCodec,
} from "../../core/types/index.js";
import type { ManifestEntryBase } from "../../core/types/manifest.js";
import { outputPlanFor, OUTPUT_PLANS, STREAM_FORMATS } from "../../core/output-plan.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { type ProgressEvent } from "../../pipeline/progress.js";
import type { RenderJob, RenderResult } from "../../pipeline/index.js";
import { runReport } from "../output/run-report.js";

export interface RenderCliOptions {
  file?: string;
  composition?: string;
  timeline?: string;
  scene?: string;
  all: boolean;
  preview: boolean;
  fps?: number;
  resolution?: string;
  width?: number;
  height?: number;
  range?: string;
  out?: string;
  from?: string;
  to?: string;
  config?: string;
  root?: string;
  concurrency?: number | "auto";
  noCache: boolean;
  cache?: boolean;
  fresh: boolean;
  resume: boolean;
  overwrite: boolean;
  dryRun: boolean;
  explain?: boolean;
  profile?: boolean;
  seed?: number;
  quality?: QualitySetting;
  codec?: VideoCodec;
  crf?: number;
  format?: RenderFormat;
  alpha?: boolean;
  twoPass?: boolean;
  bitrate?: string;
  withAudio?: boolean;
  audioCodec?: AudioMuxCodec;
  audioBitrate?: number;
  colorManagement?: "srgb" | "linear";
  memoryBudget?: string | number;
  verbose?: boolean;
  allowInvalid?: boolean;
  strict?: boolean;
  deterministic?: boolean;
  gifQuality?: number;
  gifDither?: "floyd-steinberg" | "sierra-2" | "atkinson" | "none";
  gifMaxFrames?: number;
  lut?: string;
  noEffects?: boolean;
  effects?: string;
  preset?: string;
  chunkSize?: number;
  hardwareAcceleration?: HardwareAcceleration;
  listPresets?: boolean;
  encoderPreset?: string;
  maxPages?: number;
}

export interface RenderTargetItem {
  readonly id: string;
  readonly name?: string;
  readonly kind: "timeline" | "scene" | "composition";
  readonly composition: Composition;
  readonly entry?: ManifestEntryBase;
  readonly width?: number;
  readonly height?: number;
  readonly fps?: number;
  readonly format?: RenderFormat;
  readonly codec?: VideoCodec;
  readonly quality?: QualitySetting;
  readonly crf?: number;
  readonly duration?: number | string;
}

export function applyPostProcessingOverrides(
  postProcessing: PostProcessingConfig | undefined,
  options: RenderCliOptions,
): PostProcessingConfig | undefined {
  if (options.noEffects) {
    return { ...postProcessing, effects: [] };
  }
  let effects: PostProcessEffectConfig[] = [...(postProcessing?.effects ?? [])];
  if (typeof options.effects === "string" && options.effects !== "") {
    const allowed = new Set(options.effects.split(",").map((s) => s.trim().toLowerCase()));
    effects = effects.filter((e) => allowed.has(e.name.toLowerCase()));
  }
  if (options.lut) {
    effects.push({
      name: "lut",
      params: { file: options.lut, path: options.lut },
      enabled: true,
    });
  }
  return {
    ...postProcessing,
    effects,
  };
}

export function assertFormatFlags(
  format: RenderFormat,
  options: Pick<RenderCliOptions, "gifQuality" | "gifDither" | "gifMaxFrames" | "twoPass" | "withAudio" | "audioCodec">,
): void {
  const gifFlags = [
    ["--gif-quality", options.gifQuality !== undefined],
    ["--gif-dither", options.gifDither !== undefined],
    ["--gif-max-frames", options.gifMaxFrames !== undefined],
  ] as const;
  const used = gifFlags.filter(([, set]) => set).map(([flag]) => flag);
  if (format !== "gif" && used.length > 0) {
    throw createError(ErrorCode.CC1012, {
      reason: `Conflicting parameters: ${used.join(", ")} only apply to GIF output, but the resolved format is '${format}'. Add --format gif`,
    });
  }
  if (options.twoPass === true && outputPlanFor(format).strategy !== "stream") {
    throw createError(ErrorCode.CC1012, {
      reason: `Conflicting parameters: --two-pass needs a streamed video format, but the resolved format is '${format}'`,
    });
  }
  if (
    (options.withAudio === true && !outputPlanFor(format).audio && outputPlanFor(format).strategy !== "audio") ||
    (options.audioCodec !== undefined && !outputPlanFor(format).audio)
  ) {
    throw createError(ErrorCode.CC1008, {
      format,
      supported: STREAM_FORMATS.filter((f) => OUTPUT_PLANS[f].audio !== undefined).join(", "),
      reason: `format "${format}" does not support audio`,
    });
  }
}

export function attachProgress(job: RenderJob): void {
  const onProgress = (event: ProgressEvent): void => {
    const current = event.completed ?? event.frame ?? 0;
    const total = event.total ?? event.totalFrames ?? 1;
    if (event.type === "audio-start") {
      runReport.startSpinner("Mixing audio tracks...");
      return;
    }
    if (event.type === "encoding") {
      runReport.startSpinner("Encoding video stream...");
      return;
    }
    if (event.type === "muxing") {
      runReport.startSpinner("Muxing final container...");
      return;
    }
    if (event.type === "done" || event.type === "error") {
      runReport.stopSpinner();
      return;
    }
    if (event.type === "warning") return;
    runReport.progress({
      phase: event.stage,
      current,
      total,
      percent: event.percent,
      unit: "frames",
      fps: event.fps,
      elapsedMs: event.elapsedMs,
      remainingMs: event.remainingMs,
      message: event.message,
    });
  };
  job.on("progress", onProgress);
  job.on("audio-done", () => runReport.stopSpinner("✔ Audio mixing complete"));
  job.on("done", (event) => {
    runReport.stopSpinner();
    if (!runReport.isMachine() && event.message) runReport.diagnostic(`✓ ${event.message}`);
  });
  job.on("error", (event) => {
    runReport.stopSpinner();
    runReport.error(`✗ Error: ${event.message}`);
  });
  job.on("warning", (event) => {
    if (!runReport.isMachine() && event.message) runReport.diagnostic(`⚠ Warning: ${event.message}`);
  });
}

export function buildProfileTargetEntry(
  targetId: string,
  format: RenderFormat,
  fps: number,
  wallClockMs: number,
  result: RenderResult,
): Record<string, unknown> {
  const frames = result.frames ?? Math.max(1, Math.round(result.duration * fps));
  const effectiveFps = wallClockMs > 0 ? Math.round((frames / (wallClockMs / 1000)) * 100) / 100 : 0;
  return {
    targetId,
    format,
    frames,
    wallClockMs,
    timeTakenMs: result.timeTaken,
    effectiveFps,
    cacheReusePercent: Math.round((result.cacheReuse ?? 0) * 100) / 100,
    ...(result.budgetStats ? { budget: result.budgetStats } : {}),
  };
}

export function emitProfileSummary(profileTargets: readonly Record<string, unknown>[]): void {
  if (profileTargets.length === 0) return;
  const totalWallClockMs = profileTargets.reduce((sum, item) => sum + Number(item.wallClockMs ?? 0), 0);
  runReport.result({ profile: { targets: profileTargets, totalWallClockMs } });
  if (!runReport.isMachine()) {
    for (const item of profileTargets) {
      runReport.diagnostic(
        `[PROFILE] ${String(item.targetId)}: ${String(item.wallClockMs)}ms (${String(item.frames)} frames, ${String(item.effectiveFps)} fps, cache reuse ${String(item.cacheReusePercent)}%)`,
      );
    }
  }
}
