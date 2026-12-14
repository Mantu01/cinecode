import { stat, mkdir, writeFile, rm, rename } from "node:fs/promises";
import { join } from "node:path";
import {
  encodeAnimatedGif,
  encodeAnimatedPng,
  frameFileName,
  type AnimatedGifOptions,
} from "../encoder/outputs.js";
import type { Composition } from "../core/types/index.js";
import type { EncoderResult } from "../encoder/index.js";
import type { OutputPlan, RenderFormat } from "../core/output-plan.js";
import { AsyncQueue, rgbaToPng, type FrameSink } from "./strategy-sinks-common.js";
import { DocumentSink, StillSink } from "./strategy-sinks-still.js";
export { AsyncQueue, rgbaToPng, type FrameSink } from "./strategy-sinks-common.js";
export { DocumentSink, StillSink };

export class AnimationSink implements FrameSink {
  private readonly queue = new AsyncQueue<Buffer>();
  private readonly encodePromise: Promise<{ success: boolean; outputPath: string; error?: string; frames: number; width: number; height: number; fps?: number }>;
  private readonly width: number;
  private readonly height: number;
  private readonly fps: number;
  private readonly outputPath: string;
  private readonly stagedPath: string;
  private readonly overwrite: boolean;
  private frameCount = 0;

  constructor(options: {
    format: "gif" | "apng";
    outputPath: string;
    width: number;
    height: number;
    fps: number;
    overwrite: boolean;
    gif?: Pick<AnimatedGifOptions, "quality" | "dither" | "maxFrames" | "loops">;
  }) {
    this.width = options.width;
    this.height = options.height;
    this.fps = options.fps;
    this.outputPath = options.outputPath;
    this.overwrite = options.overwrite;
    const extension = options.outputPath.match(/\.[a-z0-9]+$/i)?.[0] ?? "";
    this.stagedPath = `${options.outputPath}.${process.pid}.tmp${extension}`;
    if (options.format === "gif") {
      this.encodePromise = encodeAnimatedGif(this.queue, this.stagedPath, {
        fps: options.fps,
        overwrite: true,
        quality: options.gif?.quality,
        dither: options.gif?.dither,
        maxFrames: options.gif?.maxFrames,
        loops: options.gif?.loops,
        inputFormat: "rgba",
        width: this.width,
        height: this.height,
      });
    } else {
      this.encodePromise = encodeAnimatedPng(this.queue, this.stagedPath, {
        fps: options.fps,
        overwrite: true,
        maxFrames: options.gif?.maxFrames,
        inputFormat: "rgba",
        width: this.width,
        height: this.height,
      });
    }
  }

  async addFrame(buffer: Buffer): Promise<void> {
    this.queue.push(Buffer.from(buffer));
    this.frameCount++;
  }

  async finish(): Promise<EncoderResult> {
    this.queue.close();
    const res = await this.encodePromise;
    if (!res.success) {
      await rm(this.stagedPath, { force: true }).catch(() => undefined);
      return { success: false, outputPath: this.outputPath, duration: 0, fileSize: 0, error: res.error };
    }
    const existing = await stat(this.outputPath).catch(() => null);
    if (existing && !this.overwrite) {
      await rm(this.stagedPath, { force: true }).catch(() => undefined);
      return { success: false, outputPath: this.outputPath, duration: 0, fileSize: 0, error: "Output exists (use overwrite)" };
    }
    if (existing) await rm(this.outputPath, { force: true });
    await rename(this.stagedPath, this.outputPath);
    const fileSize = (await stat(this.outputPath).catch(() => null))?.size ?? 0;
    return {
      success: true,
      outputPath: this.outputPath,
      duration: this.frameCount / Math.max(1, this.fps),
      fileSize,
    };
  }

  async cancel(): Promise<void> {
    this.queue.close();
    await this.encodePromise.catch(() => undefined);
    await rm(this.stagedPath, { force: true }).catch(() => undefined);
  }
}

export class SequenceSink implements FrameSink {
  private readonly outputDir: string;
  private readonly stagedDir: string;
  private readonly pattern: string;
  private readonly width: number;
  private readonly height: number;
  private readonly fps: number;
  private readonly overwrite: boolean;
  private frameCount = 0;
  private totalBytes = 0;

  constructor(options: {
    outputDir: string;
    width: number;
    height: number;
    fps: number;
    overwrite: boolean;
    format?: string;
  }) {
    this.outputDir = options.outputDir;
    this.stagedDir = `${options.outputDir}.${process.pid}.tmp`;
    this.width = options.width;
    this.height = options.height;
    this.fps = options.fps;
    this.overwrite = options.overwrite;
    const format = options.format ?? "png";
    const ext = format === "jpg" ? "jpg" : format === "webp" ? "webp" : "png";
    this.pattern = `frame-%05d.${ext}`;
  }

  async addFrame(buffer: Buffer, index?: number): Promise<void> {
    await mkdir(this.stagedDir, { recursive: true });
    const frameIndex = index ?? this.frameCount;
    const filename = frameFileName(this.pattern, frameIndex);
    const pngBuf = rgbaToPng(buffer, this.width, this.height);
    await writeFile(join(this.stagedDir, filename), pngBuf);
    this.frameCount++;
    this.totalBytes += pngBuf.length;
  }

  async finish(): Promise<EncoderResult> {
    const existing = await stat(this.outputDir).catch(() => null);
    if (existing && !this.overwrite) {
      await rm(this.stagedDir, { recursive: true, force: true }).catch(() => undefined);
      return { success: false, outputPath: this.outputDir, duration: 0, fileSize: 0, error: "Frame sequence already exists (use overwrite)" };
    }
    if (existing) await rm(this.outputDir, { recursive: true, force: true });
    await rename(this.stagedDir, this.outputDir);
    return {
      success: true,
      outputPath: this.outputDir,
      duration: this.frameCount / Math.max(1, this.fps),
      fileSize: this.totalBytes,
    };
  }

  async cancel(): Promise<void> {
    await rm(this.stagedDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export function createStrategySink(options: {
  plan: OutputPlan;
  format: RenderFormat;
  outputPath: string;
  composition: Composition;
  overwrite: boolean;
  gifQuality?: number;
  gifDither?: AnimatedGifOptions["dither"];
  gifMaxFrames?: number;
  stillQuality?: number;
  maxPages?: number;
}): FrameSink | null {
  const { plan, format, outputPath, composition, overwrite } = options;
  if (plan.strategy === "animation") {
    return new AnimationSink({
      format: format === "apng" ? "apng" : "gif",
      outputPath,
      width: composition.width,
      height: composition.height,
      fps: composition.fps,
      overwrite,
      gif: {
        quality: options.gifQuality,
        dither: options.gifDither,
        maxFrames: options.gifMaxFrames,
      },
    });
  }
  if (plan.strategy === "sequence") {
    return new SequenceSink({
      outputDir: outputPath,
      width: composition.width,
      height: composition.height,
      fps: composition.fps,
      overwrite,
      format,
    });
  }
  if (plan.strategy === "document") {
    return new DocumentSink({
      outputPath,
      width: composition.width,
      height: composition.height,
      fps: composition.fps,
      title: composition.name,
      overwrite,
      vectorComposition: composition,
      maxPages: options.maxPages,
    });
  }
  if (plan.strategy === "still") {
    return new StillSink({
      outputPath,
      format: format === "jpg" || format === "webp" || format === "avif" ? format : "png",
      width: composition.width,
      height: composition.height,
      overwrite,
      alpha: plan.alpha,
      quality: options.stillQuality,
    });
  }
  return null;
}
