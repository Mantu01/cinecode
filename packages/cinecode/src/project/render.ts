export type ColorManagementInput =
  | "srgb"
  | "linear"
  | {
      readonly workingColorSpace?: "srgb" | "linear-srgb" | "rec709" | "acescg";
      readonly outputColorSpace?: "srgb" | "rec709" | "display-p3" | "rec2020";
      readonly enabled?: boolean;
    };

export function normalizeColorManagement(
  input: ColorManagementInput | undefined,
): { workingColorSpace?: "srgb" | "linear-srgb" | "rec709" | "acescg"; outputColorSpace?: "srgb" | "rec709" | "display-p3" | "rec2020"; enabled?: boolean } | undefined {
  if (!input) return undefined;
  if (typeof input === "string") {
    if (input === "linear") {
      return { workingColorSpace: "linear-srgb", outputColorSpace: "srgb", enabled: true };
    }
    return { workingColorSpace: "srgb", outputColorSpace: "srgb", enabled: true };
  }
  return input;
}

import { mkdir, stat } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import type { CinecodeConfig, Composition, QualitySetting, RenderFormat } from "../core/types/index.js";
import type { VideoEncoding } from "../core/quality.js";
import { resolveVideoEncoding } from "../core/quality.js";
import { checkFileSize, getPreset } from "../formats/video-presets.js";
import { createRenderJob, type RenderJob } from "../pipeline/index.js";
import type { ProgressHandler } from "../pipeline/progress.js";
import { CinecodeIgnore } from "../config/ignore.js";
import { parseDurationInput, parseTimeInput } from "../core/time-input.js";
import { UsageError } from "../errors/usage-error.js";
import { DEFAULT_RENDER } from "../config/defaults.js";
import type { GifDitherMode } from "../core/output-plan.js";
import { recordWarning } from "../errors/degradations.js";

/** Frame index for a command-line time; malformed input is a usage error. */
export function parseTimeArgument(input: string, fps: number): number {
  const parsed = parseTimeInput(input, fps);
  if (!parsed.ok) throw new UsageError(parsed.error);
  return parsed.time.frame;
}

/** Frame index or time for CLI options (--from, --to, --range); integer is frame index. */
export function parseFrameOrTimeArgument(input: string | number, fps: number): number {
  if (typeof input === "number") return Math.round(input);
  const text = input.trim();
  if (/^-?\d+$/.test(text)) {
    return parseInt(text, 10);
  }
  return parseTimeArgument(text, fps);
}

/** Duration value as seconds; malformed input is a usage error. */
export function parseDurationArgument(value: number | string, fps: number): number {
  const parsed = parseDurationInput(value, fps);
  if (!parsed.ok) throw new UsageError(parsed.error);
  return parsed.seconds;
}

export const OUTPUT_SUBDIRS = {
  videos: "videos",
  audio: "audio",
  images: "images",
  scenes: "scenes",
} as const;

/** Media-index ignore predicate built from `ignorePatterns`; undefined when empty. */
export function mediaIgnore(config: CinecodeConfig): ((relativePath: string) => boolean) | undefined {
  if (!config.ignorePatterns || config.ignorePatterns.length === 0) return undefined;
  const ignore = new CinecodeIgnore({ patterns: config.ignorePatterns, useDefaults: false });
  return (relativePath) => ignore.shouldIgnore(relativePath);
}

export async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
}

/** Appends `-v2`, `-v3`, … when the target exists and overwrite is off. */
export async function resolveOutputPath(basePath: string, overwrite: boolean): Promise<string> {
  if (overwrite) return basePath;
  try {
    await stat(basePath);
  // Note: handled: documented fallback value
  } catch {
    return basePath;
  }
  const dir = dirname(basePath);
  const stem = basename(basePath, extname(basePath));
  let i = 2;
  while (true) {
    const candidate = join(dir, `${stem}-v${i}${extname(basePath)}`);
    try {
      await stat(candidate);
    // Note: handled: documented fallback value
    } catch {
      return candidate;
    }
    i += 1;
  }
}

export function resolveEncoding(
  config: CinecodeConfig,
  overrides: { quality?: QualitySetting; encoding?: VideoEncoding } = {},
): VideoEncoding {
  if (overrides.encoding) return overrides.encoding;
  const platform = getPreset(config.render?.platformPreset ?? "");
  const renderConfig = platform
    ? {
        ...config.render,
        codec: config.render?.codec ?? platform.video.codec,
        crf: config.render?.crf ?? platform.video.crf,
        preset: config.render?.preset ?? platform.video.encoderPreset,
      }
    : config.render;
  return resolveVideoEncoding({ render: renderConfig, quality: overrides.quality });
}


