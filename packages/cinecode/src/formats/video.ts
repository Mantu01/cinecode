import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdir, rm, stat } from "node:fs/promises";
import { Transform, type TransformCallback } from "node:stream";
import { killChildGracefully, spawnFfmpegProcess } from "../binary/ffmpeg.js";
import type { QualityPreset, RenderFormat } from "../core/types/config.js";
import type { VideoEncoding } from "../core/quality.js";
import { frameInputPixFmt, outputPlanFor } from "../core/output-plan.js";
import type { SdrTransfer } from "./video-hw.js";
import type { ResolvedContentType } from "./video-hw.js";
import { resolveVaapiDevice } from "./video-hw.js";
import { createError, ErrorCode } from "../errors/index.js";
import {
  videoArgs,
  ffmpegTail,
  type EncoderOptions,
  type EncoderResult,
  type HdrMetadata,
} from "./video-args.js";

export interface StreamingEncoderOptions {
  readonly fps: number;
  readonly width: number;
  readonly height: number;
  readonly outputPath: string;
  readonly tempDir: string;
  readonly encoding: VideoEncoding;
  readonly format?: RenderFormat;
  readonly alpha?: boolean;
  readonly bitDepth?: 8 | 10;
  readonly overwrite?: boolean;
  readonly highWaterMark?: number;
  readonly fragmented?: boolean;
  readonly bitrateKbps?: number;
  readonly threads?: number;
}

export class VideoEncoder {
  private readonly options: EncoderOptions;
  private readonly highWaterMark: number;
  private frameCount = 0;
  private pendingFrames = 0;
  private paused = false;
  private closed = false;
  private preExistingOutput = false;
  private failure: Error | null = null;
  private process: ChildProcessWithoutNullStreams | null = null;
  private stdin: NodeJS.WritableStream | null = null;
  private stderr = "";
  private lastStdinError = "";
  private resolved = false;
  private readonly waiters: Array<() => void> = [];
  private resolvePromise!: (result: EncoderResult) => void;
  private rejectPromise!: (error: Error) => void;
  private readonly promise: Promise<EncoderResult>;

  constructor(options: EncoderOptions & { readonly highWaterMark?: number }) {
    this.options = options;
    this.highWaterMark = Math.max(1, options.highWaterMark ?? 16);
    this.promise = new Promise((resolve, reject) => {
      this.resolvePromise = resolve;
      this.rejectPromise = reject;
    });
  }

  get bufferedFrames(): number {
    return this.pendingFrames;
  }

  get capacity(): number {
    return this.highWaterMark;
  }

  get frameTotal(): number {
    return this.frameCount;
  }

  get writable(): boolean {
    return !this.paused && this.failure === null && !this.closed;
  }

  private inputPixFmt(): "rgba" | "rgb0" | "rgba64le" {
    if (this.options.bitDepth === 10) return "rgba64le";
    const plan = outputPlanFor(this.options.format);
    return frameInputPixFmt(this.options.alpha === true || plan.defaultAlpha === true);
  }

  private flushWaiters(): void {
    while (this.waiters.length > 0) {
      this.waiters.shift()?.();
    }
  }

  private async awaitDrain(): Promise<void> {
    await new Promise<void>((resolve) => {
      const onDrain = (): void => {
        this.stdin?.off("drain", onDrain);
        resolve();
      };
      this.waiters.push(onDrain);
      this.stdin?.once("drain", onDrain);
    });
  }

  async start(): Promise<void> {
    await mkdir(this.options.tempDir, { recursive: true });
    if (!this.options.overwrite) {
      this.preExistingOutput = await stat(this.options.outputPath).then(() => true, () => false);
    }
    const vaapi = this.options.backend === "vaapi";
    const args = [
      "-v", "error",
      this.options.overwrite ? "-y" : "-n",
      ...(vaapi ? ["-vaapi_device", resolveVaapiDevice()] : []),
      "-f", "rawvideo",
      "-pix_fmt", this.inputPixFmt(),
      "-s", `${this.options.width}x${this.options.height}`,
      "-r", String(this.options.fps),
      "-i", "-",
      ...(vaapi ? ["-vf", "format=nv12,hwupload"] : []),
      ...videoArgs(this.options),
    ];

    this.process = spawnFfmpegProcess(args);
    const stdin = this.process.stdin;
    if (!stdin) {
      throw createError(ErrorCode.CC2202, {}, { location: { file: this.options.outputPath } });
    }
    this.stdin = stdin;
    // Note: prevent unhandled EPIPE when ffmpeg exits early with an encoder error
    stdin.on("error", (err) => {
      this.lastStdinError = err.message;
      this.flushWaiters();
    });
    this.process.stderr?.on("data", (chunk) => {
      this.stderr += chunk.toString();
    });

    this.process.on("close", (code) => {
      this.closed = true;
      if (this.resolved) {
        this.flushWaiters();
        return;
      }
      this.resolved = true;
      if (code !== 0) {
        const details = ffmpegTail(this.stderr, this.lastStdinError || `ffmpeg exited with code ${code}`);
        const coded = createError(ErrorCode.CC4002, { details }, { location: { file: this.options.outputPath } });
        this.failure ??= coded;
        this.resolvePromise({
          success: false,
          outputPath: this.options.outputPath,
          duration: 0,
          fileSize: 0,
          error: coded.message,
          errorObject: coded,
        });
      } else {
        this.resolvePromise({
          success: true,
          outputPath: this.options.outputPath,
          duration: this.frameCount / this.options.fps,
          fileSize: 0,
        });
      }
      this.flushWaiters();
    });

    this.process.on("error", (err) => {
      this.closed = true;
      if (this.resolved) {
        this.flushWaiters();
        return;
      }
      this.resolved = true;
      const coded = createError(
        ErrorCode.CC4002,
        { details: `Failed to spawn ffmpeg: ${err.message}` },
        { location: { file: this.options.outputPath }, cause: err },
      );
      this.failure ??= coded;
      this.resolvePromise({
        success: false,
        outputPath: this.options.outputPath,
        duration: 0,
        fileSize: 0,
        error: coded.message,
        errorObject: coded,
      });
      this.flushWaiters();
    });
  }

