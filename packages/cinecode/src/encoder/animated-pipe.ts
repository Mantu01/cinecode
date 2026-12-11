import { spawn } from "node:child_process";
import { once } from "node:events";
import { stat } from "node:fs/promises";
import type { GifDitherMode } from "../core/output-plan.js";
import { resolveBinary } from "../binary/resolver.js";
import { withAtomicOutput } from "./output.js";
import { recordProcessSpawn } from "../media/instrumentation.js";
import { frameStream, type FfmpegResult, type FrameSource } from "./output-common.js";

const FFMPEG_GIF_DITHER: Readonly<Record<GifDitherMode, string>> = {
  "floyd-steinberg": "floyd_steinberg",
  "sierra-2": "sierra2",
  atkinson: "atkinson",
  none: "none",
};

export interface RawAnimatedPipeOptions {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly overwrite: boolean;
  readonly maxFrames?: number;
}

async function streamRawFramesToFfmpeg(
  frames: FrameSource,
  args: readonly string[],
  maxFrames: number | undefined,
  outputPath: string,
): Promise<{ readonly result: FfmpegResult; readonly count: number }> {
  recordProcessSpawn();
  const child = spawn(resolveBinary("ffmpeg").path, [...args], { windowsHide: true });
  let stderr = "";
  let spawnErr: Error | null = null;
  child.on("error", (err) => {
    spawnErr = err;
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  child.stdin.on("error", () => undefined);

  const exitPromise = new Promise<number | null>((resolve) => {
    child.on("close", (code) => resolve(code));
  });

  let count = 0;
  for await (const frame of frameStream(frames)) {
    if (maxFrames !== undefined && count >= maxFrames) break;
    if (spawnErr) break;
    if (!child.stdin.write(frame)) {
      await once(child.stdin, "drain");
    }
    count += 1;
  }
  child.stdin.end();
  const code = await exitPromise;

  if (count === 0) {
    return {
      result: { success: false, outputPath, error: "No frames supplied" },
      count: 0,
    };
  }
  if (spawnErr) {
    return {
      result: { success: false, outputPath, error: `Failed to spawn ffmpeg: ${(spawnErr as Error).message}` },
      count,
    };
  }
  if (code !== 0) {
    return {
      result: { success: false, outputPath, error: `ffmpeg failed: ${stderr}` },
      count,
    };
  }
  return { result: { success: true, outputPath }, count };
}

/** Encodes raw RGBA frames to APNG directly over FFmpeg stdin with zero temp files. */
export async function pipeRawAnimatedPng(
  frames: FrameSource,
  outputPath: string,
  options: RawAnimatedPipeOptions & { readonly plays?: number },
): Promise<{ readonly success: boolean; readonly outputPath: string; readonly error?: string; readonly frames: number; readonly width: number; readonly height: number }> {
  const { width, height, fps, overwrite, plays = 0, maxFrames } = options;
  let pipedCount = 0;
  let encodeError: string | undefined;
  let ok = false;

  try {
    await withAtomicOutput(outputPath, async (stagedOutput) => {
      const args = [
        "-v", "error",
        ...(overwrite ? ["-y"] : ["-n"]),
        "-f", "rawvideo",
        "-pix_fmt", "rgba",
        "-s", `${width}x${height}`,
        "-r", String(fps),
        "-i", "-",
        "-plays", String(plays),
        "-f", "apng",
        stagedOutput,
      ];
      const { result, count } = await streamRawFramesToFfmpeg(frames, args, maxFrames, outputPath);
      pipedCount = count;
      if (!result.success) {
        encodeError = result.error;
        throw new Error(encodeError ?? "APNG encode failed");
      }
      ok = true;
    });
  } catch (err) {
    if (!encodeError) encodeError = err instanceof Error ? err.message : String(err);
  }

  return ok
    ? { success: true, outputPath, frames: pipedCount, width: pipedCount > 0 ? width : 0, height: pipedCount > 0 ? height : 0 }
    : { success: false, outputPath, error: encodeError, frames: pipedCount, width: pipedCount > 0 ? width : 0, height: pipedCount > 0 ? height : 0 };
}

/** Encodes raw RGBA frames to GIF via single-pass split+palettegen+paletteuse over FFmpeg stdin. */
export async function pipeRawAnimatedGif(
  frames: FrameSource,
  outputPath: string,
  options: RawAnimatedPipeOptions & {
    readonly maxWidth?: number;
    readonly quality?: number;
    readonly dither?: GifDitherMode;
    readonly loops?: number;
  },
): Promise<{ readonly success: boolean; readonly outputPath: string; readonly error?: string; readonly frames: number; readonly width: number; readonly height: number; readonly fileSize: number }> {
  const {
    width,
    height,
    fps,
    overwrite,
    maxWidth,
    quality = 8,
    dither = "floyd-steinberg",
    loops = 0,
    maxFrames,
  } = options;
  const maxColors = Math.max(16, Math.min(256, Math.round((256 * quality) / 8)));
  const chain = [`fps=${fps}`, ...(maxWidth ? [`scale=${maxWidth}:-1:flags=lanczos`] : [])].join(",");
  const filterGraph = `${chain},split[s0][s1];[s0]palettegen=max_colors=${maxColors}:stats_mode=diff[p];[s1][p]paletteuse=dither=${FFMPEG_GIF_DITHER[dither]}:diff_mode=rectangle`;

  let pipedCount = 0;
  let encodeError: string | undefined;
  let ok = false;

  try {
    await withAtomicOutput(outputPath, async (stagedOutput) => {
      const args = [
        "-v", "error",
        ...(overwrite ? ["-y"] : ["-n"]),
        "-f", "rawvideo",
        "-pix_fmt", "rgba",
        "-s", `${width}x${height}`,
        "-r", String(fps),
        "-i", "-",
        "-vf", filterGraph,
        "-loop", String(Math.max(0, Math.round(loops))),
        "-f", "gif",
        stagedOutput,
      ];
      const { result, count } = await streamRawFramesToFfmpeg(frames, args, maxFrames, outputPath);
      pipedCount = count;
      if (!result.success) {
        encodeError = result.error;
        throw new Error(encodeError ?? "GIF encode failed");
      }
      ok = true;
    });
  } catch (err) {
    if (!encodeError) encodeError = err instanceof Error ? err.message : String(err);
  }

  const fileSize = ok ? ((await stat(outputPath).catch(() => null))?.size ?? 0) : 0;
  return ok
    ? { success: true, outputPath, frames: pipedCount, width: pipedCount > 0 ? width : 0, height: pipedCount > 0 ? height : 0, fileSize }
    : { success: false, outputPath, error: encodeError, frames: pipedCount, width: pipedCount > 0 ? width : 0, height: pipedCount > 0 ? height : 0, fileSize: 0 };
}
