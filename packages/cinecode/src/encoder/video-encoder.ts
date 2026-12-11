import { spawn } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { resolveBinary } from "../binary/resolver.js";
import type { QualityPreset, RenderFormat } from "../core/types/config.js";
import { normalizeQuality, resolveVideoEncoding, type VideoEncoding } from "../core/quality.js";
import { frameInputPixFmt, outputPlanFor } from "../core/output-plan.js";
import type { SdrTransfer } from "./color-args.js";
import type { ResolvedContentType } from "./hw-args.js";
import { createError, ErrorCode } from "../errors/index.js";
import {
  buildVideoEncoderArgs,
  extractFfmpegErrorTail,
  type EncoderOptions,
  type EncoderResult,
  type HdrMetadata,
} from "./video-args.js";

export class VideoEncoder {
  private readonly options: EncoderOptions;
  private frameCount = 0;
  private process: ReturnType<typeof spawn> | null = null;
  private stdin: NodeJS.WritableStream | null = null;
  private stderr = "";
  private lastStdinError = "";
  private resolved = false;
  private resolvePromise!: (result: EncoderResult) => void;
  private rejectPromise!: (error: Error) => void;
  private readonly promise: Promise<EncoderResult>;

  constructor(options: EncoderOptions) {
    this.options = options;
    this.promise = new Promise((resolve, reject) => {
      this.resolvePromise = resolve;
      this.rejectPromise = reject;
    });
  }

  /** Alpha-aware stdin pixel format matching the canonical RGBA or 16-bit RGBA64LE transport. */
  private inputPixFmt(): "rgba" | "rgb0" | "rgba64le" {
    if (this.options.bitDepth === 10) return "rgba64le";
    const plan = outputPlanFor(this.options.format);
    return frameInputPixFmt(this.options.alpha === true || plan.defaultAlpha === true);
  }

  async start(): Promise<void> {
    await mkdir(this.options.tempDir, { recursive: true });

    const args = [
      "-v", "error", "-y",
      "-f", "rawvideo",
      "-pix_fmt", this.inputPixFmt(),
      "-s", `${this.options.width}x${this.options.height}`,
      "-r", String(this.options.fps),
      "-i", "-",
      ...buildVideoEncoderArgs(this.options),
    ];

    this.process = spawn(resolveBinary("ffmpeg").path, args, {
      windowsHide: true,
      stdio: ["pipe", "ignore", "pipe"],
    });

    const stdin = this.process.stdin;
    if (!stdin) {
      throw createError(ErrorCode.CC2202, {}, { location: { file: this.options.outputPath } });
    }
    this.stdin = stdin;
    // Note: prevent unhandled EPIPE crash on stdin when ffmpeg exits early with an encoder error
    stdin.on("error", (err) => {
      this.lastStdinError = err.message;
    });
    const stderr = this.process.stderr;
    if (stderr) {
      stderr.on("data", (chunk) => { this.stderr += chunk.toString(); });
    }

    this.process.on("close", (code) => {
      if (this.resolved) return;
      this.resolved = true;
      if (code !== 0) {
        const details = extractFfmpegErrorTail(this.stderr, this.lastStdinError || `ffmpeg exited with code ${code}`);
        const coded = createError(ErrorCode.CC4002, { details }, { location: { file: this.options.outputPath } });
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
    });

    this.process.on("error", (err) => {
      if (this.resolved) return;
      this.resolved = true;
      const coded = createError(
        ErrorCode.CC4002,
        { details: `Failed to spawn ffmpeg: ${err.message}` },
        { location: { file: this.options.outputPath }, cause: err },
      );
      this.resolvePromise({
        success: false,
        outputPath: this.options.outputPath,
        duration: 0,
        fileSize: 0,
        error: coded.message,
        errorObject: coded,
      });
    });
  }

  async addFrame(buffer: Buffer): Promise<void> {
    if (!this.stdin) {
      throw createError(ErrorCode.CC2204, { reason: "Encoder not started or stdin closed" }, { location: { file: this.options.outputPath } });
    }
    return new Promise((resolve, reject) => {
      this.stdin!.write(buffer, (err) => {
        if (err) {
          const tail = extractFfmpegErrorTail(this.stderr, this.lastStdinError || err.message);
          reject(
            createError(
              ErrorCode.CC2206,
              { reason: `ffmpeg stdin write failed: ${err.message} (${tail})` },
              { location: { file: this.options.outputPath }, cause: err },
            ),
          );
        } else {
          this.frameCount++;
          resolve();
        }
      });
    });
  }

  async finish(): Promise<EncoderResult> {
    if (this.stdin) {
      this.stdin.end();
    }
    return this.promise;
  }

  async cancel(): Promise<void> {
    if (this.process && !this.process.killed) {
      try {
        this.process.kill();
      } catch { // Note: handled: best-effort operation; failure is non-fatal
      }
      await new Promise<void>((resolve) => {
        if (!this.process || this.process.killed) return resolve();
        const timer = setTimeout(() => {
          try {
            this.process?.kill("SIGKILL");
          } catch { // Note: handled: best-effort operation; failure is non-fatal
          }
          resolve();
        }, 500);
        this.process.once("close", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    if (!this.resolved) {
      this.resolved = true;
      await rm(this.options.outputPath, { force: true }).catch(() => undefined);
      this.promise.catch(() => undefined);
      this.rejectPromise(createError(ErrorCode.CC4003, { details: "Encoding cancelled" }));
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
}

/** Creates an encoder from an already-resolved `VideoEncoding` profile. */
export function createVideoEncoderWithEncoding(input: CreateEncoderInput): VideoEncoder {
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
  });
}

/** Backwards-compatible encoder factory; prefer `createVideoEncoderWithEncoding`. */
export function createVideoEncoder(
  fps: number,
  width: number,
  height: number,
  outputPath: string,
  tempDir: string,
  quality: QualityPreset | "preview" | "medium" | "low" = "final",
  overwrite = false,
): Promise<VideoEncoder> {
  const encoding = resolveVideoEncoding({ quality: normalizeQuality(quality) });
  return Promise.resolve(new VideoEncoder({
    fps,
    width,
    height,
    crf: encoding.crf,
    preset: encoding.preset,
    pixFmt: encoding.pixFmt,
    codec: encoding.codec,
    backend: encoding.backend,
    outputPath,
    tempDir,
    overwrite,
  }));
}