  async addFrame(buffer: Buffer): Promise<void> {
    if (this.failure) throw this.failure;
    if (this.closed || !this.stdin) {
      throw createError(ErrorCode.CC2204, { reason: "Encoder not started or stdin closed" }, { location: { file: this.options.outputPath } });
    }
    const bytesPerPixel = this.options.bitDepth === 10 ? 8 : 4;
    const expected = this.options.width * this.options.height * bytesPerPixel;
    if (buffer.length !== expected) {
      throw createError(ErrorCode.CC2205, { expected, actual: buffer.length });
    }
    while (this.pendingFrames >= this.highWaterMark) {
      this.paused = true;
      await this.awaitDrain();
      if (this.failure) throw this.failure;
      if (this.closed) {
        throw createError(ErrorCode.CC2204, { reason: "Encoder closed while waiting for drain" }, { location: { file: this.options.outputPath } });
      }
    }
    this.paused = false;
    this.pendingFrames += 1;
    return new Promise((resolve, reject) => {
      this.stdin!.write(buffer, (err) => {
        this.pendingFrames = Math.max(0, this.pendingFrames - 1);
        if (this.waiters.length > 0) this.flushWaiters();
        if (err) {
          const tail = ffmpegTail(this.stderr, this.lastStdinError || err.message);
          reject(
            createError(
              ErrorCode.CC2206,
              { reason: `ffmpeg stdin write failed: ${err.message} (${tail})` },
              { location: { file: this.options.outputPath }, cause: err },
            ),
          );
          return;
        }
        this.frameCount += 1;
        resolve();
      });
    });
  }

  async writeFrame(buffer: Buffer): Promise<void> {
    return this.addFrame(buffer);
  }

  async finish(): Promise<EncoderResult> {
    if (this.stdin && !this.closed) {
      this.stdin.end();
    }
    return this.promise;
  }

  async cancel(): Promise<void> {
    if (this.stdin && !this.closed) {
      try {
        this.stdin.end();
      } catch {
        // Note: ignore closed pipe errors during cancellation
      }
    }
    await killChildGracefully(this.process);
    this.closed = true;
    const err = createError(ErrorCode.CC4003, { details: "Encoding cancelled" });
    this.failure ??= err;
    this.flushWaiters();
    if (!this.resolved) {
      this.resolved = true;
      if (!this.preExistingOutput) {
        await rm(this.options.outputPath, { force: true, maxRetries: 4, retryDelay: 50 }).catch(() => undefined);
      }
      this.promise.catch(() => undefined);
      this.rejectPromise(err);
    }
  }

  getFrameCount(): number {
    return this.frameCount;
  }
}

export interface CreateEncoderInput {
  readonly fps: number;
  readonly width: number;
  readonly height: number;
  readonly outputPath: string;
  readonly tempDir: string;
  readonly overwrite?: boolean;
  readonly encoding: VideoEncoding;
  readonly format?: RenderFormat;
  readonly alpha?: boolean;
  readonly bitrateKbps?: number;
  readonly fragmented?: boolean;
  readonly hdr?: HdrMetadata;
  readonly colorTransfer?: SdrTransfer;
  readonly bitDepth?: 8 | 10;
  readonly pass?: 1 | 2;
  readonly passLogFile?: string;
  readonly content?: ResolvedContentType;
  readonly threads?: number;
  readonly highWaterMark?: number;
}

export function openEncoder(input: CreateEncoderInput): VideoEncoder {
  return new VideoEncoder({
    fps: input.fps,
    width: input.width,
    height: input.height,
    crf: input.encoding.crf,
    preset: input.encoding.preset,
    pixFmt: input.encoding.pixFmt,
    codec: input.encoding.codec,
    backend: input.encoding.backend,
    format: input.format,
    alpha: input.alpha,
    bitrateKbps: input.bitrateKbps,
    outputPath: input.outputPath,
    tempDir: input.tempDir,
    fragmented: input.fragmented,
    hdr: input.hdr,
    colorTransfer: input.colorTransfer,
    bitDepth: input.bitDepth,
    overwrite: input.overwrite ?? false,
    pass: input.pass,
    passLogFile: input.passLogFile,
    content: input.content,
    profile: input.encoding.profile,
    threads: input.threads,
    highWaterMark: input.highWaterMark,
  });
}

export function streamEncoder(options: StreamingEncoderOptions): VideoEncoder {
  return openEncoder({
    ...options,
    fragmented: options.fragmented !== false,
    overwrite: options.overwrite ?? true,
  });
}

export function createFrameStream(encoder: VideoEncoder): Transform {
  return new Transform({
    highWaterMark: encoder.capacity,
    transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
      encoder
        .writeFrame(chunk)
        .then(() => callback())
        .catch((error: unknown) => callback(error instanceof Error ? error : new Error(String(error))));
    },
  });
}

export type { QualityPreset };
