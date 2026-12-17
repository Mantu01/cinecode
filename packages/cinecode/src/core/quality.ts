import type {
  CinecodeConfig,
  EncoderPreset,
  HardwareAcceleration,
  QualityPreset,
  QualitySetting,
  RenderConfig,
  RenderContent,
  VideoCodec,
} from "./types/config.js";
import { codecPixFmt, STILL_FORMATS } from "./output-plan.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { DEFAULT_IMAGES } from "../config/defaults.js";
import { recordNote, recordWarning } from "../errors/degradations.js";
import {
  HARDWARE_ENCODER_SPECS,
  HARDWARE_QUALITY_PROFILES,
  hasEncoder,
  isHwEncoder,
  pickHardwareBackend,
  type EncoderBackend,
  type HardwareVendor,
  type HwProfile,
  type ProbeVideoCodec,
  type ResolvedContentType,
} from "./hardware-specs.js";

export type { EncoderBackend };

export type HardwareProberFn = (options?: { readonly cacheDir?: string }) => HwProfile;

let registeredHardwareProber: HardwareProberFn | null = null;
let registeredHwReset: (() => void) | null = null;
let cachedHardwareAcceleration: EncoderBackend | null = null;

export function registerHardwareProber(prober: HardwareProberFn, resetFn?: () => void): void {
  registeredHardwareProber = prober;
  registeredHwReset = resetFn ?? null;
}

export function resetHwAccel(): void {
  cachedHardwareAcceleration = null;
  registeredHwReset?.();
}

function toProbeCodec(codec: VideoCodec): ProbeVideoCodec | null {
  if (codec === "h264" || codec === "h265" || codec === "av1") return codec;
  return null;
}

export function detectHw(options: { readonly cacheDir?: string; readonly codec?: VideoCodec } = {}): EncoderBackend {
  if (!options.cacheDir && !options.codec && cachedHardwareAcceleration !== null) {
    return cachedHardwareAcceleration;
  }

  let backend: EncoderBackend = "software";
  try {
    if (!registeredHardwareProber) return "software";
    const hwProfile = registeredHardwareProber({ cacheDir: options.cacheDir });
    const probeCodec = options.codec ? toProbeCodec(options.codec) : "h264";
    if (probeCodec) {
      backend = pickHardwareBackend(hwProfile, probeCodec) ?? "software";
    }
  } catch { // Note: handled: hardware probe failure falls back safely to software backend
    backend = "software";
  }

  if (!options.cacheDir && !options.codec) {
    cachedHardwareAcceleration = backend;
  }
  return backend;
}

export function resolveRenderContent(
  content: RenderContent | undefined,
  composition?: { readonly rootTimeline?: { readonly tracks?: readonly { readonly clips?: readonly { readonly type?: string }[] }[] } },
): ResolvedContentType {
  if (content === "graphics" || content === "footage") return content;
  const tracks = composition?.rootTimeline?.tracks ?? [];
  for (const track of tracks) {
    for (const clip of track.clips ?? []) {
      if (clip.type === "video") return "footage";
    }
  }
  return "graphics";
}

export interface VideoEncoding {
  /** Logical codec requested by the user. */
  readonly codec: VideoCodec;
  /** Hardware/software backend that will actually encode. */
  readonly backend: EncoderBackend;
  /** Constant Rate Factor used for software encoders. */
  readonly crf: number;
  readonly preset: EncoderPreset;
  readonly pixFmt: string;
  /** The normalized quality profile this came from. */
  readonly profile: QualityPreset;
}

interface ProfileDefaults {
  readonly crf: number;
  readonly preset: EncoderPreset;
}

/**
 * Quality profiles are intentionally *high*. The framework never silently
 * downgrades a render: every value here can be overridden from
 * `cinecode.config.ts` (`render.crf`, `render.preset`, `render.codec`,
 * `render.quality`). Higher `crf` = smaller/lower quality, 0 = lossless.
 */
export const VIDEO_QUALITY_PROFILES: Readonly<Record<QualityPreset, ProfileDefaults>> = {
  draft: { crf: 30, preset: "ultrafast" },
  preview: { crf: 26, preset: "fast" },
  medium: { crf: 22, preset: "medium" },
  final: { crf: 17, preset: "slow" },
  lossless: { crf: 0, preset: "veryslow" },
};

