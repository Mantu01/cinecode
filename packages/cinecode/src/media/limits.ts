import { statSync } from "node:fs";
import { DEFAULT_MEDIA_LIMITS } from "../config/defaults.js";
import { createError, ErrorCode } from "../errors/index.js";

export interface MediaSafetyLimits {
  readonly maxImagePixels?: number;
  readonly maxSvgBytes?: number;
  readonly maxSvgNodes?: number;
  readonly decodeTimeoutMs?: number;
}

export function resolveMediaLimits(limits?: MediaSafetyLimits): Required<MediaSafetyLimits> {
  return {
    maxImagePixels: limits?.maxImagePixels ?? DEFAULT_MEDIA_LIMITS.maxImagePixels,
    maxSvgBytes: limits?.maxSvgBytes ?? DEFAULT_MEDIA_LIMITS.maxSvgBytes,
    maxSvgNodes: limits?.maxSvgNodes ?? DEFAULT_MEDIA_LIMITS.maxSvgNodes,
    decodeTimeoutMs: limits?.decodeTimeoutMs ?? DEFAULT_MEDIA_LIMITS.decodeTimeoutMs,
  };
}

/** Rejects missing or zero-length media files with a coded error before decoding. */
export function assertNonEmptyMediaFile(filePath: string): number {
  let size: number;
  try {
    size = statSync(filePath).size;
  } catch (err) {
    throw createError(ErrorCode.CC2001, { path: filePath }, { cause: err, location: { file: filePath } });
  }
  if (size <= 0) {
    throw createError(
      ErrorCode.CC2003,
      { path: filePath, reason: "media file is empty (0 bytes)" },
      { location: { file: filePath }, fixHint: "Replace the truncated or empty media file with a valid asset." },
    );
  }
  return size;
}

/** Rejects extreme or invalid image/video dimensions (e.g., decompression bombs) with a coded error. */
export function assertSafeMediaDimensions(
  width: number,
  height: number,
  sourcePath: string,
  maxPixels = DEFAULT_MEDIA_LIMITS.maxImagePixels,
): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw createError(
      ErrorCode.CC2003,
      { path: sourcePath, reason: `invalid media dimensions (${width}x${height})` },
      { location: { file: sourcePath } },
    );
  }
  const pixels = width * height;
  if (pixels > maxPixels) {
    throw createError(
      ErrorCode.CC2003,
      {
        path: sourcePath,
        reason: `media dimensions ${width}x${height} (${pixels} pixels) exceed maxImagePixels limit (${maxPixels})`,
      },
      {
        location: { file: sourcePath },
        fixHint: "Resize the media asset or raise mediaLimits.maxImagePixels in cinecode.config.ts.",
      },
    );
  }
}
