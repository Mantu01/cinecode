import type { VideoCodec } from "./types/config.js";
import type {
  AudioMuxCodec,
  MuxContainer,
  OutputContainer,
  OutputStrategy,
  RenderFormat,
} from "./output-formats.js";

export interface OutputAudioPlan {
  readonly codecs: readonly AudioMuxCodec[];
  readonly defaultCodec: AudioMuxCodec;
  readonly layout: string;
  readonly muxer: MuxContainer;
}

/** Colour metadata written to the container for SDR YUV streams. */
export interface ColorTags {
  readonly matrix: string;
  readonly primaries: string;
  readonly transfer: string;
  readonly range: "tv" | "pc";
}

/** Delivered SDR video: Rec.709 primaries and matrix, limited range. */
export const SDR_COLOR_TAGS: ColorTags = {
  matrix: "bt709",
  primaries: "bt709",
  transfer: "bt709",
  range: "tv",
};

/** JPEG stills: sRGB intent, full-range YUV with the mjpeg BT.601 matrix. */
export const SRGB_FULL_COLOR_TAGS: ColorTags = {
  matrix: "bt470bg",
  primaries: "bt709",
  transfer: "iec61966-2-1",
  range: "pc",
};

export interface OutputPlan {
  readonly format: RenderFormat;
  readonly strategy: OutputStrategy;
  readonly extension: string;
  readonly container?: OutputContainer;
  /** Muxer used for streamed video containers. */
  readonly muxer?: MuxContainer;
  readonly codecs: readonly VideoCodec[];
  readonly defaultCodec?: VideoCodec;
  readonly pixFmt?: string;
  /** Format can carry an alpha channel. */
  readonly alpha: boolean;
  /** Format name implies alpha (webm-alpha, prores-alpha, apng, png). */
  readonly defaultAlpha?: boolean;
  readonly alphaPixFmt?: string;
  readonly audio?: OutputAudioPlan;
  /** Tags for SDR YUV outputs; null when the format is RGB. */
  readonly colorTags: ColorTags | null;
  readonly description: string;
}

const MP4_AUDIO: OutputAudioPlan = {
  codecs: ["aac", "ac3", "eac3", "flac"],
  defaultCodec: "aac",
  layout: "stereo",
  muxer: "mp4",
};
const MOV_AUDIO: OutputAudioPlan = {
  codecs: ["aac", "ac3", "eac3", "flac", "pcm_s24le"],
  defaultCodec: "aac",
  layout: "stereo",
  muxer: "mov",
};
const WEBM_AUDIO: OutputAudioPlan = {
  codecs: ["opus"],
  defaultCodec: "opus",
  layout: "stereo",
  muxer: "webm",
};
const MATROSKA_AUDIO: OutputAudioPlan = {
  codecs: ["aac", "opus", "ac3", "eac3", "flac", "pcm_s24le"],
  defaultCodec: "aac",
  layout: "stereo",
  muxer: "matroska",
};
const AVI_AUDIO: OutputAudioPlan = {
  codecs: ["pcm_s24le", "ac3"],
  defaultCodec: "pcm_s24le",
  layout: "stereo",
  muxer: "avi",
};

