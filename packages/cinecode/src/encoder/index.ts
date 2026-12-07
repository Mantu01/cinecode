// Size exception (>400 lines): unified encoder pipeline orchestration facade per quality-standards §2.
import { spawn } from "node:child_process";
import { resolveBinary } from "../binary/resolver.js";
import { createError, ErrorCode } from "../errors/index.js";
import { mkdir, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import type { RenderFormat, QualityPreset, VideoCodec } from "../core/types/config.js";
import type { EncoderBackend, VideoEncoding } from "../core/quality.js";
import { normalizeQuality, resolveVideoEncoding } from "../core/quality.js";
import { frameInputPixFmt, outputPlanFor, type OutputPlan } from "../core/output-plan.js";
import { buildSdrColorArgs, type SdrTransfer } from "./color-args.js";
import { buildCodecArgs, buildX265HdrParams, type ResolvedContentType } from "./hw-args.js";

export { buildX265HdrParams };
export type { ResolvedContentType, RenderContentType } from "./hw-args.js";
export {
  probeHardwareEncoders,
  resetHwProfileCache,
  pickHardwareBackend,
  type HardwareVendor,
  type HwProbeEntry,
  type HwProfile,
} from "./hw-probe.js";

export interface EncoderOptions {
  readonly fps: number;
  readonly width: number;
  readonly height: number;
  readonly crf: number;
  readonly preset: string;
  readonly pixFmt: string;
  readonly codec?: VideoCodec;
  readonly backend?: EncoderBackend;
  readonly format?: RenderFormat;
  readonly alpha?: boolean;
  readonly outputPath: string;
  readonly tempDir: string;
  readonly overwrite: boolean;
  readonly pass?: 1 | 2;
  readonly passLogFile?: string;
  readonly bitrateKbps?: number;
  readonly content?: ResolvedContentType;
  readonly profile?: QualityPreset;
  /** Write fragmented MP4 so sequential output stays playable when interrupted. */
  readonly fragmented?: boolean;
  /** HDR10 / HLG metadata passed to the encoder and container. */
  readonly hdr?: HdrMetadata;
  readonly colorTransfer?: SdrTransfer;
  /** Target output bit depth: 8 (default) or 10. */
  readonly bitDepth?: 8 | 10;
  /** WebP/AVIF still-image quality (0-100 for WebP, 0-63 for AVIF). */
  readonly stillQuality?: number;
  readonly lossless?: boolean;
}

export interface HdrMetadata {
  /** SMPTE ST 2086 master-display string, e.g. `G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(10000000,1)`. */
  readonly masterDisplay?: string;
  /** Maximum content light level in nits. */
  readonly maxCLL?: number;
  /** Maximum frame-average light level in nits. */
  readonly maxFALL?: number;
  readonly colorPrimaries?: "bt2020" | "bt709";
  /** PQ = SMPTE ST 2084, HLG = ARIB STD-B67. */
  readonly transfer?: "pq" | "hlg";
  readonly matrix?: "bt2020nc" | "bt709";
}

export interface EncoderResult {
  readonly success: boolean;
  readonly outputPath: string;
  readonly duration: number;
  readonly fileSize: number;
  readonly error?: string;
}

/** Container comes from the output plan table, never from an ad-hoc guess. */
export type ResolvedContainer = "mp4" | "webm" | "prores" | "mkv" | "avi" | "apng";

/** Container comes from the output plan table, never from an ad-hoc guess. */
export function resolveContainerFormat(format: RenderFormat | undefined): ResolvedContainer {
  const plan = outputPlanFor(format);
  if (plan.container === "matroska") return "mkv";
  if (plan.container === "mov") return "prores";
  if (plan.container === "mp4" || plan.container === "webm" || plan.container === "avi" || plan.container === "apng") {
    return plan.container;
  }
  return "mp4";
}

export function validateCodecContainer(
  format: RenderFormat | undefined,
  codec: VideoCodec,
): string | null {
  const plan = outputPlanFor(format);
  if (plan.codecs.length === 0) {
    return `${plan.format} carries no video codec; omit --codec for ${plan.description.toLowerCase()}.`;
  }
  if (!plan.codecs.includes(codec)) {
    return `codec "${codec}" is not supported in ${plan.format}; use one of ${plan.codecs.join(", ")}.`;
  }
  return null;
}

export function buildVideoEncoderArgs(options: EncoderOptions): string[] {
  const { crf, preset } = options;
  const codec = options.codec ?? "h264";
  const hdr = options.hdr;
  const backend = options.backend ?? "software";
  const requested = options.format;
  const plan: OutputPlan = outputPlanFor(requested);
  const alpha = options.alpha === true || plan.defaultAlpha === true;
  const pixFmt = alpha ? (plan.alphaPixFmt ?? options.pixFmt) : options.pixFmt;
  const format = resolveContainerFormat(requested);
  const colorArgs = hdr ? [] : buildSdrColorArgs(plan, { pixFmt, transfer: options.colorTransfer });
  const pass = options.pass;
  const passArgs: string[] = pass !== undefined
    ? ["-pass", String(pass), "-passlogfile", options.passLogFile ?? "cinecode-pass"]
    : [];
  const bitrateArgs: string[] = options.bitrateKbps !== undefined
    ? ["-b:v", `${Math.round(options.bitrateKbps)}k`]
    : [];
  const video = buildCodecArgs({
    codec,
    backend,
    crf,
    preset,
    pixFmt,
    fps: options.fps,
    format,
    alpha,
    content: options.content,
    bitrateKbps: options.bitrateKbps,
    hdr,
    profile: options.profile,
    av1Encoder: (options as { readonly av1Encoder?: unknown }).av1Encoder,
  });

  if (pass !== undefined) {
    for (let i = video.length - 1; i >= 0; i -= 1) {
      if (video[i] === "-crf" || (video[i] === "-b:v" && video[i + 1] === "0")) video.splice(i, 2);
    }
  }

  const container: string[] = [];
  if (format === "mp4" || format === "prores") {
    const movflags = options.fragmented === true ? "empty_moov+default_base_moof+frag_keyframe" : "+faststart";
    container.push("-movflags", `${movflags}${format === "prores" ? "+write_colr" : ""}`);
  }
  if (format === "mkv") container.push("-f", "matroska");
  if (format === "avi") container.push("-f", "avi");
  if (format === "apng") container.push("-f", "apng", "-plays", "0");
  if (hdr) container.push(...buildHdrColorArgs(hdr));

  if (pass === 1) {
    return [...video, ...colorArgs, ...passArgs, ...bitrateArgs, "-an", "-f", "null", "-"];
  }

  return [...video, ...colorArgs, ...passArgs, ...bitrateArgs, ...container, options.outputPath];
}

export function resolveBitDepthPixFmt(
  codec: VideoCodec | undefined,
  basePixFmt: string,
  bitDepth: 8 | 10 | undefined,
  alpha = false,
): string {
  if (bitDepth !== 10) return basePixFmt;
  const targetCodec = codec ?? "h264";
  if (targetCodec === "prores") return alpha ? "yuva444p10le" : "yuv422p10le";
  if (targetCodec === "h265" || targetCodec === "av1" || targetCodec === "vp9" || targetCodec === "h264") {
    return alpha && targetCodec === "vp9" ? basePixFmt : "yuv420p10le";
  }
  throw createError(ErrorCode.CC1012, {
    reason: `10-bit delivery is not supported for codec "${targetCodec}"`,
  }, {
    fixHint: "Use codec h265, av1, or prores for 10-bit delivery.",
  });
}

export function buildHdrColorArgs(hdr: HdrMetadata): string[] {
  const primaries = hdr.colorPrimaries ?? "bt2020";
  const transfer = hdr.transfer === "hlg" ? "arib-std-b67" : "smpte2084";
  const matrix = hdr.matrix ?? (primaries === "bt2020" ? "bt2020nc" : "bt709");
  return ["-color_primaries", primaries, "-color_trc", transfer, "-colorspace", matrix];
}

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
      throw new Error("Failed to get stdin from ffmpeg process");
    }
    this.stdin = stdin;
    // ffmpeg can exit early (bad args, encoder error); without this handler the
    // resulting EPIPE/EOF on stdin is emitted as an unhandled 'error' event and
    // crashes the process instead of surfacing as a failed EncoderResult.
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
        this.resolvePromise({
          success: false,
          outputPath: this.options.outputPath,
          duration: 0,
          fileSize: 0,
          error: `ffmpeg encoding failed: ${this.stderr}`,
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
      this.resolvePromise({
        success: false,
        outputPath: this.options.outputPath,
        duration: 0,
        fileSize: 0,
        error: `Failed to spawn ffmpeg: ${err.message}`,
      });
    });
  }

  async addFrame(buffer: Buffer): Promise<void> {
    if (!this.stdin) {
      throw new Error("Encoder not started or stdin closed");
    }
    return new Promise((resolve, reject) => {
      this.stdin!.write(buffer, (err) => {
        if (err) {
          reject(new Error(`ffmpeg stdin write failed: ${err.message}${this.stderr ? ` | ffmpeg: ${this.stderr.trim()}` : ""}${this.lastStdinError ? ` | stdin: ${this.lastStdinError}` : ""}`));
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
        // Note: already gone
      }
      await new Promise<void>((resolve) => {
        if (!this.process || this.process.killed) return resolve();
        const timer = setTimeout(() => {
          try {
            this.process?.kill("SIGKILL");
          } catch { // Note: handled: best-effort operation; failure is non-fatal
            // Note: process might already be terminated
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
      this.rejectPromise(new Error("Encoding cancelled"));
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
  });
}

/**
 * Backwards-compatible encoder factory. Prefer
 * `createVideoEncoderWithEncoding` so quality comes from the user's config.
 */
export function createVideoEncoder(
  fps: number,
  width: number,
  height: number,
  outputPath: string,
  tempDir: string,
  quality: QualityPreset | "preview" | "medium" | "low" = "final",
  overwrite = false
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

export {
  StreamingEncoder,
  FrameRingBuffer,
  createStreamingEncoder,
  createFrameStream,
  streamingFrameBuffer,
  type StreamingEncoderOptions,
  type FrameRingBufferOptions,
  type FrameRingBufferStats,
} from "./streaming.js";

export function computeFrameHash(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex").slice(0, 16);
}

export {
  convertMediaFormat,
  stitchVideos,
  splitVideo,
  encodeStillImage,
  encodeAnimatedPng,
  encodeAnimatedWebp,
  writeFrameSequence,
  encodeAnimatedGif,
  writeSpriteSheet,
  type FrameSource,
  type FfmpegResult,
  type ConvertOptions,
  type StitchOptions,
  type SplitSegment,
  type SplitOptions,
  type StillImageFormat,
  type StillImageOptions,
  type FrameSequenceOptions,
  type FrameSequenceResult,
  type AnimatedPngOptions,
  type AnimatedPngResult,
  type AnimatedWebpOptions,
  type AnimatedGifOptions,
  type AnimatedGifResult,
  type SpriteSheetOptions,
  type SpriteSheetResult,
} from "./outputs.js";
export {
  AtomicWriteError,
  cleanupActiveTempFiles,
  cleanupStaleTempFiles,
  isSameVolume,
  listActiveTempFiles,
  promoteTempFile,
  registerTempFile,
  temporaryPathFor,
  unregisterTempFile,
  withAtomicOutput,
  writeFileAtomic,
  type AtomicWriteOptions,
  type AtomicWriteResult,
} from "./output.js";
export {
  exportManifestJson,
  exportClipReport,
  exportTimecodeLog,
  writeManifestJson,
  writeClipReport,
  writeTimecodeLog,
  type ManifestJsonExport,
  type ClipReport,
  type ClipReportEntry,
  type TimecodeLogEntry,
} from "./data-export.js";
export {
  bundleStoryHtml,
  type StoryBundleOptions,
} from "./story-bundler.js";
export * from "./thumbnail/index.js";

