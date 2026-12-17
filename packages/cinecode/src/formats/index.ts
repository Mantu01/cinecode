import { createHash } from "node:crypto";

export * from "../core/output-plan.js";
export * from "./common.js";
export * from "./still.js";
export * from "./animated.js";
export * from "./video-hw.js";
export * from "./video-probe.js";
export * from "./video-presets.js";
export * from "./video-args.js";
export * from "./video.js";
export * from "./chapters.js";
export * from "./thumbnail.js";
export * from "./story.js";
export * from "./pdf.js";
export * from "./svg.js";
export * from "./emit.js";
export * from "../subtitles/index.js";
export {
  AtomicWriteError,
  cleanupTemp,
  pruneTemp,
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
} from "../shared/atomic-fs.js";

export function computeFrameHash(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex").slice(0, 16);
}
