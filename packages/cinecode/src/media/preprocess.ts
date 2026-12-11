import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { resolveBinary } from "../binary/resolver.js";
import type { VideoEditOptions } from "../core/types/clips.js";

export type { VideoEditOptions };

export async function preprocessVideo(
  src: string,
  options: VideoEditOptions,
  cacheDir: string,
): Promise<string> {
  const filters: string[] = [];

  if (options.trimStart !== undefined || options.trimEnd !== undefined) {
    const start = options.trimStart ?? 0;
    const end = options.trimEnd ?? Infinity;
    filters.push(`trim=start=${start}:end=${end}`);
    filters.push("setpts=PTS/STARTPTS");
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
    filters.push(`fade=t=in:st=0:d=${options.fadeDuration}`);
    filters.push(`fade=t=out:st=END-${options.fadeDuration}:d=${options.fadeDuration}`);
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

    return new Promise((resolvePromise, reject) => {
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

      const child = spawn(resolveBinary("ffmpeg").path, args, { windowsHide: true });
      child.on("close", async (code) => {
        if (code !== 0) {
          await rm(tempPath, { force: true }).catch(() => undefined);
          reject(new Error(`FFmpeg preprocess failed: ${code}`));
          return;
        }
        try {
          await rename(tempPath, cachePath);
          resolvePromise(cachePath);
        } catch (err) {
          await rm(tempPath, { force: true }).catch(() => undefined);
          reject(err);
        }
      });
      child.on("error", async (err) => {
        await rm(tempPath, { force: true }).catch(() => undefined);
        reject(err);
      });
    });
  }
}
