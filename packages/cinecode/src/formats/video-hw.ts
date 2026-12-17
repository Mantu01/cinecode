import { accessSync, constants, readdirSync } from "node:fs";
import { join } from "node:path";
import type { QualityPreset, VideoCodec } from "../core/types/config.js";
import type { OutputPlan } from "../core/output-plan.js";
import {
  HARDWARE_QUALITY_PROFILES,
  type EncoderBackend,
  type HardwareProfileQuality,
  type HardwareVendor,
  type RenderContentType,
  type ResolvedContentType,
} from "../core/hardware-specs.js";
import { createError, ErrorCode } from "../errors/codes.js";

export { HARDWARE_QUALITY_PROFILES, type HardwareProfileQuality, type RenderContentType, type ResolvedContentType };

export type SdrTransfer = "bt709" | "iec61966-2-1";

export interface SdrColorOptions {
  readonly pixFmt: string;
  readonly transfer?: SdrTransfer;
}

export function buildSdrColorArgs(plan: OutputPlan, options: SdrColorOptions): string[] {
  const tags = plan.colorTags;
  if (!tags) return [];
  return [
    "-vf",
    `scale=out_color_matrix=${tags.matrix}:out_range=${tags.range}:flags=accurate_rnd+full_chroma_int,format=${options.pixFmt}`,
    "-colorspace",
    tags.matrix,
    "-color_primaries",
    tags.primaries,
    "-color_trc",
    options.transfer ?? tags.transfer,
    "-color_range",
    tags.range,
  ];
}

export function sdrTransferFor(colorManagement?: {
  readonly enabled?: boolean;
  readonly outputColorSpace?: string;
}): SdrTransfer {
  return colorManagement?.enabled === true && colorManagement.outputColorSpace === "srgb"
    ? "iec61966-2-1"
    : "bt709";
}

const DEFAULT_VAAPI_DEVICE = "/dev/dri/renderD128";

export function resolveVaapiDevice(override?: string): string {
  const configured = override ?? process.env.CINECODE_VAAPI_DEVICE;
  if (configured && configured.trim().length > 0) return configured.trim();
  if (process.platform !== "linux") return DEFAULT_VAAPI_DEVICE;
  try {
    const entries = readdirSync("/dev/dri")
      .filter((name) => /^renderD\d+$/.test(name))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    for (const name of entries) {
      const candidate = join("/dev/dri", name);
      try {
        accessSync(candidate, constants.R_OK);
        return candidate;
      } catch {
        // Note: continue scanning accessible render nodes
      }
    }
  } catch {
    // Note: /dev/dri absent in non-DRI containers
  }
  return DEFAULT_VAAPI_DEVICE;
}

export interface HdrParamsInput {
  readonly masterDisplay?: string;
  readonly maxCLL?: number;
  readonly maxFALL?: number;
}

export interface VideoCodecArgsOptions {
  readonly codec: VideoCodec;
  readonly backend: EncoderBackend;
  readonly crf: number;
  readonly preset: string;
  readonly pixFmt: string;
  readonly fps: number;
  readonly format: "mp4" | "webm" | "prores" | "mkv" | "avi" | "apng";
  readonly alpha: boolean;
  readonly content?: ResolvedContentType;
  readonly bitrateKbps?: number;
  readonly hdr?: HdrParamsInput;
  readonly profile?: QualityPreset;
  readonly av1Encoder?: unknown;
  readonly threads?: number;
}

export const SVT_PRESET_MAP: Readonly<Record<string, number>> = {
  ultrafast: 13,
  superfast: 12,
  veryfast: 10,
  faster: 8,
  fast: 6,
  medium: 4,
  slow: 3,
  slower: 2,
  veryslow: 1,
};

export function svtPresetFor(preset: string): number {
  return SVT_PRESET_MAP[preset] ?? 6;
}