/** Single source of truth for every output format the framework can produce. */
export const OUTPUT_PLANS: Readonly<Record<RenderFormat, OutputPlan>> = {
  mp4: {
    format: "mp4",
    strategy: "stream",
    extension: ".mp4",
    container: "mp4",
    muxer: "mp4",
    codecs: ["h264", "h265", "av1"],
    defaultCodec: "h264",
    pixFmt: "yuv420p",
    alpha: false,
    audio: MP4_AUDIO,
    colorTags: SDR_COLOR_TAGS,
    description: "MP4 with muxed audio (H.264, H.265, AV1)",
  },
  webm: {
    format: "webm",
    strategy: "stream",
    extension: ".webm",
    container: "webm",
    muxer: "webm",
    codecs: ["vp9", "av1"],
    defaultCodec: "vp9",
    pixFmt: "yuv420p",
    alpha: false,
    audio: WEBM_AUDIO,
    colorTags: SDR_COLOR_TAGS,
    description: "WebM with muxed Opus audio (VP9, AV1)",
  },
  prores: {
    format: "prores",
    strategy: "stream",
    extension: ".mov",
    container: "mov",
    muxer: "mov",
    codecs: ["prores"],
    defaultCodec: "prores",
    pixFmt: "yuv422p10le",
    alpha: false,
    audio: MOV_AUDIO,
    colorTags: SDR_COLOR_TAGS,
    description: "ProRes 422 HQ in a QuickTime container",
  },
  mkv: {
    format: "mkv",
    strategy: "stream",
    extension: ".mkv",
    container: "matroska",
    muxer: "matroska",
    codecs: ["h264", "h265", "av1", "vp9", "ffv1", "utvideo"],
    defaultCodec: "h264",
    pixFmt: "yuv420p",
    alpha: false,
    audio: MATROSKA_AUDIO,
    colorTags: SDR_COLOR_TAGS,
    description: "Matroska with muxed audio",
  },
  avi: {
    format: "avi",
    strategy: "stream",
    extension: ".avi",
    container: "avi",
    muxer: "avi",
    codecs: ["h264", "utvideo"],
    defaultCodec: "h264",
    pixFmt: "yuv420p",
    alpha: false,
    audio: AVI_AUDIO,
    colorTags: SDR_COLOR_TAGS,
    description: "AVI with muxed audio (H.264, Ut Video)",
  },
  gif: {
    format: "gif",
    strategy: "animation",
    extension: ".gif",
    container: "gif",
    codecs: [],
    alpha: false,
    colorTags: null,
    description: "Animated GIF with a generated 256-colour palette",
  },
  apng: {
    format: "apng",
    strategy: "animation",
    extension: ".apng",
    container: "apng",
    codecs: [],
    pixFmt: "rgba",
    alpha: true,
    defaultAlpha: true,
    alphaPixFmt: "rgba",
    colorTags: null,
    description: "Animated PNG with alpha",
  },
  png: {
    format: "png",
    strategy: "sequence",
    extension: "",
    container: undefined,
    codecs: [],
    pixFmt: "rgba",
    alpha: true,
    defaultAlpha: true,
    alphaPixFmt: "rgba",
    colorTags: null,
    description: "PNG frame sequence with alpha",
  },
  jpg: {
    format: "jpg",
    strategy: "still",
    extension: ".jpg",
    codecs: [],
    alpha: false,
    colorTags: SRGB_FULL_COLOR_TAGS,
    description: "Single JPEG still of the first requested frame",
  },
  webp: {
    format: "webp",
    strategy: "still",
    extension: ".webp",
    codecs: [],
    pixFmt: "yuva420p",
    alpha: true,
    alphaPixFmt: "yuva420p",
    colorTags: null,
    description: "Single WebP still with alpha",
  },
  pdf: {
    format: "pdf",
    strategy: "document",
    extension: ".pdf",
    container: "pdf",
    codecs: [],
    alpha: false,
    colorTags: null,
    description: "Multi-page PDF, one page per frame",
  },
  "webm-alpha": {
    format: "webm-alpha",
    strategy: "stream",
    extension: ".webm",
    container: "webm",
    muxer: "webm",
    codecs: ["vp9"],
    defaultCodec: "vp9",
    pixFmt: "yuva420p",
    alpha: true,
    defaultAlpha: true,
    alphaPixFmt: "yuva420p",
    audio: WEBM_AUDIO,
    colorTags: SDR_COLOR_TAGS,
    description: "WebM with a VP9 alpha channel and muxed audio",
  },
  "prores-alpha": {
    format: "prores-alpha",
    strategy: "stream",
    extension: ".mov",
    container: "mov",
    muxer: "mov",
    codecs: ["prores"],
    defaultCodec: "prores",
    pixFmt: "yuva444p10le",
    alpha: true,
    defaultAlpha: true,
    alphaPixFmt: "yuva444p10le",
    audio: MOV_AUDIO,
    colorTags: SDR_COLOR_TAGS,
    description: "ProRes 4444 with alpha in a QuickTime container",
  },
};
