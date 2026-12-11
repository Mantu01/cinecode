import { z } from "zod";
import { MANIFEST_SCHEMA_VERSION } from "../contracts.js";
import { ALL_VIDEO_CODECS, GIF_DITHER_MODES, OUTPUT_FORMATS } from "../core/output-formats.js";
import { PLATFORM_PRESET_IDS } from "../core/presets.js";
import { parseMemoryBudgetMb } from "./defaults.js";
import {
  AudioChannelsSchema,
  AudioCodecSchema,
  HexColorSchema,
  ImageFormatSchema,
  QualitySettingSchema,
  RenderFormatSchema,
  toValidationResult,
  VideoCodecSchema,
  type ZodValidationResult,
} from "./manifest-zod.js";

export * from "./manifest-zod.js";

export const RESOLUTION_DIMENSIONS = {
  "720p": { width: 1280, height: 720 },
  "1080p": { width: 1920, height: 1080 },
  "1440p": { width: 2560, height: 1440 },
  "4k": { width: 3840, height: 2160 },
  "vertical-1080": { width: 1080, height: 1920 },
  "square-1080": { width: 1080, height: 1080 },
} as const;
export const RESOLUTION_PRESETS = Object.keys(RESOLUTION_DIMENSIONS) as Array<keyof typeof RESOLUTION_DIMENSIONS>;
export const SCHEMA_VERSION: 2 = MANIFEST_SCHEMA_VERSION;
export const SCHEMA_VERSIONS = [1, SCHEMA_VERSION] as const;
export const ASPECT_RATIOS = ["16:9", "9:16", "1:1", "4:3", "21:9"] as const;
export const VIDEO_CODECS = ALL_VIDEO_CODECS;
export const RENDER_FORMATS = OUTPUT_FORMATS;
export const QUALITY_SETTINGS = ["draft", "preview", "medium", "final", "lossless", "low", "high"] as const;
export const ENCODER_PRESETS = ["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower", "veryslow"] as const;
export const HARDWARE_ACCELERATION = [
  "auto", "nvenc", "amf", "qsv", "videotoolbox", "vaapi",
  "h264_nvenc", "hevc_nvenc", "av1_nvenc", "h264_amf", "hevc_amf", "av1_amf",
  "h264_qsv", "hevc_qsv", "av1_qsv", "h264_videotoolbox", "hevc_videotoolbox", "h264_vaapi", "hevc_vaapi", "av1_vaapi",
  "off",
] as const;
export const RENDER_CONTENT_TYPES = ["auto", "graphics", "footage"] as const;
export const COLOR_SPACES = ["srgb", "linear"] as const;
/** Derived from the one preset table: config, CLI and docs share these ids. */
export const PLATFORM_PRESETS = PLATFORM_PRESET_IDS;
export const AUDIO_CHANNELS = [1, 2, 6] as const;
export const SAMPLE_RATES = [22050, 44100, 48000, 96000] as const;
export const IMAGE_FORMATS = ["png", "jpg", "webp", "avif"] as const;

export const SchemaVersionSchema = z.union([z.literal(1), z.literal(SCHEMA_VERSION)]);
export const ResolutionSchema = z.string().regex(
  new RegExp(`^(\\d+x\\d+|${RESOLUTION_PRESETS.join("|")})$`),
  "Resolution must be WIDTHxHEIGHT or one of: " + RESOLUTION_PRESETS.join(", "),
);
export const AspectRatioSchema = z.enum(ASPECT_RATIOS);
export const EncoderPresetSchema = z.enum(ENCODER_PRESETS);
export const HardwareAccelerationSchema = z.enum(HARDWARE_ACCELERATION);
export const RenderContentSchema = z.enum(RENDER_CONTENT_TYPES);
export const PlatformPresetSchema = z.enum(PLATFORM_PRESETS);
export const SampleRateSchema = z.union([z.literal(22050), z.literal(44100), z.literal(48000), z.literal(96000)]);
export const ConcurrencySchema = z.union([z.number().int().positive(), z.literal("auto")]);

