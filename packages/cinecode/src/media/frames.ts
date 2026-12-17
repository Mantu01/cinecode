import { execFfmpeg, execManagedBinary } from "../binary/ffmpeg.js";
import type { MediaCache } from "./cache.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { recordDegradation } from "../errors/degradations.js";
import { assertNonEmptyMediaFile, assertSafeMediaDimensions } from "./cache-helpers.js";

export {
  extractFrame,
  extractFrames,
  frameRange,
  type FrameOutputFormat,
  type FrameExtractOptions,
} from "./frame-range.js";

export interface FrameExtractorOptions {
  cache: MediaCache;
}

export interface ExtractedFrame {
  readonly buffer: Buffer;
  readonly width: number;
  readonly height: number;
  readonly format: "rgba" | "rgb24";
}

function parseResolution(res: string): { width: number; height: number } {
  const parts = res.split("x");
  const w = Number(parts[0]);
  const h = Number(parts[1]);
  return { width: w, height: h };
}

export async function extractFrameByIndex(
  filePath: string,
  frameIndex: number,
  options: FrameExtractorOptions,
  fps?: number,
): Promise<ExtractedFrame> {
  const cached = await options.cache.getFrame(filePath, frameIndex);
  if (cached) {
    const { width, height } = await getVideoResolution(filePath);
    return { buffer: cached, width, height, format: "rgba" };
  }

  const { width, height } = await getVideoResolution(filePath);
  const buffer = await extractFrameWithFfmpeg(filePath, frameIndex, width, height, fps);
  await options.cache.setFrame(filePath, frameIndex, buffer);

  return { buffer, width, height, format: "rgba" };
}

export async function getVideoResolution(filePath: string): Promise<{ width: number; height: number }> {
  assertNonEmptyMediaFile(filePath);
  const res = await execManagedBinary("ffprobe", [
    "-v", "error", "-protocol_whitelist", "file,pipe", "-select_streams", "v:0",
    "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", filePath,
  ], { collectStdout: true });
  if (res.error) {
    throw createError(ErrorCode.CC2003, { path: filePath, reason: res.error.message }, { location: { file: filePath }, cause: res.error });
  }
  if (res.code !== 0) {
    throw createError(ErrorCode.CC2003, { path: filePath, reason: res.stderr.trim() || "Failed to probe video resolution" }, { location: { file: filePath } });
  }
  const trimmed = res.stdout.toString("utf8").trim();
  if (!trimmed) {
    throw createError(ErrorCode.CC2003, { path: filePath, reason: "No video stream found" }, { location: { file: filePath } });
  }
  const dims = parseResolution(trimmed);
  assertSafeMediaDimensions(dims.width, dims.height, filePath);
  return dims;
}

// Note: Lanczos downscaling preserves crisp video detail across H.264 encode
const SCALE_FILTER = "scale=w=iw:h=ih:flags=lanczos";

async function extractRawFrameBatch(
  filePath: string,
  frameIndex: number,
  count: number,
  width: number,
  height: number,
  fps = 30,
  structuredError = false,
): Promise<Buffer[]> {
  const seekTime = frameIndex / fps;
  const res = await execFfmpeg(
    [
      "-v", "error", "-protocol_whitelist", "file,pipe", "-ss", String(seekTime), "-i", filePath,
      "-frames:v", String(count),
      "-f", "rawvideo",
      "-pix_fmt", "rgba",
      "-vf", SCALE_FILTER,
      "-",
    ],
    { collectStdout: true },
  );
  if (res.error) {
    throw createError(
      ErrorCode.CC4001,
      { frame: frameIndex, source: filePath, reason: `Failed to spawn ffmpeg: ${res.error.message}` },
      { location: { file: filePath }, cause: res.error },
    );
  }
  if (res.code !== 0) {
    if (structuredError) {
      throw createError(
        ErrorCode.CC4001,
        { frame: frameIndex, source: filePath, reason: res.stderr.trim() || `ffmpeg exited with code ${res.code}` },
        { location: { file: filePath } },
      );
    }
    throw createError(
      ErrorCode.CC2601,
      { reason: res.stderr.trim() || `ffmpeg exited with code ${res.code}` },
      { location: { file: filePath } },
    );
  }
  const frameSize = width * height * 4;
  if (count === 1) {
    if (res.stdout.length !== frameSize) {
      throw createError(ErrorCode.CC2205, { expected: frameSize, actual: res.stdout.length }, { location: { file: filePath } });
    }
    return [res.stdout];
  }
  if (res.stdout.length === 0) {
    throw createError(ErrorCode.CC2602, { time: `frame ${frameIndex}` }, { location: { file: filePath } });
  }
  // Runs near EOF yield fewer frames than requested; return all complete frames.
  const available = Math.floor(res.stdout.length / frameSize);
  const frameBuffers: Buffer[] = [];
  for (let i = 0; i < available; i++) {
    frameBuffers.push(res.stdout.subarray(i * frameSize, (i + 1) * frameSize));
  }
  return frameBuffers;
}

