import type { QualityPreset } from "./types/config.js";

export type HardwareVendor = "nvenc" | "amf" | "qsv" | "videotoolbox" | "vaapi";
export type EncoderBackend = "software" | HardwareVendor;
export type ProbeVideoCodec = "h264" | "h265" | "av1";
export type RenderContentType = "auto" | "graphics" | "footage";
export type ResolvedContentType = "graphics" | "footage";

export interface HwEncoderSpec {
  readonly encoder: string;
  readonly vendor: HardwareVendor;
  readonly codec: ProbeVideoCodec;
}

export interface HwProbeEntry {
  readonly encoder: string;
  readonly vendor: HardwareVendor;
  readonly codec: ProbeVideoCodec;
  readonly available: boolean;
  readonly durationMs?: number;
  readonly reason?: string;
}

export interface HwProfile {
  readonly ffmpegSha256: string;
  readonly os: string;
  readonly driverIdentity: string;
  readonly probedAt: string;
  readonly entries: readonly HwProbeEntry[];
}

export interface HardwareProfileQuality {
  readonly cq: number;
  readonly preset: string;
}

export const HARDWARE_ENCODER_SPECS: readonly HwEncoderSpec[] = [
  { encoder: "h264_nvenc", vendor: "nvenc", codec: "h264" },
  { encoder: "hevc_nvenc", vendor: "nvenc", codec: "h265" },
  { encoder: "av1_nvenc", vendor: "nvenc", codec: "av1" },
  { encoder: "h264_amf", vendor: "amf", codec: "h264" },
  { encoder: "hevc_amf", vendor: "amf", codec: "h265" },
  { encoder: "av1_amf", vendor: "amf", codec: "av1" },
  { encoder: "h264_qsv", vendor: "qsv", codec: "h264" },
  { encoder: "hevc_qsv", vendor: "qsv", codec: "h265" },
  { encoder: "av1_qsv", vendor: "qsv", codec: "av1" },
  { encoder: "h264_videotoolbox", vendor: "videotoolbox", codec: "h264" },
  { encoder: "hevc_videotoolbox", vendor: "videotoolbox", codec: "h265" },
  { encoder: "h264_vaapi", vendor: "vaapi", codec: "h264" },
  { encoder: "hevc_vaapi", vendor: "vaapi", codec: "h265" },
  { encoder: "av1_vaapi", vendor: "vaapi", codec: "av1" },
];

export const VENDOR_PRIORITY: readonly HardwareVendor[] =
  process.platform === "darwin"
    ? ["videotoolbox", "nvenc", "qsv", "amf", "vaapi"]
    : process.platform === "linux"
      ? ["nvenc", "vaapi", "qsv", "amf", "videotoolbox"]
      : ["nvenc", "amf", "qsv", "videotoolbox", "vaapi"];

// Note: vendors without verified real-hardware test runs stay opt-in for auto-selection when marked untested.
export const VENDOR_VALIDATION_STATUS: Readonly<Record<HardwareVendor, "verified" | "untested">> = {
  nvenc: "untested",
  amf: "untested",
  qsv: "untested",
  videotoolbox: "untested",
  vaapi: "untested",
};

export const HARDWARE_QUALITY_PROFILES: Readonly<
  Record<HardwareVendor, Readonly<Record<QualityPreset, HardwareProfileQuality>>>
> = {
  nvenc: {
    draft: { cq: 32, preset: "ultrafast" },
    preview: { cq: 27, preset: "fast" },
    medium: { cq: 23, preset: "medium" },
    final: { cq: 19, preset: "slow" },
    lossless: { cq: 0, preset: "veryslow" },
  },
  amf: {
    draft: { cq: 32, preset: "ultrafast" },
    preview: { cq: 27, preset: "fast" },
    medium: { cq: 23, preset: "medium" },
    final: { cq: 19, preset: "slow" },
    lossless: { cq: 0, preset: "veryslow" },
  },
  qsv: {
    draft: { cq: 31, preset: "veryfast" },
    preview: { cq: 27, preset: "fast" },
    medium: { cq: 23, preset: "medium" },
    final: { cq: 19, preset: "slow" },
    lossless: { cq: 1, preset: "veryslow" },
  },
  videotoolbox: {
    draft: { cq: 32, preset: "ultrafast" },
    preview: { cq: 26, preset: "fast" },
    medium: { cq: 22, preset: "medium" },
    final: { cq: 17, preset: "slow" },
    lossless: { cq: 0, preset: "veryslow" },
  },
  vaapi: {
    draft: { cq: 32, preset: "ultrafast" },
    preview: { cq: 27, preset: "fast" },
    medium: { cq: 23, preset: "medium" },
    final: { cq: 19, preset: "slow" },
    lossless: { cq: 0, preset: "veryslow" },
  },
};

export function isHardwareEncoderName(value: string): boolean {
  return HARDWARE_ENCODER_SPECS.some((spec) => spec.encoder === value);
}

export function vendorForEncoderName(encoder: string): HardwareVendor | null {
  return HARDWARE_ENCODER_SPECS.find((spec) => spec.encoder === encoder)?.vendor ?? null;
}

export function pickHardwareBackend(profile: HwProfile, codec: ProbeVideoCodec = "h264"): HardwareVendor | null {
  for (const vendor of VENDOR_PRIORITY) {
    const match = profile.entries.find(
      (entry) => entry.vendor === vendor && entry.codec === codec && entry.available,
    );
    if (match) return vendor;
  }
  return null;
}

export function isEncoderProbedAvailable(
  profile: HwProfile,
  vendor: HardwareVendor,
  codec: ProbeVideoCodec,
): boolean {
  return profile.entries.some(
    (entry) => entry.vendor === vendor && entry.codec === codec && entry.available,
  );
}
