import { deflateSync } from "node:zlib";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { writeFileAtomic } from "../shared/atomic-fs.js";
import { probeAvifEncoder as probeAvifFromBinary } from "../binary/capabilities.js";
import { resolveBinary } from "../binary/resolver.js";
import { DEFAULT_IMAGES } from "../config/defaults.js";
import { outputPlanFor } from "../core/output-plan.js";
import { createError, ErrorCode } from "../errors/index.js";
import { runFfmpeg, type FfmpegResult } from "./common.js";
import { buildSdrColorArgs } from "./video-hw.js";
import { buildHdrColorArgs, type HdrMetadata } from "./video-args.js";

export type StillImageFormat = "png" | "jpg" | "webp" | "avif";

export interface StillImageOptions {
  readonly overwrite?: boolean;
  readonly quality?: number;
  readonly lossless?: boolean;
  readonly alpha?: boolean;
  readonly hdr?: HdrMetadata;
}

function detectAvifEncoder(): string | null {
  try {
    return probeAvifFromBinary(resolveBinary("ffmpeg").path);
  } catch {
    // Note: handled: binary probe throws CC7002 when caller selects AVIF
    return null;
  }
}

const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBody = Buffer.concat([typeBuf, data]);
  let c = 0xffffffff;
  for (let i = 0; i < crcBody.length; i += 1) c = PNG_CRC_TABLE[(c ^ crcBody[i]!) & 0xff]! ^ (c >>> 8);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE((c ^ 0xffffffff) >>> 0, 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/** Encodes raw RGBA pixels deterministically to PNG using zlib without loading native Canvas. */
export function rgbaToPng(data: Uint8Array, width: number, height: number): Buffer {
  const stride = width * 4;
  const scanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowOff = y * (stride + 1);
    scanlines[rowOff] = 0;
    const srcOff = y * stride;
    for (let x = 0; x < stride; x += 1) {
      scanlines[rowOff + 1 + x] = data[srcOff + x] ?? 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(scanlines, { level: 6 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

export async function encodeStill(
  frame: Buffer,
  outputPath: string,
  format: StillImageFormat,
  options: StillImageOptions = {},
): Promise<FfmpegResult> {
  const { overwrite = false, alpha = false, hdr } = options;
  await mkdir(dirname(outputPath), { recursive: true });
  if (!overwrite && existsSync(outputPath)) {
    throw createError(ErrorCode.CC2203, { path: outputPath }, { fixHint: "Pass --overwrite to replace the existing still image." });
  }
  if (format === "png" && !hdr) {
    await writeFileAtomic(outputPath, frame);
    return { success: true, outputPath };
  }

  const codec: string[] = [];
  if (format === "png") {
    codec.push("-c:v", "png", "-f", "image2", "-pix_fmt", alpha ? "rgba" : "rgb24");
  } else if (format === "jpg") {
    const q = Math.max(2, Math.round(31 - (options.quality ?? DEFAULT_IMAGES.quality) * 0.29));
    codec.push("-c:v", "mjpeg", "-f", "image2", "-q:v", String(q));
    if (!hdr) codec.push(...buildSdrColorArgs(outputPlanFor("jpg"), { pixFmt: "yuvj420p" }));
    else codec.push("-pix_fmt", "yuvj420p");
  } else if (format === "avif") {
    const encoder = detectAvifEncoder();
    if (!encoder) {
      throw createError(
        ErrorCode.CC7002,
        { reason: "AVIF still encoding requires ffmpeg with libaom-av1, libsvtav1, or librav1e" },
        { fixHint: "Install an ffmpeg build with AV1 encoding enabled, or choose --format webp or --format png." },
      );
    }
    const q = Math.max(0, Math.min(63, Math.round(63 - ((options.quality ?? DEFAULT_IMAGES.quality) / 100) * 50)));
    const avifPixFmt = alpha && encoder === "libaom-av1" ? "yuva420p" : "yuv420p";
    codec.push("-c:v", encoder, "-f", "avif", "-pix_fmt", avifPixFmt);
    if (encoder === "libaom-av1") codec.push("-crf", String(q), "-still-picture", "1", "-usage", "allintra");
    else if (encoder === "librav1e") codec.push("-qp", String(Math.round((q / 63) * 255)));
    else codec.push("-crf", String(q));
  } else {
    const q = Math.max(0, Math.min(100, Math.round(options.quality ?? DEFAULT_IMAGES.quality)));
    codec.push("-f", "webp", "-c:v", "libwebp", "-quality", String(q));
    if (options.lossless) codec.push("-lossless", "1");
    codec.push("-pix_fmt", alpha ? "yuva420p" : "yuv420p");
  }
  if (hdr) codec.push(...buildHdrColorArgs(hdr));
  return runFfmpeg(
    ["-v", "error", ...(overwrite ? ["-y"] : ["-n"]), "-f", "image2pipe", "-i", "-", ...codec, "-frames:v", "1", outputPath],
    frame,
  );
}
