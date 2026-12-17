import { stat, writeFile } from "node:fs/promises";
import { encodeAudio, type PcmBitDepth } from "../audio/encode.js";
import { encodeWav } from "../audio/muxer.js";
import type { AudioBuffer } from "../audio/types.js";
import type { Composition } from "../core/types/index.js";
import { createError, ErrorCode } from "../errors/index.js";
import { withAtomicOutput } from "../shared/atomic-fs.js";
import { hybridPdf, multiPdf, type HybridPdfBuildResult, type HybridPdfOptions } from "./pdf.js";
import { encodeStill, type StillImageFormat, type StillImageOptions } from "./still.js";
import { buildStory, type StoryBundleBuildResult, type StoryBundleOptions } from "./story.js";
import { frameSvgAsync, type SvgSerializerOptions } from "./svg.js";

export type AudioOnlyFormat = "wav" | "mp3" | "flac";

export interface SvgExportResult {
  readonly svg: string;
  readonly bytes: number;
  readonly hybridClips: readonly string[];
}

export async function exportSvg(
  composition: Composition,
  frame = 0,
  options: SvgSerializerOptions = {},
): Promise<SvgExportResult> {
  const { svg, hybridClips } = await frameSvgAsync(composition, frame, options);
  return { svg, bytes: Buffer.byteLength(svg, "utf8"), hybridClips };
}

export async function emitSvg(
  composition: Composition,
  outputPath: string,
  frame = 0,
  options: SvgSerializerOptions = {},
): Promise<SvgExportResult> {
  const result = await exportSvg(composition, frame, options);
  await withAtomicOutput(outputPath, async (staged) => {
    await writeFile(staged, result.svg, "utf8");
  });
  return result;
}

export async function emitPdf(
  target: Composition | readonly Composition[],
  outputPath: string,
  options: HybridPdfOptions = {},
): Promise<HybridPdfBuildResult> {
  const result = Array.isArray(target)
    ? await multiPdf(target, options)
    : await hybridPdf(target as Composition, options);
  await withAtomicOutput(outputPath, async (staged) => {
    await writeFile(staged, result.buffer);
  });
  return result;
}

export async function emitStill(
  pngBuffer: Buffer,
  outputPath: string,
  format: StillImageFormat,
  options: StillImageOptions = {},
): Promise<{ readonly bytes: number }> {
  const atomic = await withAtomicOutput(outputPath, async (staged) => {
    if (format === "png" && !options.hdr) {
      await writeFile(staged, pngBuffer);
      return;
    }
    const encoded = await encodeStill(pngBuffer, staged, format, { ...options, overwrite: true });
    if (!encoded.success) {
      throw createError(ErrorCode.CC4002, { details: encoded.error ?? "still encoding failed" }, { location: { file: outputPath } });
    }
  });
  return { bytes: atomic.sizeBytes };
}

export async function emitStory(
  composition: Composition,
  outputPath: string,
  options: StoryBundleOptions = {},
): Promise<StoryBundleBuildResult> {
  const bundle = await buildStory(composition, options);
  await withAtomicOutput(outputPath, async (staged) => {
    await writeFile(staged, bundle.html, "utf8");
  });
  return bundle;
}

export async function emitAudio(
  audioBuffer: AudioBuffer,
  outputPath: string,
  options: { readonly format: AudioOnlyFormat; readonly overwrite?: boolean; readonly bitDepth?: PcmBitDepth; readonly bitrateKbps?: number },
): Promise<{ readonly outputPath: string; readonly fileSize: number; readonly duration: number }> {
  if (!options.overwrite && (await stat(outputPath).catch(() => null))) {
    throw createError(
      ErrorCode.CC4002,
      { details: `Output file already exists: ${outputPath}` },
      { location: { file: outputPath }, fixHint: "Pass --overwrite to replace existing file." },
    );
  }
  const duration = audioBuffer.sampleRate > 0 ? audioBuffer.length / audioBuffer.sampleRate : 0;
  if (options.format === "wav") {
    const wav = encodeWav(audioBuffer, options.bitDepth ?? 16);
    await withAtomicOutput(outputPath, async (staged) => {
      await writeFile(staged, wav);
    });
    return { outputPath, fileSize: wav.byteLength, duration };
  }
  const bitDepth: PcmBitDepth = options.bitDepth === 24 ? 24 : 16;
  const bitrate = `${options.bitrateKbps ?? 192}k`;
  await withAtomicOutput(outputPath, async (staged) => {
    const encoded = await encodeAudio(audioBuffer, staged, {
      format: options.format,
      container: options.format,
      overwrite: true,
      bitrate,
      sampleRate: audioBuffer.sampleRate,
      channels: audioBuffer.channels,
      bitDepth,
    });
    if (!encoded.success) {
      throw createError(
        ErrorCode.CC5001,
        { name: outputPath, reason: encoded.error ?? `Failed to encode ${options.format}` },
        { location: { file: outputPath } },
      );
    }
  });
  const fileSize = (await stat(outputPath).catch(() => null))?.size ?? 0;
  return { outputPath, fileSize, duration };
}