async function extractFrameWithFfmpeg(
  filePath: string,
  frameIndex: number,
  width: number,
  height: number,
  fps = 30,
): Promise<Buffer> {
  const frames = await extractRawFrameBatch(filePath, frameIndex, 1, width, height, fps, false);
  return frames[0]!;
}

async function extractFrameBatchWithFfmpeg(
  filePath: string,
  startFrame: number,
  count: number,
  width: number,
  height: number,
  fps = 30,
): Promise<Buffer[]> {
  return extractRawFrameBatch(filePath, startFrame, count, width, height, fps, true);
}

export async function extractFramesByIndex(
  filePath: string,
  startFrame: number,
  count: number,
  options: FrameExtractorOptions,
  fps?: number,
): Promise<ExtractedFrame[]> {
  const frames: ExtractedFrame[] = [];

  const cachedResult = await options.cache.getBatchFrames(filePath, startFrame, count);
  if (cachedResult) {
    let resolution: { width: number; height: number };
    try {
      resolution = await getVideoResolution(filePath);
    } catch (error) {
      throw createError(
        ErrorCode.CC2003,
        { path: filePath, reason: "cached frames exist but the video resolution is unreadable" },
        { location: { file: filePath }, cause: error },
      );
    }
    return cachedResult.map((buffer) => ({ buffer, ...resolution, format: "rgba" as const }));
  }

  try {
    const { width, height } = await getVideoResolution(filePath);
    const buffer = await extractFrameBatchWithFfmpeg(filePath, startFrame, count, width, height, fps);

    for (let i = 0; i < buffer.length; i++) {
      const frameBuffer = buffer[i];
      if (frameBuffer) {
        await options.cache.setFrame(filePath, startFrame + i, frameBuffer);
      }
    }

    for (let i = 0; i < buffer.length; i++) {
      const frameBuffer = buffer[i];
      if (frameBuffer) {
        frames.push({ buffer: frameBuffer, width, height, format: "rgba" });
      }
    }
  } catch (error) {
    recordDegradation({
      code: "CC4001",
      what: "batch frame extraction failed",
      reason: error instanceof Error ? error.message : String(error),
      input: filePath,
      instead: "frames are decoded one at a time",
    });
    for (let i = 0; i < count; i++) {
      try {
        frames.push(await extractFrameByIndex(filePath, startFrame + i, options, fps));
      } catch (frameError) {
        throw createError(
          ErrorCode.CC4001,
          {
            frame: startFrame + i,
            source: filePath,
            reason: frameError instanceof Error ? frameError.message : String(frameError),
          },
          { location: { file: filePath }, cause: frameError },
        );
      }
    }
  }

  return frames;
}

/** Decode frames in memory without writing raw RGBA to disk cache. */
export async function extractFramesInMemory(
  filePath: string,
  startFrame: number,
  count: number,
  resolution?: { readonly width: number; readonly height: number },
  fps?: number,
): Promise<ExtractedFrame[]> {
  if (count <= 0) return [];
  const { width, height } = resolution ?? (await getVideoResolution(filePath));
  const buffers = await extractFrameBatchWithFfmpeg(filePath, startFrame, count, width, height, fps);
  return buffers.map((buffer) => ({ buffer, width, height, format: "rgba" as const }));
}
