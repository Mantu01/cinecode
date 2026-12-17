import { type ChildProcess } from "node:child_process";
import { createError, ErrorCode } from "../errors/index.js";
import { spawnFfmpegProcess } from "../binary/ffmpeg.js";
import type { MediaMetadata } from "./cache.js";
import type { ActiveDecoderPipe } from "./decode-types.js";
import { recordFramesDecoded } from "./cache-helpers.js";

export interface PipeHost {
  readonly activePipes: Map<string, ActiveDecoderPipe>;
  readonly activeProcesses: Set<ChildProcess>;
  readonly isAborted: () => boolean;
  readonly onDecodeOpen: (src: string, startFrame: number) => void;
  readonly onFrameDecoded: (bytes: number) => void;
}

export async function closeDecoderPipe(host: PipeHost, src: string): Promise<void> {
  const pipe = host.activePipes.get(src);
  if (!pipe) return;
  host.activePipes.delete(src);
  host.activeProcesses.delete(pipe.process);
  try {
    pipe.process.kill("SIGKILL");
  } catch {
    // Note: process may already have exited
  }
}

export async function openDecoderPipe(
  host: PipeHost,
  src: string,
  startFrame: number,
  metadata: MediaMetadata,
  options: { readonly targetWidth?: number; readonly targetHeight?: number } = {},
): Promise<ActiveDecoderPipe> {
  await closeDecoderPipe(host, src);

  const seekTime = startFrame / metadata.fps;
  const needsScale =
    options.targetWidth !== undefined &&
    options.targetHeight !== undefined &&
    (options.targetWidth !== metadata.width || options.targetHeight !== metadata.height);
  const outWidth = needsScale ? Math.max(1, Math.round(options.targetWidth!)) : metadata.width;
  const outHeight = needsScale ? Math.max(1, Math.round(options.targetHeight!)) : metadata.height;
  const scaleArgs = needsScale
    ? ["-vf", `scale=w=${outWidth}:h=${outHeight}:flags=lanczos`]
    : [];
  const args = [
    "-v", "error", "-protocol_whitelist", "file,pipe",
    ...(startFrame > 0 ? ["-ss", String(seekTime)] : []),
    "-i", src,
    "-an",
    "-f", "rawvideo",
    "-pix_fmt", "rgba",
    ...scaleArgs,
    "-",
  ];

  const child = spawnFfmpegProcess(args);
  host.activeProcesses.add(child);

  const frameBytes = outWidth * outHeight * 4;
  const pipe: ActiveDecoderPipe = {
    process: child,
    currentFrame: startFrame,
    metadata,
    frameBytes,
    chunks: [],
    totalBytes: 0,
    ended: false,
    error: null,
    waiting: null,
  };

  child.stdout.on("data", (chunk: Buffer) => {
    pipe.chunks.push(chunk);
    pipe.totalBytes += chunk.length;
    if (pipe.waiting && pipe.totalBytes >= pipe.frameBytes) {
      const cb = pipe.waiting;
      pipe.waiting = null;
      cb();
    }
  });

  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  child.on("error", (err) => {
    host.activeProcesses.delete(child);
    pipe.error = err;
    if (pipe.waiting) {
      const cb = pipe.waiting;
      pipe.waiting = null;
      cb(err);
    }
  });

  child.on("close", (code) => {
    host.activeProcesses.delete(child);
    pipe.ended = true;
    if (code !== 0 && code !== null && !host.isAborted() && pipe.totalBytes < pipe.frameBytes) {
      pipe.error = createError(ErrorCode.CC4001, { frame: pipe.currentFrame, source: src, reason: `ffmpeg pipe exited with code ${code}: ${stderr.trim()}` }, { location: { file: src } });
    }
    if (pipe.waiting) {
      const cb = pipe.waiting;
      pipe.waiting = null;
      cb(pipe.error ?? undefined);
    }
  });

  host.activePipes.set(src, pipe);
  host.onDecodeOpen(src, startFrame);
  return pipe;
}

export async function pullNextPipeFrame(host: PipeHost, pipe: ActiveDecoderPipe): Promise<Buffer> {
  while (pipe.totalBytes < pipe.frameBytes) {
    if (pipe.ended) {
      if (pipe.error) throw pipe.error;
      throw createError(ErrorCode.CC4001, { frame: pipe.currentFrame, source: "decoder pipe", reason: "Unexpected end of video decoder stream" });
    }
    if (pipe.error) throw pipe.error;
    await new Promise<void>((resolveWait, rejectWait) => {
      pipe.waiting = (err) => (err ? rejectWait(err) : resolveWait());
    });
  }

  let buffer: Buffer;
  if (pipe.chunks[0]?.length === pipe.frameBytes) {
    buffer = pipe.chunks.shift()!;
  } else {
    buffer = Buffer.allocUnsafe(pipe.frameBytes);
    let offset = 0;
    while (offset < pipe.frameBytes && pipe.chunks.length > 0) {
      const head = pipe.chunks[0]!;
      const take = Math.min(pipe.frameBytes - offset, head.length);
      head.copy(buffer, offset, 0, take);
      offset += take;
      if (take === head.length) pipe.chunks.shift();
      else pipe.chunks[0] = head.subarray(take);
    }
  }
  pipe.totalBytes -= pipe.frameBytes;
  pipe.currentFrame += 1;
  host.onFrameDecoded(pipe.frameBytes);
  recordFramesDecoded(1, pipe.frameBytes);
  return buffer;
}
