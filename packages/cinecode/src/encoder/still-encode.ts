import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { resolveBinary } from "../binary/resolver.js";
import { DEFAULT_IMAGES } from "../config/defaults.js";
import { createError, ErrorCode } from "../errors/index.js";
import { buildHdrColorArgs, type HdrMetadata } from "./index.js";
import { runFfmpeg, type FfmpegResult } from "./output-common.js";

export type StillImageFormat = "png" | "jpg" | "webp" | "avif";

export interface StillImageOptions {
  readonly overwrite?: boolean;
  /** 0-100 quality for WebP, JPEG, and AVIF. */
  readonly quality?: number;
  readonly lossless?: boolean;
  readonly alpha?: boolean;
  readonly hdr?: HdrMetadata;
}

export function probeAvifEncoder(): string | null {
  try {
    const ffmpegPath = resolveBinary("ffmpeg").path;
    const probe = spawnSync(ffmpegPath, ["-v", "error", "-encoders"], { encoding: "utf8", timeout: 4000 });
    const text = probe.stdout ?? "";
    for (const candidate of ["libaom-av1", "libsvtav1", "librav1e"]) {
      if (text.includes(candidate)) return candidate;
    }
    return null;
  // Note: handled: binary probe throws CC7002 when caller selects AVIF
  } catch {
    return null;
  }
}

/** Encode a single PNG frame buffer into a still image format via ffmpeg (or direct PNG write). */
export async function encodeStillImage(
  frame: Buffer,
  outputPath: string,
  format: StillImageFormat,
  options: StillImageOptions = {},
): Promise<FfmpegResult> {
  const { overwrite = false, alpha = false, hdr } = options;
  if (format === "png" && !hdr) {
    await writeFile(outputPath, frame, { flag: overwrite ? "w" : "wx" });
    return { success: true, outputPath };
  }

  const codec: string[] = [];
  if (format === "png") {
    codec.push("-c:v", "png", "-f", "image2", "-pix_fmt", alpha ? "rgba" : "rgb24");
  } else if (format === "jpg") {
    const q = Math.max(2, Math.round(31 - (options.quality ?? DEFAULT_IMAGES.quality) * 0.29));
    codec.push("-c:v", "mjpeg", "-f", "image2", "-pix_fmt", "yuvj420p", "-q:v", String(q));
  } else if (format === "avif") {
    const encoder = probeAvifEncoder();
    if (!encoder) {
      throw createError(
        ErrorCode.CC7002,
        { reason: "AVIF still encoding requires ffmpeg with libaom-av1, libsvtav1, or librav1e" },
        { fixHint: "Install an ffmpeg build with AV1 encoding enabled, or choose --format webp or --format png." },
      );
    }
    const q = Math.max(0, Math.min(63, Math.round(63 - ((options.quality ?? DEFAULT_IMAGES.quality) / 100) * 50)));
    codec.push("-c:v", encoder, "-f", "avif", "-crf", String(q), "-pix_fmt", alpha ? "yuva420p" : "yuv420p");
    if (encoder === "libaom-av1") codec.push("-still-picture", "1", "-usage", "allintra");
  } else {
    const q = Math.max(0, Math.min(100, Math.round(options.quality ?? DEFAULT_IMAGES.quality)));
    codec.push("-f", "webp", "-c:v", "libwebp", "-quality", String(q));
    if (options.lossless) codec.push("-lossless", "1");
    codec.push("-pix_fmt", alpha ? "yuva420p" : "yuv420p");
  }
  if (hdr) codec.push(...buildHdrColorArgs(hdr));
  return runFfmpeg(
    ["-v", "error", ...(overwrite ? ["-y"] : ["-n"]), "-f", "image2pipe", "-i", "-", ...codec, "-frames:v", "1", outputPath],
    frame,
  );
}

export interface AnimatedWebpOptions {
  readonly fps?: number;
  readonly quality?: number;
  readonly lossless?: boolean;
  readonly overwrite?: boolean;
  readonly maxWidth?: number;
}

/** Encode frames as an animated WebP (lossy or lossless). */
export async function encodeAnimatedWebp(
  frames: readonly Buffer[],
  outputPath: string,
  options: AnimatedWebpOptions = {},
): Promise<FfmpegResult> {
  if (frames.length === 0) return { success: false, outputPath, error: "No frames supplied" };
  const { fps = 30, quality = 80, lossless = false, overwrite = false, maxWidth } = options;
  const filters = maxWidth ? ["-vf", `scale=${maxWidth}:-2:flags=lanczos`] : [];
  return runFfmpeg(
    [
      "-v", "error",
      ...(overwrite ? ["-y"] : ["-n"]),
      "-f", "image2pipe",
      "-framerate", String(fps),
      "-i", "-",
      ...filters,
      "-c:v", "libwebp",
      "-quality", String(Math.max(0, Math.min(100, Math.round(quality)))),
      ...(lossless ? ["-lossless", "1"] : []),
      "-loop", "0",
      outputPath,
    ],
    Buffer.concat([...frames]),
  );
}
