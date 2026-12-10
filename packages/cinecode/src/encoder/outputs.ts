import { mkdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createSafeConcatManifest } from "./concat-safe.js";
import { frameFileName, runFfmpeg, writeFramesToDir, type FfmpegResult, type FrameSource } from "./output-common.js";

export { frameFileName, type FfmpegResult, type FrameSource } from "./output-common.js";
export { encodeStillImage, encodeAnimatedWebp, type StillImageFormat, type StillImageOptions, type AnimatedWebpOptions } from "./still-encode.js";
export {
  encodeAnimatedPng,
  encodeAnimatedGif,
  writeSpriteSheet,
  type AnimatedPngOptions,
  type AnimatedPngResult,
  type AnimatedGifOptions,
  type AnimatedGifResult,
  type SpriteSheetOptions,
  type SpriteSheetResult,
} from "./animated-encode.js";

export interface ConvertOptions {
  readonly overwrite?: boolean;
  readonly extraArgs?: readonly string[];
}

/** Transcode a media file to another container/codec. */
export async function convertMediaFormat(
  inputPath: string,
  outputPath: string,
  options: ConvertOptions = {},
): Promise<FfmpegResult> {
  const { overwrite = false, extraArgs = [] } = options;
  return runFfmpeg([
    "-v", "error",
    "-protocol_whitelist", "file,pipe",
    ...(overwrite ? ["-y"] : ["-n"]),
    "-i", inputPath,
    ...extraArgs,
    outputPath,
  ]);
}

export interface StitchOptions {
  readonly overwrite?: boolean;
  readonly cacheDir?: string;
}

/** Concatenate media files with identical codecs using a scoped manifest under `<cacheDir>/tmp/`. */
export async function stitchVideos(
  inputPaths: readonly string[],
  outputPath: string,
  options: StitchOptions = {},
): Promise<FfmpegResult> {
  if (inputPaths.length === 0) return { success: false, outputPath, error: "No input paths supplied" };
  const { overwrite = false } = options;
  const manifestPath = await createSafeConcatManifest(inputPaths, { cacheDir: options.cacheDir });
  try {
    return await runFfmpeg([
      "-v", "error",
      ...(overwrite ? ["-y"] : ["-n"]),
      "-protocol_whitelist", "file,pipe",
      "-f", "concat",
      "-safe", "1",
      "-i", manifestPath,
      "-c", "copy",
      outputPath,
    ]);
  } finally {
    await rm(dirname(manifestPath), { recursive: true, force: true }).catch(() => undefined);
  }
}

export interface SplitSegment {
  readonly start: number;
  readonly end: number;
  readonly outputPath: string;
}

export interface SplitOptions {
  readonly overwrite?: boolean;
}

/** Split a video into segments at given second ranges. */
export async function splitVideo(
  inputPath: string,
  segments: readonly SplitSegment[],
  options: SplitOptions = {},
): Promise<FfmpegResult[]> {
  const { overwrite = false } = options;
  return Promise.all(
    segments.map((segment) =>
      runFfmpeg([
        "-v", "error",
        "-protocol_whitelist", "file,pipe",
        ...(overwrite ? ["-y"] : ["-n"]),
        "-i", inputPath,
        "-ss", String(segment.start),
        "-to", String(segment.end),
        "-c", "copy",
        segment.outputPath,
      ]),
    ),
  );
}

export interface FrameSequenceOptions {
  readonly overwrite?: boolean;
  readonly pattern?: string;
  readonly maxFrames?: number;
}

export interface FrameSequenceResult extends FfmpegResult {
  readonly frames: number;
  readonly width: number;
  readonly height: number;
  readonly directory: string;
  readonly pattern: string;
}

/** Write a directory of per-frame PNG images with zero-based `%05d` naming. */
export async function writeFrameSequence(
  frames: FrameSource,
  outputDir: string,
  options: FrameSequenceOptions = {},
): Promise<FrameSequenceResult> {
  const { overwrite = false, pattern = "frame-%05d.png", maxFrames } = options;
  await mkdir(outputDir, { recursive: true });
  const outputPath = join(outputDir, pattern);
  const existing = await stat(join(outputDir, frameFileName(pattern, 0))).catch(() => null);
  if (existing && !overwrite) {
    return {
      success: false,
      outputPath,
      error: "Frame sequence already exists (use overwrite)",
      frames: 0,
      width: 0,
      height: 0,
      directory: outputDir,
      pattern,
    };
  }
  const written = await writeFramesToDir(frames, outputDir, { pattern, maxFrames });
  if (written.count === 0) {
    return {
      success: false,
      outputPath,
      error: "No frames supplied",
      frames: 0,
      width: 0,
      height: 0,
      directory: outputDir,
      pattern,
    };
  }
  return {
    success: true,
    outputPath,
    frames: written.count,
    width: written.width,
    height: written.height,
    directory: outputDir,
    pattern,
  };
}
