import { createError, ErrorCode, type CinecodeError } from "../errors/index.js";
import type { RenderFormat, QualityPreset, VideoCodec } from "../core/types/config.js";
import type { EncoderBackend } from "../core/quality.js";
import { outputPlanFor, type OutputPlan } from "../core/output-plan.js";
import { buildSdrColorArgs, type SdrTransfer } from "./video-hw.js";
import { buildCodecArgs, type ResolvedContentType } from "./video-hw.js";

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
  readonly threads?: number;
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
  readonly errorObject?: CinecodeError;
}

/** Extracts the last non-empty diagnostic lines from ffmpeg stderr. */
export function ffmpegTail(stderr: string, fallback: string, maxLines = 4): string {
  const lines = stderr
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return fallback;
  return lines.slice(-maxLines).join(" | ");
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

export function videoArgs(options: EncoderOptions): string[] {
  const { crf, preset } = options;
  const codec = options.codec ?? "h264";
  const hdr = options.hdr;
  const backend = options.backend ?? "software";
  const requested = options.format;
  const plan: OutputPlan = outputPlanFor(requested);
  const alpha = options.alpha === true || plan.defaultAlpha === true;
  const pixFmt = alpha ? (plan.alphaPixFmt ?? options.pixFmt) : options.pixFmt;
  const format = resolveContainerFormat(requested);
  const colorArgs = hdr
    ? []
    : backend === "vaapi"
      ? (plan.colorTags
          ? ["-colorspace", plan.colorTags.matrix, "-color_primaries", plan.colorTags.primaries, "-color_trc", options.colorTransfer ?? plan.colorTags.transfer, "-color_range", plan.colorTags.range]
          : [])
      : buildSdrColorArgs(plan, { pixFmt, transfer: options.colorTransfer });
  const pass = options.pass;
  const passArgs: string[] = pass !== undefined
    ? ["-pass", String(pass), "-passlogfile", options.passLogFile ?? "cinecode-pass"]
    : [];
  const defaultPassKbps = Math.max(1500, Math.round((options.width * options.height * options.fps) / 2500));
  const resolvedBitrateKbps = options.bitrateKbps ?? (pass !== undefined ? defaultPassKbps : undefined);
  const bitrateArgs: string[] = resolvedBitrateKbps !== undefined
    ? ["-b:v", `${Math.round(resolvedBitrateKbps)}k`]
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
    threads: options.threads,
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

export function bitDepthFmt(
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
