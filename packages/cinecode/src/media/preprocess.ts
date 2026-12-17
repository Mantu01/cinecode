import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { execFfmpeg, execManagedBinary } from "../binary/ffmpeg.js";
import { createError, ErrorCode } from "../errors/index.js";
import type { VideoEditOptions } from "../core/types/clips.js";

export type { VideoEditOptions };

export async function preprocessVideo(
  src: string,
  options: VideoEditOptions,
  cacheDir: string,
): Promise<string> {
  const filters: string[] = [];

  if (options.trimStart !== undefined || options.trimEnd !== undefined) {
    const trimArgs = [`start=${options.trimStart ?? 0}`];
    if (options.trimEnd !== undefined) trimArgs.push(`end=${options.trimEnd}`);
    filters.push(`trim=${trimArgs.join(":")}`);
    filters.push("setpts=PTS-STARTPTS");
  }

  if (options.speed && options.speed !== 1) {
    filters.push(`setpts=${1 / options.speed}*PTS`);
  }

  if (options.crop) {
    const { x, y, width, height } = options.crop;
    filters.push(`crop=${width}:${height}:${x}:${y}`);
  }

  if (options.mirror === "horizontal") {
    filters.push("hflip");
  } else if (options.mirror === "vertical") {
    filters.push("vflip");
  }

  if (options.fadeDuration && options.fadeDuration > 0) {
    let sourceDuration: number | undefined;
    if (options.trimEnd !== undefined) {
      sourceDuration = Math.max(0, options.trimEnd - (options.trimStart ?? 0));
    } else {
      const probe = await execManagedBinary(
        "ffprobe",
        ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src],
        { collectStdout: true },
      );
      const parsed = Number.parseFloat(probe.stdout.toString("utf8").trim());
      if (probe.code === 0 && Number.isFinite(parsed) && parsed > 0) {
        sourceDuration = Math.max(0, parsed - (options.trimStart ?? 0));
      }
    }
    const speed = options.speed && options.speed > 0 ? options.speed : 1;
    const effectiveDuration = sourceDuration !== undefined ? sourceDuration / speed : undefined;
    filters.push(`fade=t=in:st=0:d=${options.fadeDuration}`);
    if (effectiveDuration !== undefined && effectiveDuration > options.fadeDuration) {
      filters.push(`fade=t=out:st=${Math.max(0, effectiveDuration - options.fadeDuration)}:d=${options.fadeDuration}`);
    }
  }

  const srcStat = await stat(src).catch(() => null);
  const statTag = srcStat ? `${srcStat.mtimeMs}:${srcStat.size}` : "";
  const filtergraph = filters.join(",");
  const cacheKey = createHash("sha256")
    .update(src + statTag + filtergraph + JSON.stringify(options))
    .digest("hex")
    .slice(0, 16);

  const preprocessedDir = join(cacheDir, "preprocessed");
  const cachePath = join(preprocessedDir, `${cacheKey}.mp4`);

  try {
    await stat(cachePath);
    return cachePath;
  } catch {
    await mkdir(preprocessedDir, { recursive: true });
    const tempPath = `${cachePath}.${randomUUID()}.tmp.mp4`;

    const args = [
      "-v", "error",
      "-y",
      "-i", src,
      ...(filtergraph ? ["-vf", filtergraph] : []),
      "-c:v", "libx264",
      "-crf", "18",
      "-preset", "fast",
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      "-an",
      tempPath,
    ];

    const res = await execFfmpeg(args);
    if (res.error || res.code !== 0) {
      await rm(tempPath, { force: true }).catch(() => undefined);
      throw createError(
        ErrorCode.CC4002,
        { details: res.error?.message ?? (res.stderr.trim() || `FFmpeg preprocess failed with exit code ${res.code}`) },
        { location: { file: src }, cause: res.error },
      );
    }
    try {
      await rename(tempPath, cachePath);
      return cachePath;
    } catch (err) {
      await rm(tempPath, { force: true }).catch(() => undefined);
      throw err;
    }
  }
}