/**
 * AV1 uses its own CRF scale (0-63) and SVT-AV1 preset scale (0-13, lower is
 * slower). These values are tuned per profile instead of reusing the H.264 table.
 */
export const AV1_QUALITY_PROFILES: Readonly<Record<QualityPreset, { readonly crf: number; readonly svtPreset: number }>> = {
  draft: { crf: 35, svtPreset: 8 },
  preview: { crf: 28, svtPreset: 6 },
  medium: { crf: 22, svtPreset: 4 },
  final: { crf: 18, svtPreset: 2 },
  lossless: { crf: 0, svtPreset: 0 },
};

const LEGACY_QUALITY_MAP: Readonly<Record<string, QualityPreset>> = {
  low: "draft",
  medium: "medium",
  high: "final",
  draft: "draft",
  preview: "preview",
  final: "final",
  lossless: "lossless",
};

/** Quality names the table maps; anything else is rejected, not silently defaulted. */
export function normalizeQuality(setting: QualitySetting | undefined): QualityPreset {
  if (!setting) return "final";
  const mapped = LEGACY_QUALITY_MAP[setting];
  if (!mapped) {
    throw createError(ErrorCode.CC1012, {
      reason: `unknown quality "${setting}"`,
      supported: Object.keys(LEGACY_QUALITY_MAP).join(", "),
    });
  }
  return mapped;
}

function backendFor(
  accel: HardwareAcceleration | EncoderBackend | undefined,
  codec: VideoCodec,
  profile: QualityPreset,
  cacheDir?: string,
): EncoderBackend {
  const probeCodec = toProbeCodec(codec);
  if (!probeCodec) return "software";
  if (!accel || accel === "off" || accel === "software") return "software";

  try {
    if (!registeredHardwareProber) return "software";
    const hwProfile = registeredHardwareProber({ cacheDir });
    if (accel === "auto") {
      // Note: hardware encoders are default for draft and preview only; final/medium/lossless stay on software unless opted in.
      if (profile !== "draft" && profile !== "preview") return "software";
      return pickHardwareBackend(hwProfile, probeCodec) ?? "software";
    }
    if (isHwEncoder(accel)) {
      const spec = HARDWARE_ENCODER_SPECS.find((s) => s.encoder === accel);
      if (spec && spec.codec === probeCodec && hasEncoder(hwProfile, spec.vendor, spec.codec)) {
        return spec.vendor;
      }
      return "software";
    }
    const vendor = accel as HardwareVendor;
    if (hasEncoder(hwProfile, vendor, probeCodec)) {
      return vendor;
    }
  } catch { // Note: handled: hardware backend probe failure falls back safely to software
    return "software";
  }
  return "software";
}

export interface ResolveEncodingOptions {
  readonly render?: Partial<RenderConfig>;
  /** Explicit override from the CLI (`--quality`). */
  readonly quality?: QualitySetting;
  readonly cacheDir?: string;
  readonly strict?: boolean;
}

/**
 * Resolves the effective encoding settings for a render. Precedence:
 * explicit `options.quality` → `render.quality` → `"final"`; then any explicit
 * `render.crf` / `render.preset` / `render.codec` override the profile defaults.
 */
export function resolveVideoEncoding(options: ResolveEncodingOptions = {}): VideoEncoding {
  const render: Partial<RenderConfig> = options.render ?? {};
  const profile = normalizeQuality(options.quality ?? render.quality);
  const defaults = VIDEO_QUALITY_PROFILES[profile];

  const codec = render.codec ?? "h264";
  const requestedAccel = render.hardwareAcceleration;
  const chosenBackend = backendFor(requestedAccel, codec, profile, options.cacheDir);
  if (
    requestedAccel
    && requestedAccel !== "off"
    && requestedAccel !== "auto"
    && chosenBackend === "software"
  ) {
    const msg = `Hardware acceleration "${requestedAccel}" unavailable or not supported for codec "${codec}"; using software encoding`;
    if (options.strict === true) {
      throw createError(ErrorCode.CC4002, { details: msg }, { fixHint: "Pass --hardware-acceleration off or omit --strict to allow software fallback." });
    }
    recordNote(msg);
    recordWarning({ code: ErrorCode.CC4002, message: msg, input: codec });
  }

  const hwDefaults = chosenBackend !== "software" ? HARDWARE_QUALITY_PROFILES[chosenBackend][profile] : undefined;
  const av1Defaults = chosenBackend === "software" && codec === "av1" ? AV1_QUALITY_PROFILES[profile] : undefined;
  const crf = clampCrf(render.crf ?? hwDefaults?.cq ?? av1Defaults?.crf ?? defaults.crf, codec);
  const preset = (render.preset ?? hwDefaults?.preset ?? defaults.preset) as EncoderPreset;
  const pixFmt = codecPixFmt(codec);

  return {
    codec,
    backend: chosenBackend,
    crf,
    preset,
    pixFmt,
    profile,
  };
}

