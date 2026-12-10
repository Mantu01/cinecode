import { createHash } from "node:crypto";

export { buildX265HdrParams } from "./hw-args.js";
export type { ResolvedContentType, RenderContentType } from "./hw-args.js";
export {
  probeHardwareEncoders,
  resetHwProfileCache,
  pickHardwareBackend,
  type HardwareVendor,
  type HwProbeEntry,
  type HwProfile,
} from "./hw-probe.js";
export {
  resolveContainerFormat,
  validateCodecContainer,
  buildVideoEncoderArgs,
  resolveBitDepthPixFmt,
  buildHdrColorArgs,
  type EncoderOptions,
  type HdrMetadata,
  type EncoderResult,
  type ResolvedContainer,
} from "./video-args.js";
export {
  VideoEncoder,
  createVideoEncoderWithEncoding,
  createVideoEncoder,
  type CreateEncoderInput,
} from "./video-encoder.js";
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
export * from "./story-bundler.js";
export * from "./thumbnail/index.js";