const NVENC_PRESET_MAP: Readonly<Record<string, string>> = {
  ultrafast: "p1", superfast: "p2", veryfast: "p3", faster: "p4", fast: "p4", medium: "p5", slow: "p6", slower: "p7", veryslow: "p7",
};
const AMF_QUALITY_MAP: Readonly<Record<string, string>> = {
  ultrafast: "speed", superfast: "speed", veryfast: "speed", faster: "balanced", fast: "balanced", medium: "balanced", slow: "quality", slower: "quality", veryslow: "quality",
};
const QSV_PRESET_MAP: Readonly<Record<string, string>> = {
  ultrafast: "veryfast", superfast: "veryfast", veryfast: "veryfast", faster: "faster", fast: "fast", medium: "medium", slow: "slow", slower: "slower", veryslow: "veryslow",
};

export function buildX265HdrParams(hdr: HdrParamsInput): string {
  const params: string[] = [];
  if (hdr.masterDisplay) params.push(`master-display=${hdr.masterDisplay}`);
  if (hdr.maxCLL !== undefined) params.push(`max-cll=${Math.round(hdr.maxCLL)},${Math.round(hdr.maxFALL ?? hdr.maxCLL)}`);
  else if (hdr.maxFALL !== undefined) params.push(`max-cll=0,${Math.round(hdr.maxFALL)}`);
  if (params.length > 0) params.push("hdr10=1");
  return params.join(":");
}

function x264ProfileFor(pixFmt: string): string {
  if (pixFmt.includes("444")) return "high444";
  if (pixFmt.includes("422")) return "high422";
  if (pixFmt.includes("10")) return "high10";
  return "high";
}

function hardwareEncoderName(vendor: HardwareVendor, codec: VideoCodec): string {
  if (vendor === "nvenc") return codec === "h265" ? "hevc_nvenc" : codec === "av1" ? "av1_nvenc" : "h264_nvenc";
  if (vendor === "amf") return codec === "h265" ? "hevc_amf" : codec === "av1" ? "av1_amf" : "h264_amf";
  if (vendor === "qsv") return codec === "h265" ? "hevc_qsv" : codec === "av1" ? "av1_qsv" : "h264_qsv";
  if (vendor === "videotoolbox") return codec === "h265" ? "hevc_videotoolbox" : "h264_videotoolbox";
  return codec === "h265" ? "hevc_vaapi" : codec === "av1" ? "av1_vaapi" : "h264_vaapi";
}

export function buildHardwareArgs(options: VideoCodecArgsOptions & { readonly backend: HardwareVendor }): string[] {
  const { codec, backend, crf, preset, pixFmt, fps, format, bitrateKbps } = options;
  const gop = Math.max(1, Math.round(fps * 2));
  const encoder = hardwareEncoderName(backend, codec);
  const hasBitrate = bitrateKbps !== undefined;
  const args: string[] = ["-c:v", encoder];

  if (backend === "nvenc") {
    args.push("-preset", NVENC_PRESET_MAP[preset] ?? "p5", "-tune", "hq", "-rc", "vbr");
    if (!hasBitrate) args.push("-cq", String(crf), "-b:v", "0");
    args.push("-spatial-aq", "1", "-temporal-aq", "1", "-rc-lookahead", "20", "-g", String(gop), "-pix_fmt", pixFmt);
  } else if (backend === "amf") {
    args.push("-quality", AMF_QUALITY_MAP[preset] ?? "balanced");
    if (!hasBitrate) args.push("-rc", "cqp", "-qp_i", String(crf), "-qp_p", String(crf));
    args.push("-g", String(gop), "-pix_fmt", pixFmt);
  } else if (backend === "qsv") {
    args.push("-preset", QSV_PRESET_MAP[preset] ?? "medium");
    if (!hasBitrate) args.push("-global_quality", String(crf));
    if (codec !== "av1") args.push("-look_ahead", "1");
    args.push("-g", String(gop), "-pix_fmt", pixFmt);
  } else if (backend === "videotoolbox") {
    const q = Math.max(1, Math.min(100, Math.round(100 - crf * 1.5)));
    if (!hasBitrate) args.push("-q:v", String(q));
    args.push("-g", String(gop), "-pix_fmt", pixFmt);
  } else if (backend === "vaapi") {
    if (!hasBitrate) args.push("-rc_mode", "CQP", "-qp", String(crf));
    args.push("-g", String(gop), "-pix_fmt", "vaapi");
  }
  if (codec === "h265" && format === "mp4") args.push("-tag:v", "hvc1");
  return args;
}

