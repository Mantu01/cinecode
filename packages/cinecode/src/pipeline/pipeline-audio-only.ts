import { stat, writeFile } from "node:fs/promises";
import { withAtomicOutput } from "../encoder/output.js";
import { encodeAudioFile, type PcmBitDepth } from "../audio/encode.js";
import { encodeWavBuffer } from "../audio/muxer.js";
import type { AudioBuffer } from "../audio/types.js";
import { createError, ErrorCode } from "../errors/index.js";
import { createMediaCache } from "../media/cache.js";
import { compositionConversion } from "../core/time/index.js";
import type { Composition } from "../core/types/index.js";
import type { PluginRegistry } from "../plugin/registry.js";
import type { RecoveryPolicy } from "./recovery.js";
import type { ProgressReporter } from "./progress.js";
import { processPipelineAudio } from "./pipeline-audio.js";
import type { RenderResult } from "./pipeline-types.js";

export type AudioOnlyFormat = "wav" | "mp3" | "flac";

export interface AudioBufferExportOptions {
  readonly format: AudioOnlyFormat;
  readonly overwrite?: boolean;
  readonly bitDepth?: PcmBitDepth;
  readonly bitrateKbps?: number;
}

export interface AudioBufferExportResult {
  readonly outputPath: string;
  readonly fileSize: number;
  readonly duration: number;
}

export interface AudioOnlyRenderOptions {
  readonly composition: Composition;
  readonly processedComposition?: Composition;
  readonly format: AudioOnlyFormat;
  readonly outputPath: string;
  readonly cacheDir: string;
  readonly totalFrames: number;
  readonly overwrite?: boolean;
  readonly allowSilentAudio?: boolean;
  readonly recovery?: RecoveryPolicy;
  readonly pcmBitDepth?: PcmBitDepth;
  readonly audioBitrateKbps?: number;
  readonly registry: PluginRegistry;
  readonly reporter: ProgressReporter;
  readonly renderConversion?: ReturnType<typeof compositionConversion>;
  readonly mediaCache?: ReturnType<typeof createMediaCache>;
  readonly startedAtMs?: number;
  readonly deterministic?: boolean;
}

/** Encode an already-rendered AudioBuffer atomically to WAV, MP3, or FLAC without video stages. */
export async function exportAudioBufferToFile(
  audioBuffer: AudioBuffer,
  outputPath: string,
  options: AudioBufferExportOptions,
): Promise<AudioBufferExportResult> {
  if (!options.overwrite) {
    const existing = await stat(outputPath).catch(() => null);
    if (existing) {
      throw createError(
        ErrorCode.CC4002,
        { details: `Output file already exists: ${outputPath}` },
        { location: { file: outputPath }, fixHint: "Pass --overwrite to replace existing file." },
      );
    }
  }

  const duration = audioBuffer.sampleRate > 0 ? audioBuffer.length / audioBuffer.sampleRate : 0;
  if (options.format === "wav") {
    const wav = encodeWavBuffer(audioBuffer, options.bitDepth ?? 16);
    await withAtomicOutput(outputPath, async (staged) => {
      await writeFile(staged, wav);
    });
    return { outputPath, fileSize: wav.byteLength, duration };
  }

  const bitDepth: PcmBitDepth = options.bitDepth === 24 ? 24 : 16;
  const bitrate = `${options.bitrateKbps ?? 192}k`;
  await withAtomicOutput(outputPath, async (staged) => {
    const encoded = await encodeAudioFile(audioBuffer, staged, {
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

/** Execute standalone audio preparation, mixing, loudness normalization, and file emission. */
export async function renderAudioOnly(options: AudioOnlyRenderOptions): Promise<RenderResult> {
  const startTime = options.startedAtMs ?? Date.now();
  const processed = options.processedComposition ?? options.composition;
  const conversion = options.renderConversion ?? compositionConversion(options.composition);
  let mediaCache = options.mediaCache;
  if (!mediaCache) {
    mediaCache = createMediaCache(`${options.cacheDir}/media`);
    await mediaCache.initialize();
  }

  options.reporter.setStage("mixing-audio");
  const { mixResult, duration, audioStats } = await processPipelineAudio({
    composition: options.composition,
    processedComposition: processed,
    totalFrames: options.totalFrames,
    renderConversion: conversion,
    mediaCache,
    cacheDir: options.cacheDir,
    outputPath: options.outputPath,
    recovery: options.recovery,
    allowSilentAudio: options.allowSilentAudio,
    forceAudio: false,
    muxPlan: null,
    registry: options.registry,
    reporter: options.reporter,
    deterministic: options.deterministic,
  });

  options.reporter.setStage("encoding");
  const written = await exportAudioBufferToFile(mixResult.buffer, options.outputPath, {
    format: options.format,
    overwrite: options.overwrite,
    bitDepth: options.pcmBitDepth,
    bitrateKbps: options.audioBitrateKbps,
  });

  const elapsed = Date.now() - startTime;
  options.reporter.reportDone(options.outputPath, written.duration, written.fileSize, 0);
  await options.registry.runHook("afterRender", {
    composition: processed,
    outputPath: options.outputPath,
    totalFrames: 0,
    durationMs: elapsed,
  });

  return {
    outputPath: options.outputPath,
    duration,
    fileSize: written.fileSize,
    timeTaken: elapsed,
    cacheReuse: 0,
    totalFrames: 0,
    frames: 0,
    failedFrames: 0,
    audioStats,
  };
}
