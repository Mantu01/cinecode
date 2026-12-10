/** Every output format the framework can produce. The only format enum. */
export const OUTPUT_FORMATS = [
  "mp4",
  "webm",
  "prores",
  "mkv",
  "avi",
  "gif",
  "apng",
  "png",
  "png-sequence",
  "jpg",
  "webp",
  "avif",
  "svg",
  "pdf",
  "wav",
  "mp3",
  "flac",
  "html",
  "webm-alpha",
  "prores-alpha",
] as const;

export type RenderFormat = (typeof OUTPUT_FORMATS)[number];

/** How frames reach the writer: stream, animation, sequence, still, document, vector, audio or story. */
export type OutputStrategy =
  | "stream"
  | "animation"
  | "sequence"
  | "still"
  | "document"
  | "svg-vector"
  | "audio"
  | "story";

/** GIF dithering algorithms, in CLI order. */
export const GIF_DITHER_MODES = ["floyd-steinberg", "sierra-2", "atkinson", "none"] as const;

export type GifDitherMode = (typeof GIF_DITHER_MODES)[number];

export type OutputContainer =
  | "mp4"
  | "webm"
  | "mov"
  | "matroska"
  | "avi"
  | "apng"
  | "gif"
  | "svg"
  | "pdf"
  | "wav"
  | "mp3"
  | "flac"
  | "html";

/** Audio mux codec universe: exactly the union of every format's audio codec list. */
export const ALL_AUDIO_CODECS = [
  "aac",
  "ac3",
  "eac3",
  "flac",
  "opus",
  "pcm_s24le",
] as const satisfies readonly string[];

export type AudioMuxCodec = (typeof ALL_AUDIO_CODECS)[number];

/** Muxer container a format's audio stream is written into. */
export type MuxContainer = "mp4" | "webm" | "mov" | "matroska" | "avi";

/** Video codec universe: exactly the union of every format's codec list in OUTPUT_PLANS. */
export const ALL_VIDEO_CODECS = [
  "h264",
  "h265",
  "av1",
  "vp9",
  "prores",
  "ffv1",
  "utvideo",
] as const satisfies readonly string[];
