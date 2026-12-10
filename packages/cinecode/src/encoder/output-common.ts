import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resolveBinary } from "../binary/resolver.js";
import { createError, ErrorCode } from "../errors/index.js";
import { recordProcessSpawn } from "../media/instrumentation.js";

export interface FfmpegResult {
  readonly success: boolean;
  readonly outputPath: string;
  readonly error?: string;
}

/** Rendered frames, streamed or already collected. Writers never hold them all. */
export type FrameSource = AsyncIterable<Buffer> | readonly Buffer[];

export interface WrittenFrames {
  readonly count: number;
  readonly width: number;
  readonly height: number;
  readonly directory: string;
  readonly pattern: string;
}

export async function* frameStream(source: FrameSource): AsyncGenerator<Buffer> {
  if (Symbol.asyncIterator in (source as object)) {
    for await (const frame of source as AsyncIterable<Buffer>) yield frame;
    return;
  }
  for (const frame of source as readonly Buffer[]) yield frame;
}

export function pngSize(buffer: Buffer): { width: number; height: number } {
  if (buffer.length < 24 || buffer.readUInt32BE(0) !== 0x89504e47) {
    throw createError(ErrorCode.CC4002, { details: "frame sequence expects PNG frames from the renderer" });
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** Index naming for `%d` / `%05d` patterns, zero-based from frame 0. */
export function frameFileName(pattern: string, index: number): string {
  return pattern.replace(/%0?(\d*)d/, (_match, pad: string) =>
    String(index).padStart(pad === "" ? 1 : Number(pad), "0"),
  );
}

export async function writeFramesToDir(
  frames: FrameSource,
  directory: string,
  options: { readonly pattern?: string; readonly maxFrames?: number; readonly overwrite?: boolean } = {},
): Promise<WrittenFrames> {
  const pattern = options.pattern ?? "frame-%05d.png";
  let count = 0;
  let width = 0;
  let height = 0;
  for await (const frame of frameStream(frames)) {
    if (options.maxFrames !== undefined && count >= options.maxFrames) break;
    if (count === 0) ({ width, height } = pngSize(frame));
    await writeFile(join(directory, frameFileName(pattern, count)), frame);
    count += 1;
  }
  return { count, width, height, directory, pattern };
}

export function runFfmpeg(args: readonly string[], stdinData?: Buffer): Promise<FfmpegResult> {
  const outputPath = args[args.length - 1] ?? "";
  return new Promise<FfmpegResult>((resolve) => {
    recordProcessSpawn();
    const child = spawn(resolveBinary("ffmpeg").path, [...args], { windowsHide: true });
    let stderr = "";
    child.on("error", (err) => {
      resolve({ success: false, outputPath, error: `Failed to spawn ffmpeg: ${err.message}` });
    });
    if (stdinData) {
      child.stdin.on("error", (err) => {
        if (!stderr) stderr = err.message;
      });
      child.stdin.end(stdinData);
    }
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("close", (code) => {
      if (code !== 0) resolve({ success: false, outputPath, error: `ffmpeg failed: ${stderr}` });
      else resolve({ success: true, outputPath });
    });
  });
}
