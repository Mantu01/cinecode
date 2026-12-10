import { spawn, type ChildProcess } from "node:child_process";
import { resolveBinary } from "../binary/resolver.js";
import type { MediaMetadata } from "./cache.js";
import type { ActiveDecoderPipe } from "./decode-types.js";
import { recordFramesDecoded, recordProcessSpawn } from "./instrumentation.js";

const SCALE_FILTER = "scale=w=iw:h=ih:flags=lanczos";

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
): Promise<ActiveDecoderPipe> {
  await closeDecoderPipe(host, src);

  const seekTime = startFrame / metadata.fps;
  const args = [
    "-v", "error", "-protocol_whitelist", "file,pipe",
    ...(startFrame > 0 ? ["-ss", String(seekTime)] : []),
    "-i", src,
    "-an",
    "-f", "rawvideo",
    "-pix_fmt", "rgba",
    "-vf", SCALE_FILTER,
    "-",
  ];

  recordProcessSpawn();
  const child = spawn(resolveBinary("ffmpeg").path, args, { windowsHide: true });
  host.activeProcesses.add(child);

  const frameBytes = metadata.width * metadata.height * 4;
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
      pipe.error = new Error(`ffmpeg pipe exited with code ${code}: ${stderr.trim()}`);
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
      throw new Error("Unexpected end of video decoder stream");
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
    const combined = Buffer.concat(pipe.chunks);
    buffer = combined.subarray(0, pipe.frameBytes);
    const remainder = combined.subarray(pipe.frameBytes);
    pipe.chunks = remainder.length > 0 ? [remainder] : [];
  }
  pipe.totalBytes -= pipe.frameBytes;
  pipe.currentFrame += 1;
  host.onFrameDecoded(pipe.frameBytes);
  recordFramesDecoded(1, pipe.frameBytes);
  return buffer;
}
