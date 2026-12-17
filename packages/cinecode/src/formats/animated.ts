import { stat } from "node:fs/promises";
import { join } from "node:path";
import { pipeFramesToFfmpeg } from "../binary/ffmpeg.js";
import type { GifDitherMode } from "../core/output-plan.js";
import { createError, ErrorCode } from "../errors/index.js";
import { createScopedTempDir } from "../pipeline/lifecycle-utils.js";
import { withAtomicOutput } from "../shared/atomic-fs.js";
import { frameStream, runFfmpeg, writeFrames, type FfmpegResult, type FrameSource } from "./common.js";

export const FFMPEG_GIF_DITHER: Readonly<Record<GifDitherMode, string>> = {
  "floyd-steinberg": "floyd_steinberg",
  "sierra-2": "sierra2",
  atkinson: "atkinson",
  none: "none",
};

export function gifFilterParts(options: {
  readonly fps: number;
  readonly maxWidth?: number;
  readonly quality?: number;
  readonly dither?: GifDitherMode;
}): {
  readonly chain: string;
  readonly maxColors: number;
  readonly paletteGen: string;
  readonly paletteUse: string;
  readonly singlePassFilter: string;
} {
  const { fps, maxWidth, quality = 8, dither = "floyd-steinberg" } = options;
  const maxColors = Math.max(16, Math.min(256, Math.round((256 * quality) / 8)));
  const chain = [`fps=${fps}`, ...(maxWidth ? [`scale=${maxWidth}:-1:flags=lanczos`] : [])].join(",");
  const paletteGen = `palettegen=max_colors=${maxColors}:stats_mode=diff`;
  const paletteUse = `paletteuse=dither=${FFMPEG_GIF_DITHER[dither]}:diff_mode=rectangle`;
  return {
    chain,
    maxColors,
    paletteGen,
    paletteUse,
    singlePassFilter: `${chain},split[s0][s1];[s0]${paletteGen}[p];[s1][p]${paletteUse}`,
  };
}

export interface AnimatedPngOptions {
  readonly fps?: number;
  readonly overwrite?: boolean;
  readonly plays?: number;
  readonly maxFrames?: number;
  readonly cacheDir?: string;
  readonly tempRoot?: string;
  readonly jobId?: string;
  readonly inputFormat?: "png" | "rgba";
  readonly width?: number;
  readonly height?: number;
}

export interface AnimatedPngResult extends FfmpegResult {
  readonly frames: number;
  readonly width: number;
  readonly height: number;
}

export interface AnimatedGifOptions {
  readonly fps?: number;
  readonly overwrite?: boolean;
  readonly maxWidth?: number;
  readonly quality?: number;
  readonly dither?: GifDitherMode;
  readonly loops?: number;
  readonly maxFrames?: number;
  readonly cacheDir?: string;
  readonly tempRoot?: string;
  readonly jobId?: string;
  readonly inputFormat?: "png" | "rgba";
  readonly width?: number;
  readonly height?: number;
}

export interface AnimatedGifResult extends FfmpegResult {
  readonly frames: number;
  readonly width: number;
  readonly height: number;
  readonly fileSize: number;
}

async function pipeAnimatedTarget(options: {
  readonly frames: FrameSource;
  readonly outputPath: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly overwrite: boolean;
  readonly maxFrames?: number;
  readonly extraArgs: readonly string[];
  readonly label: string;
}): Promise<{ readonly success: boolean; readonly outputPath: string; readonly error?: string; readonly frames: number; readonly width: number; readonly height: number }> {
  if (!options.overwrite && (await stat(options.outputPath).catch(() => null))) {
    return { success: false, outputPath: options.outputPath, error: "Output exists (use overwrite)", frames: 0, width: 0, height: 0 };
  }
  let pipedCount = 0;
  let encodeError: string | undefined;
  let ok = false;
  try {
    await withAtomicOutput(options.outputPath, async (stagedOutput) => {
      const args = [
        "-v", "error",
        ...(options.overwrite ? ["-y"] : ["-n"]),
        "-f", "rawvideo",
        "-pix_fmt", "rgba",
        "-s", `${options.width}x${options.height}`,
        "-r", String(options.fps),
        "-i", "-",
        ...options.extraArgs,
        stagedOutput,
      ];
      const { code, stderr, count, error } = await pipeFramesToFfmpeg({
        args,
        frames: frameStream(options.frames),
        maxFrames: options.maxFrames,
      });
      pipedCount = count;
      if (count === 0) encodeError = "No frames supplied";
      else if (error) encodeError = `Failed to spawn ffmpeg: ${error.message}`;
      else if (code !== 0) encodeError = `ffmpeg failed: ${stderr}`;
      if (encodeError) throw createError(ErrorCode.CC4002, { details: encodeError });
      ok = true;
    });
  } catch (err) {
    if (!encodeError) encodeError = err instanceof Error ? err.message : String(err);
  }
  const hasFrames = pipedCount > 0;
  return ok
    ? { success: true, outputPath: options.outputPath, frames: pipedCount, width: hasFrames ? options.width : 0, height: hasFrames ? options.height : 0 }
    : { success: false, outputPath: options.outputPath, error: encodeError, frames: pipedCount, width: hasFrames ? options.width : 0, height: hasFrames ? options.height : 0 };
}