function resolveCodecArgList(options: VideoCodecArgsOptions): string[] {
  if (options.av1Encoder !== undefined) {
    throw createError(
      ErrorCode.CC1012,
      { reason: 'Option "av1Encoder" has been removed; Cinecode uses SVT-AV1 exclusively' },
      { fixHint: 'Remove "av1Encoder" and use codec: "av1" (libsvtav1 is always selected).' },
    );
  }
  const { codec, backend, crf, preset, pixFmt, fps, format, alpha, content, bitrateKbps, hdr } = options;
  const gop = Math.max(1, Math.round(fps * 2));
  const hasBitrate = bitrateKbps !== undefined;

  if (alpha && (format === "webm" || codec === "vp9")) {
    const args = ["-c:v", "libvpx-vp9", "-pix_fmt", pixFmt, "-row-mt", "1", "-auto-alt-ref", "0"];
    if (!hasBitrate) args.push("-crf", String(crf), "-b:v", "0");
    return args;
  }
  if (alpha && format === "prores") {
    return ["-c:v", "prores_ks", "-profile:v", "4", "-pix_fmt", pixFmt, "-vendor", "apl0"];
  }
  if (codec === "prores") return ["-c:v", "prores_ks", "-profile:v", "3", "-pix_fmt", pixFmt];
  if (backend !== "software") return buildHardwareArgs({ ...options, backend });
  if (codec === "ffv1") return ["-c:v", "ffv1", "-level", "3", "-slicecrc", "1", "-pix_fmt", pixFmt];
  if (codec === "utvideo") return ["-c:v", "utvideo", "-pix_fmt", pixFmt];
  if (codec === "h265") {
    const args = [
      "-c:v", "libx265", "-preset", preset,
      ...(pixFmt.includes("10") ? ["-profile:v", "main10"] : []),
      "-crf", String(crf), "-pix_fmt", pixFmt, "-g", String(gop), "-keyint_min", String(gop),
    ];
    if (content === "graphics") args.push("-tune", "animation");
    const hdrParams = hdr ? buildX265HdrParams(hdr) : "";
    args.push("-x265-params", hdrParams ? `aq-mode=3:${hdrParams}` : "aq-mode=3");
    if (format === "mp4") args.push("-tag:v", "hvc1");
    return args;
  }
  if (codec === "av1") {
    return ["-c:v", "libsvtav1", "-preset", String(svtPresetFor(preset)), "-crf", String(crf), "-g", String(gop), "-pix_fmt", pixFmt];
  }
  if (codec === "vp9") {
    return ["-c:v", "libvpx-vp9", "-crf", String(crf), "-b:v", "0", "-row-mt", "1", "-g", String(gop), "-pix_fmt", pixFmt];
  }
  const args = [
    "-c:v", "libx264", "-preset", preset, "-profile:v", x264ProfileFor(pixFmt),
    "-crf", String(crf), "-pix_fmt", pixFmt, "-g", String(gop), "-keyint_min", String(gop),
    "-x264-params", "aq-mode=3",
  ];
  if (content === "graphics") args.push("-tune", "animation");
  else if (content === "footage") args.push("-tune", "film");
  return args;
}

export function buildCodecArgs(options: VideoCodecArgsOptions): string[] {
  const args = resolveCodecArgList(options);
  if (options.threads !== undefined && options.threads > 0) {
    args.push("-threads", String(Math.max(1, Math.floor(options.threads))));
  }
  return args;
}
