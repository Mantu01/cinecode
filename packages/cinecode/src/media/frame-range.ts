import { spawn } from "node:child_process";
import { resolveBinary } from "../binary/resolver.js";
import { DEFAULT_IMAGES } from "../config/defaults.js";
import { frameCacheKey, getDefaultFrameCache, type FrameCache } from "./frame-cache.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { getVideoResolution } from "./frames.js";

export type FrameOutputFormat = "rgba" | "png" | "webp";

export interface FrameExtractOptions {
  readonly format?: FrameOutputFormat;
  readonly width?: number;
  readonly height?: number;
  readonly fps?: number;
  readonly quality?: number;
  readonly cache?: FrameCache;
  readonly useCache?: boolean;
}

function outputFormatArgs(format: FrameOutputFormat, quality: number): string[] {
  switch (format) {
    case "rgba":
      return ["-f", "rawvideo", "-pix_fmt", "rgba"];
    case "webp":
      return ["-f", "image2pipe", "-c:v", "libwebp", "-quality", String(Math.max(1, Math.min(100, quality)))];
    case "png":
      return ["-f", "image2pipe", "-c:v", "png"];
  }
}

function scaleArgs(options: FrameExtractOptions): string[] {
  if (options.width === undefined && options.height === undefined) return [];
  const width = options.width !== undefined ? String(Math.max(1, Math.round(options.width))) : "-2";
  const height = options.height !== undefined ? String(Math.max(1, Math.round(options.height))) : "-2";
  return ["-vf", `scale=${width}:${height}:flags=lanczos`];
}

function seekToTimestamp(timestampSeconds: number): number {
  if (!Number.isFinite(timestampSeconds)) return 0;
  return Math.max(0, timestampSeconds);
}

function collectFfmpeg(args: readonly string[]): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const child = spawn(resolveBinary("ffmpeg").path, [...args], { windowsHide: true });
    const chunks: Buffer[] = [];
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      reject(new Error(`Failed to spawn ffmpeg: ${error.message}`));
    });
    child.on("close", (code) => {
      if (code !== 0) {
        reject(createError(ErrorCode.CC2601, { reason: stderr.trim() || `exit code ${code}` }));
        return;
      }
      const buffer = Buffer.concat(chunks);
      if (buffer.length === 0) {
        reject(createError(ErrorCode.CC2602, { time: "requested" }));
        return;
      }
      resolve(buffer);
    });
  });
}

async function extractFrameUncached(
  videoPath: string,
  timestampSeconds: number,
  options: FrameExtractOptions,
): Promise<Buffer> {
  const format = options.format ?? "png";
  const timestamp = seekToTimestamp(timestampSeconds);
  return collectFfmpeg([
    "-v", "error", "-protocol_whitelist", "file,pipe", "-ss", String(timestamp), "-accurate_seek", "-i", videoPath,
    "-frames:v", "1",
    ...scaleArgs(options),
    ...outputFormatArgs(format, options.quality ?? DEFAULT_IMAGES.quality),
    "-",
  ]);
}

export async function extractFrame(
  videoPath: string,
  timestampSeconds: number,
  options: FrameExtractOptions = {},
): Promise<Buffer> {
  if (options.useCache === false) return extractFrameUncached(videoPath, timestampSeconds, options);
  const cache = options.cache ?? getDefaultFrameCache();
  const key = frameCacheKey({
    source: videoPath,
    timestamp: timestampSeconds,
    format: options.format ?? "png",
    width: options.width,
    height: options.height,
  });
  return cache.getOrLoad(key, () => extractFrameUncached(videoPath, timestampSeconds, options));
}

export async function extractFrames(
  videoPath: string,
  timestamps: readonly number[],
  options: FrameExtractOptions = {},
): Promise<Buffer[]> {
  if (timestamps.length === 0) return [];
  const frames: Buffer[] = [];
  for (const timestamp of timestamps) {
    frames.push(await extractFrame(videoPath, timestamp, options));
  }
  return frames;
}

export async function* extractFrameRange(
  videoPath: string,
  startSec: number,
  endSec: number,
  fps: number,
  options: FrameExtractOptions = {},
): AsyncIterable<Buffer> {
  const start = seekToTimestamp(startSec);
  const end = Math.max(start, endSec);
  const duration = end - start;
  if (duration <= 0 || fps <= 0) return;
  const resolution = await getVideoResolution(videoPath).catch(() => ({ width: 1920, height: 1080 }));
  const width = options.width !== undefined ? Math.max(1, Math.round(options.width)) : resolution.width;
  const height = options.height !== undefined ? Math.max(1, Math.round(options.height)) : resolution.height;
  const frameBytes = width * height * 4;
  const scale = options.width !== undefined || options.height !== undefined;
  const vf = scale ? `fps=${fps},scale=${width}:${height}:flags=lanczos` : `fps=${fps}`;
  const args = [
    "-v", "error", "-protocol_whitelist", "file,pipe", "-ss", String(start), "-i", videoPath,
    "-t", String(duration),
    "-vf", vf,
    "-f", "rawvideo",
    "-pix_fmt", "rgba",
    "-",
  ];
  const child = spawn(resolveBinary("ffmpeg").path, args, { windowsHide: true });
  const queue: Buffer[] = [];
  const pendingChunks: Buffer[] = [];
  let pendingBytes = 0;
  let stderr = "";
  let finished = false;
  let failure: Error | null = null;
  let notify: (() => void) | null = null;

  const wake = (): void => {
    const resolver = notify;
    notify = null;
    resolver?.();
  };

  child.stdout.on("data", (chunk: Buffer) => {
    if (chunk.length === 0) return;
    pendingChunks.push(chunk);
    pendingBytes += chunk.length;
    while (pendingBytes >= frameBytes) {
      if (pendingChunks[0]!.length === frameBytes) {
        queue.push(pendingChunks.shift()!);
      } else {
        const frame = Buffer.allocUnsafe(frameBytes);
        let offset = 0;
        while (offset < frameBytes && pendingChunks.length > 0) {
          const head = pendingChunks[0]!;
          const take = Math.min(frameBytes - offset, head.length);
          head.copy(frame, offset, 0, take);
          offset += take;
          if (take === head.length) pendingChunks.shift();
          else pendingChunks[0] = head.subarray(take);
        }
        queue.push(frame);
      }
      pendingBytes -= frameBytes;
    }
    wake();
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  child.on("error", (error) => {
    failure = new Error(`Failed to spawn ffmpeg: ${error.message}`);
    finished = true;
    wake();
  });
  child.on("close", (code) => {
    if (code !== 0) failure = createError(ErrorCode.CC2601, { reason: stderr.trim() || `exit code ${code}` });
    finished = true;
    wake();
  });

  try {
    while (!finished || queue.length > 0) {
      const frame = queue.shift();
      if (frame) {
        yield frame;
        continue;
      }
      if (finished) break;
      await new Promise<void>((resolve) => {
        notify = resolve;
      });
    }
    if (failure) throw failure;
  } finally {
    if (!child.killed && !finished) child.kill("SIGKILL");
  }
}