export const ProjectInputSchema = z.object({
  entry: z.string().min(1).optional(),
  sourceDir: z.string().min(1).optional(),
  mediaDir: z.string().min(1).optional(),
  outputDir: z.string().min(1).optional(),
  cacheDir: z.string().min(1).optional(),
  unsafeAllowExternalPaths: z.boolean().optional(),
}).strict();

export const VideoInputSchema = z.object({
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  fps: z.number().positive().max(120).optional(),
  defaultDuration: z.union([z.number().positive(), z.string()]).optional(),
  background: HexColorSchema.describe("Painted behind all clips for formats without alpha; ignored when the output keeps alpha").optional(),
  lang: z.string().min(1).describe("Default BCP-47 language tag for text shaping").optional(),
}).strict();

export const ImageInputSchema = z.object({
  defaultFormat: ImageFormatSchema.optional(),
  quality: z.number().int().min(1).max(100).optional(),
  scaleFactor: z.number().positive().optional(),
}).strict();

export const DevInputSchema = z.object({
  port: z.number().int().min(1).max(65535).optional(),
  host: z.string().optional(),
  open: z.boolean().optional(),
  hmr: z.boolean().optional(),
  maxHmrRevisions: z.number().int().positive().optional(),
  memoryBudgetMb: z.number().int().min(16).optional(),
}).strict();

export const ResolutionVariantInputSchema = z.object({
  label: z.string().min(1),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  scaleFactor: z.number().positive().optional(),
  crf: z.number().int().min(0).max(63).optional(),
  codec: VideoCodecSchema.optional(),
}).strict();

export const ColorManagementInputSchema = z.object({
  workingColorSpace: z.enum(["srgb", "linear-srgb", "rec709", "acescg"]).optional(),
  outputColorSpace: z.enum(["srgb", "rec709", "display-p3", "rec2020"]).optional(),
  enabled: z.boolean().optional(),
}).strict();

export const GifDitherModeSchema = z.enum(GIF_DITHER_MODES as unknown as [string, ...string[]]);

export const MotionBlurOptionsSchema = z.object({
  shutter: z.number().min(0).max(360).optional(),
  samples: z.union([z.literal("auto"), z.number().int().min(1).max(256)]).optional(),
  maxSamples: z.number().int().min(1).max(256).optional(),
  phase: z.enum(["centered", "forward"]).optional(),
}).strict();
export const MotionBlurSchema = z.union([z.enum(["off", "auto"]), MotionBlurOptionsSchema]);

export const MemoryBudgetSchema = z.union([
  z.number().min(16),
  z.string().min(1).refine(
    (val) => {
      try {
        return parseMemoryBudgetMb(val) >= 16;
      } catch {
        return false;
      }
    },
    { message: "Memory budget must be >= 16MB, e.g. 1024, '1GB', '512MB'" },
  ),
]);