export function clampCrf(value: number, codec: VideoCodec): number {
  const max = codec === "vp9" || codec === "av1" ? 63 : 51;
  return Math.max(0, Math.min(max, Math.round(value)));
}

export interface ImageEncoding {
  readonly format: "png" | "jpg" | "webp" | "avif";
  /** 0-100, only meaningful for lossy formats. */
  readonly quality: number;
  readonly scaleFactor: number;
}

export interface ResolveImageEncodingOptions {
  readonly images?: CinecodeConfig["images"];
  readonly format?: "png" | "jpg" | "webp" | "avif" | "svg";
  readonly quality?: number;
  readonly scaleFactor?: number;
}

/** Resolves still-image encoding, defaulting to lossless PNG at 1x. */
export function resolveImageEncoding(options: ResolveImageEncodingOptions = {}): ImageEncoding {
  const requested = options.format ?? options.images?.defaultFormat ?? DEFAULT_IMAGES.defaultFormat;
  if (requested === "svg") {
    throw createError(
      ErrorCode.CC1008,
      { format: "svg", supported: STILL_FORMATS.join(", ") },
      { fixHint: `Unsupported still format "svg". Use one of: ${STILL_FORMATS.join(", ")}.` },
    );
  }
  return {
    format: requested,
    quality: stillScore({ quality: options.quality, configImagesQuality: options.images?.quality }),
    scaleFactor: Math.max(0.1, options.scaleFactor ?? options.images?.scaleFactor ?? DEFAULT_IMAGES.scaleFactor),
  };
}

/** Resolves 1-100 quality score for lossy still and animation encoders from presets or numbers. */
export function stillScore(options: {
  readonly stillQuality?: number | QualitySetting | "low" | "medium" | "high";
  readonly quality?: number | QualitySetting | "low" | "medium" | "high";
  readonly configImagesQuality?: number;
} = {}): number {
  const raw = options.stillQuality ?? options.quality;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.max(1, Math.min(100, Math.round(raw)));
  }
  if (raw === "low" || raw === "draft") return 60;
  if (raw === "medium" || raw === "preview") return 80;
  if (raw === "high" || raw === "final") return 92;
  if (typeof options.configImagesQuality === "number" && Number.isFinite(options.configImagesQuality)) {
    return Math.max(1, Math.min(100, Math.round(options.configImagesQuality)));
  }
  return DEFAULT_IMAGES.quality;
}

/** A stable string describing an encoding, used for cache hashing. */
export function containerCompatibilityWarning(format: string | undefined, codec: VideoCodec): string | null {
  if (codec === "av1" && format === "mp4") {
    return "AV1 in MP4 has limited player support. Prefer format \"webm\" for AV1 output.";
  }
  if (codec === "vp9" && format === "mp4") {
    return "VP9 in MP4 is non-standard. Prefer format \"webm\" for VP9 output.";
  }
  return null;
}

export function encodingCacheKey(encoding: VideoEncoding): string {
  return `${encoding.profile}-${encoding.codec}-${encoding.backend}-${encoding.crf}-${encoding.preset}-${encoding.pixFmt}`;
}

export const PLATFORM_PRESET_IDS = [
  "youtube-1080p",
  "youtube-4k",
  "youtube-shorts",
  "tiktok",
  "instagram-reels",
  "instagram-feed-square",
  "instagram-feed-portrait",
  "instagram-post",
  "linkedin",
  "twitter",
  "vimeo-pro",
  "broadcast-sdi",
  "archival-master",
  "web-gif",
  "web-webp",
] as const;

export type PlatformPresetId = (typeof PLATFORM_PRESET_IDS)[number];
