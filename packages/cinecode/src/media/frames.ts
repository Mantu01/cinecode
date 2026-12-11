import { spawn } from "node:child_process";
import { resolveBinary } from "../binary/resolver.js";
import type { MediaCache } from "./cache.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { recordDegradation } from "../errors/degradations.js";
import { assertNonEmptyMediaFile, assertSafeMediaDimensions } from "./limits.js";

export {
  extractFrame,
  extractFrames,
  extractFrameRange,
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
  return new Promise((resolve, reject) => {
    const args = [
      "-v", "error", "-protocol_whitelist", "file,pipe", "-select_streams", "v:0",
      "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", filePath,
    ];
    const child = spawn(resolveBinary("ffprobe").path, args, { windowsHide: true });
    let stdout = "";
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.on("close", (code) => {
      if (code !== 0) { reject(new Error("Failed to get video resolution")); return; }
      const trimmed = stdout.trim();
      if (!trimmed) { reject(new Error("No video stream found")); return; }
      const dims = parseResolution(trimmed);
      try { assertSafeMediaDimensions(dims.width, dims.height, filePath); resolve(dims); } catch (err) { reject(err); }
    });
    child.on("error", reject);
  });
}

// Note: Lanczos downscaling preserves crisp video detail across H.264 encode
const SCALE_FILTER = "scale=w=iw:h=ih:flags=lanczos";

async function extractFrameWithFfmpeg(
  filePath: string,
  frameIndex: number,
  width: number,
  height: number,
  fps: number = 30,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const seekTime = frameIndex / fps;
    const args = [
      "-v", "error", "-protocol_whitelist", "file,pipe", "-ss", String(seekTime), "-i", filePath,
      "-frames:v", "1",
      "-f", "rawvideo",
      "-pix_fmt", "rgba",
      "-vf", SCALE_FILTER,
      "-",
    ];

    const child = spawn(resolveBinary("ffmpeg").path, args, { windowsHide: true });
    const chunks: Buffer[] = [];
    let stderr = "";

    child.stdout.on("data", (chunk) => { chunks.push(chunk); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`ffmpeg frame extraction failed: ${stderr}`));
        return;
      }
      const buffer = Buffer.concat(chunks);
      if (buffer.length !== width * height * 4) {
        reject(new Error(`Frame buffer size mismatch: expected ${width * height * 4}, got ${buffer.length}`));
        return;
      }
      resolve(buffer);
    });

    child.on("error", (err) => {
      reject(new Error(`Failed to spawn ffmpeg: ${err.message}`));
    });
  });
}

/** Extract consecutive frames in a single ffmpeg process with Lanczos scaling. */
async function extractFrameBatchWithFfmpeg(
  filePath: string,
  startFrame: number,
  count: number,
  width: number,
  height: number,
  fps: number = 30,
): Promise<Buffer[]> {
  return new Promise((resolve, reject) => {
    const seekTime = startFrame / fps;
    const args = [
      "-v", "error", "-protocol_whitelist", "file,pipe", "-ss", String(seekTime), "-i", filePath,
      "-frames:v", String(count),
      "-f", "rawvideo",
      "-pix_fmt", "rgba",
      "-vf", SCALE_FILTER,
      "-",
    ];

    const child = spawn(resolveBinary("ffmpeg").path, args, { windowsHide: true });
    const chunks: Buffer[] = [];
    let stderr = "";

    child.stdout.on("data", (chunk) => { chunks.push(chunk); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

    child.on("close", (code) => {
      if (code !== 0) {
        reject(createError(ErrorCode.CC4001, { frame: startFrame, source: filePath, reason: stderr.trim() || `ffmpeg exited with code ${code}` }, { location: { file: filePath } }));
        return;
      }
      const buffer = Buffer.concat(chunks);
      const frameSize = width * height * 4;
      if (buffer.length === 0) {
        reject(new Error("ffmpeg batch frame extraction returned no data"));
        return;
      }

      // Note: runs near EOF yield fewer frames than requested; return all complete frames
      const available = Math.floor(buffer.length / frameSize);
      const frameBuffers: Buffer[] = [];
      for (let i = 0; i < available; i++) {
        frameBuffers.push(buffer.subarray(i * frameSize, (i + 1) * frameSize));
      }
      resolve(frameBuffers);
    });

    child.on("error", (err) => {
      reject(new Error(`Failed to spawn ffmpeg: ${err.message}`));
    });
  });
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