export const RenderInputSchema = z.object({
  fps: z.number().positive().max(120).optional(),
  resolution: ResolutionSchema.optional(),
  format: RenderFormatSchema.optional(),
  quality: QualitySettingSchema.optional(),
  codec: VideoCodecSchema.optional(),
  crf: z.number().int().min(0).max(63).optional(),
  preset: EncoderPresetSchema.optional(),
  hardwareAcceleration: HardwareAccelerationSchema.optional(),
  content: RenderContentSchema.optional(),
  concurrency: ConcurrencySchema.optional(),
  chunkSize: z.number().int().min(1).max(10000).optional(),
  memoryBudget: MemoryBudgetSchema.optional(),
  memoryBudgetMb: z.number().int().min(16).optional(),
  overwrite: z.boolean().optional(),
  alpha: z.boolean().optional(),
  twoPass: z.boolean().optional(),
  platformPreset: PlatformPresetSchema.optional(),
  bitrate: z.number().int().positive().optional(),
  colorManagement: ColorManagementInputSchema.optional(),
  audioCodec: AudioCodecSchema.optional(),
  audioBitrate: z.number().int().min(8).max(1024).optional(),
  gifQuality: z.number().int().min(1).max(8).optional(),
  gifDither: GifDitherModeSchema.optional(),
  gifMaxFrames: z.number().int().positive().optional(),
  seed: z.number().int().min(0).optional(),
  effects: z.array(z.string().min(1)).optional(),
  noEffects: z.boolean().optional(),
  fonts: z.enum(["auto", "strict", "permissive"]).optional(),
  strictFonts: z.boolean().optional(),
  useSystemFonts: z.boolean().optional(),
  frameErrorPolicy: z.enum(["auto", "placeholder", "repeat-previous", "abort"]).optional(),
  planner: z.enum(["direct", "legacy"]).optional(),
  motionBlur: MotionBlurSchema.optional(),
  precision: z.enum(["standard", "high"]).optional(),
  dither: z.enum(["auto", "off", "tpdf", "blue-noise"]).optional(),
  bitDepth: z.union([z.literal(8), z.literal(10)]).optional(),
  cache: z.object({ boundedLayers: z.boolean().optional(), staticLayers: z.boolean().optional(), frameReuse: z.boolean().optional(), frames: z.boolean().optional() }).strict().optional(),
}).strict();

export const AudioLoudnessSchema = z.union([
  z.enum(["off", "web", "broadcast"]),
  z.object({ targetLufs: z.number().min(-70).max(0), maxTruePeakDb: z.number().min(-20).max(0).optional() }).strict(),
]);
export const AudioInputSchema = z.object({
  sampleRate: SampleRateSchema.optional(),
  channels: AudioChannelsSchema.optional(),
  masterVolume: z.number().min(0).max(1).optional(),
  dither: z.boolean().optional(),
  loudness: AudioLoudnessSchema.optional(),
}).strict();

export const FontEntrySchema = z.object({
  family: z.string().min(1),
  src: z.string().min(1),
  weight: z.union([z.number(), z.string()]).optional(),
  style: z.string().optional(),
}).strict();

export const CloudMediaEntrySchema = z.object({
  url: z.string(),
  name: z.string().optional(),
  sha256: z.string().optional(),
}).strict();

export const PluginEntrySchema = z.object({
  source: z.string().min(1),
  options: z.record(z.string(), z.unknown()).optional(),
  enabled: z.boolean().optional(),
}).strict();

export const MediaLimitsSchema = z.object({
  maxImagePixels: z.number().int().positive().optional(),
  maxSvgBytes: z.number().int().positive().optional(),
  maxSvgNodes: z.number().int().positive().optional(),
  decodeTimeoutMs: z.number().int().positive().optional(),
}).strict();

export const BinaryConfigSchema = z.object({
  ffmpegPath: z.string().min(1).optional(),
  ffprobePath: z.string().min(1).optional(),
  allowSystemBinaries: z.boolean().optional(),
  strictIsolation: z.boolean().optional(),
}).strict();

export const CinecodeConfigInputSchema = z.object({
  $schema: z.string().optional(),
  extends: z.string().optional(),
  schemaVersion: SchemaVersionSchema.optional(),
  project: ProjectInputSchema.optional(),
  video: VideoInputSchema.optional(),
  images: ImageInputSchema.optional(),
  dev: DevInputSchema.optional(),
  binaries: BinaryConfigSchema.optional(),
  mediaLimits: MediaLimitsSchema.optional(),
  allowCoLocatedMedia: z.boolean().optional(),
  allowNetwork: z.boolean().optional(),
  cloudMedia: z.array(CloudMediaEntrySchema).optional(),
  render: RenderInputSchema.optional(),
  audio: AudioInputSchema.optional(),
  fonts: z.array(FontEntrySchema).optional(),
  concurrency: ConcurrencySchema.optional(),
  overwrite: z.boolean().optional(),
  gitignore: z.boolean().optional(),
  plugins: z.array(z.union([z.string().min(1), PluginEntrySchema])).optional(),
  pluginAllowlist: z.array(z.string().min(1)).optional(),
  pluginPrecedence: z.array(z.string()).optional(),
  autoDiscoverPlugins: z.boolean().optional(),
  ignorePatterns: z.array(z.string()).optional(),
  agentRules: z.boolean().optional(),
}).strict();