export interface StartRenderOptions {
  readonly composition: Composition;
  readonly outputPath: string;
  readonly cacheDir?: string;
  readonly config: CinecodeConfig;
  readonly seed?: number;
  readonly concurrency?: number | "auto";
  readonly chunkSize?: number;
  readonly memoryBudgetMb?: number;
  readonly overwrite?: boolean;
  readonly fresh?: boolean;
  readonly noCache?: boolean;
  readonly cache?: boolean;
  readonly cacheFrames?: boolean;
  readonly resume?: boolean;
  readonly quality?: QualitySetting;
  readonly stillQuality?: number;
  readonly maxPages?: number;
  readonly encoding?: VideoEncoding;
  readonly format?: RenderFormat;
  readonly content?: import("../core/types/index.js").RenderContent;
  readonly fromFrame?: number;
  readonly toFrame?: number;
  readonly silent?: boolean;
  readonly verbose?: boolean;
  readonly onProgress?: ProgressHandler;
  readonly twoPass?: boolean;
  readonly alpha?: boolean;
  readonly bitrateKbps?: number;
  readonly forceAudio?: boolean;
  readonly audioCodec?: import("../audio/muxer.js").AudioMuxCodec;
  readonly audioBitrateKbps?: number;
  readonly colorManagement?: ColorManagementInput;
  readonly allowInvalidTimeline?: boolean;
  readonly gifQuality?: number;
  readonly gifDither?: GifDitherMode;
  readonly gifMaxFrames?: number;
  readonly fonts?: readonly import("../core/types/index.js").FontEntry[];
  readonly projectRoot: string;
  readonly sourceDir?: string;
  readonly mediaDir?: string;
  readonly strictFonts?: boolean;
  readonly strict?: boolean;
  readonly deterministic?: boolean;
  readonly terminalProgress?: boolean;
  readonly frameErrorPolicy?: "auto" | "placeholder" | "repeat-previous" | "abort";
  readonly entryContent?: string | Buffer;
  readonly entryPath?: string;
  readonly configPath?: string;
  readonly onWarn?: (code: string, message: string) => void;
}

/** Wires a composition into the multi-worker render pipeline. */
export function startCompositionRender(options: StartRenderOptions): RenderJob {
  if (options.resume === true && options.noCache === true) {
    throw new UsageError("--resume requires the frame cache. Remove --no-cache or use --fresh.");
  }
  const encoding = resolveEncoding(options.config, {
    quality: options.quality,
    encoding: options.encoding,
  });
  const concurrency = options.concurrency ?? options.config.render?.concurrency ?? "auto";

  const job = createRenderJob({
    composition: options.composition,
    outputPath: options.outputPath,
    cacheDir: options.cacheDir
      ? resolve(options.projectRoot, options.cacheDir)
      : resolve(options.projectRoot, options.config.cacheDir ?? ".cinecode/cache"),
    seed: options.seed ?? 0,
    concurrency,
    chunkSize: options.chunkSize ?? options.config.render?.chunkSize ?? DEFAULT_RENDER.chunkSize,
    memoryBudgetMb: options.memoryBudgetMb ?? options.config.render?.memoryBudgetMb,
    encoding,
    quality: options.quality,
    stillQuality: options.stillQuality,
    maxPages: options.maxPages,
    format: options.format ?? options.config.render?.format ?? "mp4",
    overwrite: options.overwrite ?? options.config.overwrite ?? false,
    fresh: options.fresh ?? false,
    noCache: options.noCache ?? false,
    cacheFrames:
      options.noCache === true || options.cache === false
        ? false
        : (options.cacheFrames ?? options.config.render?.cache?.frames ?? (options.resume === true || options.cache === true ? true : true)),
    resume: options.resume ?? false,
    fromFrame: options.fromFrame,
    toFrame: options.toFrame,
    silent: options.silent ?? false,
    terminalProgress: options.terminalProgress,
    verbose: options.verbose ?? false,
    onProgress: options.onProgress,
    twoPass: options.twoPass ?? (options.config.render?.twoPass === true),
    alpha: options.alpha ?? (options.config.render?.alpha === true),
    motionBlur: options.config.render?.motionBlur,
    precision: options.config.render?.precision,
    dither: options.config.render?.dither,
    bitDepth: options.config.render?.bitDepth,
    content: options.content ?? options.config.render?.content,
    bitrateKbps: options.bitrateKbps ?? options.config.render?.bitrate,
    forceAudio: options.forceAudio,
    audioCodec: options.audioCodec,
    audioBitrateKbps: options.audioBitrateKbps,
    colorManagement: normalizeColorManagement(options.colorManagement ?? options.config.render?.colorManagement),
    allowInvalidTimeline: options.allowInvalidTimeline,
    gifQuality: options.gifQuality,
    gifDither: options.gifDither,
    gifMaxFrames: options.gifMaxFrames,
    fonts: options.fonts,
    projectRoot: options.projectRoot,
    sourceDir: options.sourceDir,
    mediaDir: options.mediaDir,
    strictFonts: options.deterministic ? true : options.strictFonts,
    strict: options.strict,
    deterministic: options.deterministic,
    frameErrorPolicy: options.frameErrorPolicy ?? options.config.render?.frameErrorPolicy,
    entryContent: options.entryContent,
    entryPath: options.entryPath,
    configPath: options.configPath,
    useSystemFonts: options.deterministic ? false : options.config.render?.useSystemFonts,
    planner: options.config.render?.planner,
    binaries: options.config.binaries,
  });

  const preset = getPreset(options.config.render?.platformPreset ?? "");
  if (!preset?.maxFileSizeMB) return job;
  return {
    ...job,
    promise: job.promise.then((result) => {
      const compliance = checkFileSize(result.fileSize, preset);
      if (!compliance.compliant && compliance.message) {
        if (options.onWarn) options.onWarn("CC1012", compliance.message);
        else recordWarning({ code: "CC1012", message: compliance.message });
      }
      return result;
    }),
  };
}
