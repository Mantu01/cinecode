import type { VideoCodec } from "./types/config.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { OUTPUT_FORMATS, type AudioMuxCodec, type RenderFormat } from "./output-formats.js";
import { OUTPUT_PLANS, type OutputAudioPlan, type OutputPlan } from "./output-plan-table.js";
export { OUTPUT_PLANS, SDR_COLOR_TAGS, SRGB_FULL_COLOR_TAGS, type ColorTags, type OutputPlan, type OutputAudioPlan } from "./output-plan-table.js";
export { OUTPUT_FORMATS, ALL_AUDIO_CODECS, ALL_VIDEO_CODECS, GIF_DITHER_MODES, type RenderFormat, type OutputStrategy, type OutputContainer, type MuxContainer, type AudioMuxCodec, type GifDitherMode } from "./output-formats.js";

/** Accepted as media input; never accepted as a render output format. */
export const INPUT_ONLY_FORMATS = ["aac", "ogg", "opus", "m4a"] as const;

/** The one codec that carries an alpha channel for an alpha format. */
export const ALPHA_CODECS: Readonly<Partial<Record<RenderFormat, VideoCodec>>> = {
  "webm-alpha": "vp9",
  "prores-alpha": "prores",
};

/** Codec used when a format lists codecs but names no default. */
export const DEFAULT_VIDEO_CODEC: VideoCodec = "h264";

/** ffmpeg pixel format used when a format's plan names none. */
export const DEFAULT_PIX_FMT: Readonly<Record<VideoCodec, string>> = {
  h264: "yuv420p",
  h265: "yuv420p",
  av1: "yuv420p",
  vp9: "yuv420p",
  prores: "yuv422p10le",
  ffv1: "yuv444p10le",
  utvideo: "yuv422p",
};

/** Pixel format for a codec, preferring the codec's canonical layout. */
export function codecPixFmt(codec: VideoCodec): string {
  return DEFAULT_PIX_FMT[codec];
}

export const ALPHA_FORMATS = OUTPUT_FORMATS.filter((format) => OUTPUT_PLANS[format].alpha);
export const STILL_FORMATS: readonly RenderFormat[] = ["png", "jpg", "webp", "avif"];
export const FRAME_FORMATS: readonly RenderFormat[] = [...STILL_FORMATS, "svg", "pdf"];
export const STREAM_FORMATS = OUTPUT_FORMATS.filter((format) => OUTPUT_PLANS[format].strategy === "stream");

/** One validation helper for format capabilities, derived from OUTPUT_PLANS. */
export interface FormatCapability {
  readonly codecAllowed: (codec: VideoCodec) => boolean;
  readonly alpha: boolean;
  readonly audio: boolean;
  readonly stream: boolean;
}

/** Answers codec, alpha, audio, stream questions for a format from the canonical table. */
export function formatCapability(format: RenderFormat | undefined): FormatCapability {
  const plan = outputPlanFor(format);
  return {
    codecAllowed: (codec: VideoCodec): boolean => plan.codecs.includes(codec),
    alpha: plan.alpha,
    audio: plan.audio !== undefined,
    stream: plan.strategy === "stream",
  };
}

export function outputPlanFor(format: RenderFormat | undefined): OutputPlan {
  const resolved = format ?? "mp4";
  const plan = OUTPUT_PLANS[resolved];
  if (!plan) {
    const inputOnly = (INPUT_ONLY_FORMATS as readonly string[]).includes(String(resolved))
      ? ` ("${resolved}" is an input format, not a render output)`
      : "";
    throw createError(ErrorCode.CC1008, {
      format: String(resolved),
      supported: `${OUTPUT_FORMATS.join(", ")}${inputOnly}`,
    });
  }
  return plan;
}

/** Pixel format ffmpeg receives on stdin; the transport always carries RGBA. */
/** ffmpeg input format matching the canonical RGBA frame buffer. */
export function frameInputPixFmt(alpha: boolean): "rgba" | "rgb0" {
  return alpha ? "rgba" : "rgb0";
}

export function outputExtensionFor(format: RenderFormat | undefined): string {
  return outputPlanFor(format).extension;
}

export interface OutputRequest {
  readonly format?: RenderFormat;
  readonly codec?: VideoCodec;
  readonly alpha?: boolean;
}

export interface ResolvedOutputPlan {
  readonly format: RenderFormat;
  readonly plan: OutputPlan;
  readonly codec?: VideoCodec;
  readonly alpha: boolean;
  /** Pixel format fed to ffmpeg stdin. */
  readonly inputPixFmt: "rgba" | "rgb0";
}