export async function encodeApng(
  frames: FrameSource,
  outputPath: string,
  options: AnimatedPngOptions = {},
): Promise<AnimatedPngResult> {
  const { fps = 30, overwrite = false, plays = 0, maxFrames } = options;
  if (options.inputFormat === "rgba" && options.width && options.height) {
    return pipeAnimatedTarget({
      frames,
      outputPath,
      width: options.width,
      height: options.height,
      fps,
      overwrite,
      maxFrames,
      extraArgs: ["-plays", String(plays), "-f", "apng"],
      label: "APNG",
    });
  }
  const scoped = await createScopedTempDir({
    cacheDir: options.cacheDir ?? options.tempRoot,
    prefix: "apng",
    jobId: options.jobId,
  });
  try {
    const written = await writeFrames(frames, scoped.path, { maxFrames });
    if (written.count === 0) {
      return { success: false, outputPath, error: "No frames supplied", frames: 0, width: 0, height: 0 };
    }
    const result = await runFfmpeg([
      "-v", "error",
      ...(overwrite ? ["-y"] : ["-n"]),
      "-framerate", String(fps),
      "-start_number", "0",
      "-i", join(scoped.path, written.pattern),
      "-c:v", "apng",
      "-pix_fmt", "rgba",
      "-f", "apng",
      "-plays", String(Math.max(0, Math.round(plays))),
      outputPath,
    ]);
    return { ...result, frames: written.count, width: written.width, height: written.height };
  } finally {
    await scoped.cleanup();
  }
}

export async function encodeGif(
  frames: FrameSource,
  outputPath: string,
  options: AnimatedGifOptions = {},
): Promise<AnimatedGifResult> {
  const { fps = 12, overwrite = false, maxWidth, quality = 8, dither = "floyd-steinberg", loops = 0, maxFrames } = options;
  if (options.inputFormat === "rgba" && options.width && options.height) {
    const { singlePassFilter } = gifFilterParts({ fps, maxWidth, quality, dither });
    const piped = await pipeAnimatedTarget({
      frames,
      outputPath,
      width: options.width,
      height: options.height,
      fps,
      overwrite,
      maxFrames,
      extraArgs: ["-vf", singlePassFilter, "-loop", String(Math.max(0, Math.round(loops))), "-f", "gif"],
      label: "GIF",
    });
    const fileSize = piped.success ? ((await stat(outputPath).catch(() => null))?.size ?? 0) : 0;
    return { ...piped, fileSize };
  }
  const scoped = await createScopedTempDir({
    cacheDir: options.cacheDir ?? options.tempRoot,
    prefix: "gif",
    jobId: options.jobId,
  });
  try {
    const written = await writeFrames(frames, scoped.path, { maxFrames });
    if (written.count === 0) {
      return { success: false, outputPath, error: "No frames supplied", frames: 0, width: 0, height: 0, fileSize: 0 };
    }
    const { chain, paletteGen, paletteUse } = gifFilterParts({ fps, maxWidth, quality, dither });
    const palettePath = join(scoped.path, "palette.png");
    const source = join(scoped.path, written.pattern);
    const palettePass = await runFfmpeg([
      "-v", "error", "-y",
      "-framerate", String(fps),
      "-start_number", "0",
      "-i", source,
      "-vf", `${chain},${paletteGen}`,
      palettePath,
    ]);
    if (!palettePass.success) {
      return {
        success: false,
        outputPath,
        error: `Palette generation failed: ${palettePass.error}`,
        frames: written.count,
        width: written.width,
        height: written.height,
        fileSize: 0,
      };
    }
    const encoded = await runFfmpeg([
      "-v", "error",
      ...(overwrite ? ["-y"] : ["-n"]),
      "-framerate", String(fps),
      "-start_number", "0",
      "-i", source,
      "-i", palettePath,
      "-lavfi", `[0:v]${chain}[x];[x][1:v]${paletteUse}`,
      "-loop", String(Math.max(0, Math.round(loops))),
      outputPath,
    ]);
    const fileSize = (await stat(outputPath).catch(() => null))?.size ?? 0;
    return { ...encoded, frames: written.count, width: written.width, height: written.height, fileSize };
  } finally {
    await scoped.cleanup();
  }
}
