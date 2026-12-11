export type RenderTopology = "single" | "segments";

import { isAbsolute } from "node:path";
import { createError, ErrorCode } from "../errors/codes.js";
import { isUnsafeWindowsPath } from "../media/paths.js";

export interface SegmentRange {
  readonly segmentIndex: number;
  readonly startFrame: number;
  readonly endFrame: number;
}

export function resolveRenderTopology(
  requested: RenderTopology | undefined,
  options: { readonly bitrateKbps?: number; readonly twoPass?: boolean } = {},
): RenderTopology {
  if (options.twoPass === true || options.bitrateKbps !== undefined) {
    return "single";
  }
  return requested ?? "single";
}

export function planSegments(totalFrames: number, segmentCount: number): readonly SegmentRange[] {
  const total = Math.max(0, Math.floor(totalFrames));
  if (total === 0) return [];
  const count = Math.max(1, Math.min(total, Math.floor(segmentCount)));
  const base = Math.floor(total / count);
  const rem = total % count;
  const ranges: SegmentRange[] = [];
  let cursor = 0;
  for (let i = 0; i < count; i += 1) {
    const len = base + (i < rem ? 1 : 0);
    ranges.push({ segmentIndex: i, startFrame: cursor, endFrame: cursor + len - 1 });
    cursor += len;
  }
  return ranges;
}

export function formatSegmentFilename(segmentIndex: number): string {
  return `segment_${String(segmentIndex).padStart(3, "0")}.mp4`;
}

export function buildConcatDemuxerManifest(segmentPaths: readonly string[]): string {
  const safeEntries: string[] = [];
  for (const p of segmentPaths) {
    const normalized = p.replace(/\\/g, "/");
    if (
      /[\r\n]/.test(p) ||
      isUnsafeWindowsPath(p) ||
      isAbsolute(p) ||
      /^[a-zA-Z]:/.test(normalized) ||
      /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(normalized) ||
      normalized.split("/").includes("..")
    ) {
      throw createError(ErrorCode.CC1003, {
        key: "concat",
        path: p,
        reason: `concat segment "${p}" must be a safe relative path`,
      });
    }
    safeEntries.push(`file '${normalized.replace(/'/g, "'\\''")}'`);
  }
  return `${safeEntries.join("\n")}\n`;
}

export function buildSegmentConcatArgs(
  manifestPath: string,
  outputPath: string,
  audioPath?: string,
): string[] {
  const args = ["-v", "error", "-y", "-protocol_whitelist", "file,pipe", "-f", "concat", "-safe", "1", "-i", manifestPath];
  if (audioPath) {
    args.push("-protocol_whitelist", "file,pipe", "-i", audioPath, "-c:v", "copy", "-c:a", "aac", "-shortest");
  } else {
    args.push("-c", "copy");
  }
  args.push("-movflags", "+faststart", outputPath);
  return args;
}