/** Validates format, codec and alpha against the table before any frame renders. */
export function resolveOutputPlan(request: OutputRequest): ResolvedOutputPlan {
  const plan = outputPlanFor(request.format);
  const format = plan.format;
  const alpha = request.alpha === true || plan.defaultAlpha === true;

  if (request.alpha === true && !plan.alpha) {
    const hint =
      format === "webm"
        ? "use --format webm-alpha"
        : format === "prores"
          ? "use --format prores-alpha"
          : `alpha-capable formats are ${ALPHA_FORMATS.join(", ")}`;
    throw createError(
      ErrorCode.CC1008,
      {
        format,
        supported: `${ALPHA_FORMATS.join(", ")} (${hint})`,
        reason: `format "${format}" cannot carry an alpha channel; ${hint}`,
      },
      { fixHint: hint },
    );
  }
  if (plan.codecs.length === 0) {
    if (request.codec !== undefined) {
      throw createError(ErrorCode.CC1008, {
        format,
        supported: STREAM_FORMATS.join(", "),
        reason: `format "${format}" has no video codec; it is ${plan.description.toLowerCase()}`,
      });
    }
    return { format, plan, alpha, inputPixFmt: frameInputPixFmt(alpha) };
  }
  if (request.codec !== undefined && !plan.codecs.includes(request.codec)) {
    throw createError(ErrorCode.CC1008, {
      format,
      supported: plan.codecs.join(", "),
      reason: `format "${format}" cannot encode codec "${request.codec}"; supported codecs are ${plan.codecs.join(", ")}`,
    });
  }
  return {
    format,
    plan,
    codec: request.codec ?? plan.defaultCodec,
    alpha,
    inputPixFmt: frameInputPixFmt(alpha),
  };
}

/** Audio codec and container the plan permits for a format. */
export function resolveAudioPlan(format: RenderFormat | undefined, codec?: AudioMuxCodec): OutputAudioPlan | null {
  const plan = outputPlanFor(format);
  if (!plan.audio) return null;
  if (codec !== undefined && !plan.audio.codecs.includes(codec)) {
    throw createError(ErrorCode.CC1008, {
      format: plan.format,
      supported: plan.audio.codecs.join(", "),
      reason: `format "${plan.format}" cannot carry audio codec "${codec}"; supported codecs are ${plan.audio.codecs.join(", ")}`,
    });
  }
  return plan.audio;
}

export interface OutputArtifactDescriptor {
  readonly kind: string;
  readonly container?: string;
}

/** Normalized artifact descriptor for CLI/SDK result envelopes across all 20 formats. */
export function artifactDescriptor(format: RenderFormat): OutputArtifactDescriptor {
  const plan = outputPlanFor(format);
  let kind: string;
  switch (plan.strategy) {
    case "still":
      kind = "image";
      break;
    case "sequence":
      kind = "sequence";
      break;
    case "audio":
      kind = "audio";
      break;
    case "document":
      kind = format;
      break;
    case "svg-vector":
      kind = "vector";
      break;
    case "story":
      kind = "story";
      break;
    case "animation":
      kind = "animation";
      break;
    case "stream":
    default:
      kind = "video";
      break;
  }
  return {
    kind,
    ...(plan.container ? { container: plan.container } : {}),
  };
}

/** Markdown table of the plan, generated into the docs so they cannot drift. */
export function formatTableMarkdown(): string {
  const rows = OUTPUT_FORMATS.map((format) => {
    const plan = OUTPUT_PLANS[format];
    const codecs = plan.codecs.length > 0 ? plan.codecs.join(", ") : "—";
    const alpha = plan.alpha ? `yes (${plan.alphaPixFmt ?? plan.pixFmt})` : "no";
    const audio = plan.audio ? `${plan.audio.defaultCodec} (${plan.audio.codecs.join(", ")})` : "—";
    const container = plan.container ?? (plan.strategy === "still" ? "file" : "directory");
    const color = plan.colorTags
      ? `${plan.colorTags.primaries} / ${plan.colorTags.matrix} / ${plan.colorTags.transfer} / ${plan.colorTags.range}`
      : "sRGB";
    return `| \`${format}\` | ${plan.strategy} | \`${container}\` | ${codecs} | ${alpha} | ${audio} | ${color} | ${plan.extension || "—"} |`;
  });
  return [
    "| Format | Strategy | Container | Video codecs | Alpha | Audio | Color tags | Extension |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
}