export const ProjectConfigSchema = z.object({
  entry: z.string().min(1),
  sourceDir: z.string().min(1),
  mediaDir: z.string().min(1),
  outputDir: z.string().min(1),
  cacheDir: z.string().min(1),
  unsafeAllowExternalPaths: z.boolean().optional(),
}).strict();

export const VideoConfigSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: z.number().positive().max(120),
  defaultDuration: z.union([z.number(), z.string()]).optional(),
  background: z.string().min(1).describe("Painted behind all clips for formats without alpha; ignored when the output keeps alpha"),
  lang: z.string().min(1).describe("Default BCP-47 language tag for text shaping"),
}).strict();

export const ImageConfigSchema = z.object({
  defaultFormat: ImageFormatSchema,
  quality: z.number().int().min(1).max(100).optional(),
  scaleFactor: z.number().positive().optional(),
}).strict();

export const DevConfigSchema = z.object({
  port: z.number().int().min(1).max(65535),
  host: z.string().optional(),
  open: z.boolean().optional(),
  hmr: z.boolean(),
  maxHmrRevisions: z.number().int().positive().optional(),
  memoryBudgetMb: z.number().int().min(16).optional(),
}).strict();

export const RenderConfigSchema = RenderInputSchema.extend({
  fps: z.number().positive().max(120),
  resolution: ResolutionSchema,
  format: RenderFormatSchema,
  quality: QualitySettingSchema,
  codec: VideoCodecSchema,
  preset: EncoderPresetSchema,
  hardwareAcceleration: HardwareAccelerationSchema,
});

export const AudioConfigSchema = AudioInputSchema;
export const PluginConfigEntrySchema = PluginEntrySchema;

export const NormalizedConfigSchema = CinecodeConfigInputSchema.extend({
  schemaVersion: SchemaVersionSchema,
  project: ProjectConfigSchema,
  video: VideoConfigSchema,
  images: ImageConfigSchema,
  dev: DevConfigSchema,
  sourceDir: z.string().min(1),
  mediaDir: z.string().min(1),
  outputDir: z.string().min(1),
  cacheDir: z.string().min(1),
  allowCoLocatedMedia: z.boolean().optional(),
  cloudMedia: z.array(CloudMediaEntrySchema),
  render: RenderConfigSchema,
  audio: AudioConfigSchema,
  fonts: z.array(FontEntrySchema),
  concurrency: ConcurrencySchema,
  overwrite: z.boolean(),
  gitignore: z.boolean(),
  plugins: z.array(PluginEntrySchema),
  pluginPrecedence: z.array(z.string()),
  autoDiscoverPlugins: z.boolean(),
  ignorePatterns: z.array(z.string()),
  agentRules: z.boolean().optional(),
}).strict();

export const NormalizedCinecodeConfigSchema = NormalizedConfigSchema;
export const CinecodeConfigSchema = CinecodeConfigInputSchema;

export type InferredCinecodeConfig = z.infer<typeof CinecodeConfigInputSchema>;
export type InferredVideoConfig = z.infer<typeof VideoInputSchema>;
export type InferredRenderConfig = z.infer<typeof RenderInputSchema>;

export function validateConfigWithZod(config: unknown): ZodValidationResult {
  return toValidationResult(CinecodeConfigInputSchema.safeParse(config));
}

export function validateNormalizedConfigWithZod(config: unknown): ZodValidationResult {
  return toValidationResult(NormalizedConfigSchema.safeParse(config));
}
