import { stat, mkdir, writeFile, rm, rename } from "node:fs/promises";
import { join } from "node:path";
import { createError, ErrorCode } from "../errors/index.js";
import { encodeGif, encodeApng, type AnimatedGifOptions } from "../formats/animated.js";
import { frameFileName } from "../formats/common.js";
import { emitStill } from "../formats/emit.js";
import { appendPdfPage, PdfDocumentBuilder } from "../formats/pdf.js";
import { encodeStill, rgbaToPng, type StillImageFormat } from "../formats/still.js";
import type { Composition } from "../core/types/index.js";
import type { EncoderResult } from "../formats/index.js";
import type { OutputPlan, RenderFormat } from "../core/output-plan.js";
import { withAtomicOutput } from "../shared/atomic-fs.js";
import { AsyncQueue } from "./ordered-feed.js";

export { rgbaToPng };

export interface FrameSink {
  addFrame(buffer: Buffer, index?: number): Promise<void>;
  finish(): Promise<EncoderResult>;
  cancel?(): Promise<void>;
}

export class DocumentSink implements FrameSink {
  private readonly outputPath: string;
  private readonly width: number;
  private readonly height: number;
  private readonly fps: number;
  private readonly vectorComposition?: Composition;
  private readonly builderPromise: Promise<PdfDocumentBuilder>;
  private readonly overwrite: boolean;
  private readonly maxPages?: number;
  private frameCount = 0;

  constructor(options: {
    outputPath: string;
    width: number;
    height: number;
    fps: number;
    title?: string;
    overwrite: boolean;
    vectorComposition?: Composition;
    maxPages?: number;
  }) {
    this.outputPath = options.outputPath;
    this.width = options.width;
    this.height = options.height;
    this.fps = options.fps;
    this.overwrite = options.overwrite;
    this.vectorComposition = options.vectorComposition;
    this.maxPages = options.maxPages;
    this.builderPromise = PdfDocumentBuilder.create({
      width: options.width,
      height: options.height,
      title: options.title,
    });
  }

  async addFrame(buffer: Buffer, index?: number): Promise<void> {
    if (this.maxPages !== undefined && this.frameCount >= this.maxPages) return;
    const builder = await this.builderPromise;
    const frameIdx = index ?? this.frameCount;
    if (this.vectorComposition) {
      await appendPdfPage(builder.document, this.vectorComposition, frameIdx, {
        width: this.width,
        height: this.height,
      });
    } else {
      await builder.addPngFrame(rgbaToPng(buffer, this.width, this.height));
    }
    this.frameCount++;
  }

  async finish(): Promise<EncoderResult> {
    if (this.frameCount === 0) {
      return { success: false, outputPath: this.outputPath, duration: 0, fileSize: 0, error: "No frames supplied" };
    }
    if (!this.overwrite && (await stat(this.outputPath).catch(() => null))) {
      return { success: false, outputPath: this.outputPath, duration: 0, fileSize: 0, error: "Output exists (use overwrite)" };
    }
    const builder = await this.builderPromise;
    const built = await builder.finish();
    await withAtomicOutput(this.outputPath, async (staged) => {
      await writeFile(staged, built.buffer);
    });
    return {
      success: true,
      outputPath: this.outputPath,
      duration: this.frameCount / Math.max(1, this.fps),
      fileSize: built.buffer.length,
    };
  }
}

export class StillSink implements FrameSink {
  private readonly outputPath: string;
  private readonly format: StillImageFormat;
  private readonly width: number;
  private readonly height: number;
  private readonly overwrite: boolean;
  private readonly alpha: boolean;
  private readonly quality?: number;
  private firstFrameBuffer: Buffer | null = null;

  constructor(options: {
    outputPath: string;
    format: StillImageFormat;
    width: number;
    height: number;
    overwrite: boolean;
    alpha?: boolean;
    quality?: number;
  }) {
    this.outputPath = options.outputPath;
    this.format = options.format;
    this.width = options.width;
    this.height = options.height;
    this.overwrite = options.overwrite;
    this.alpha = options.alpha ?? false;
    this.quality = options.quality;
  }

  async addFrame(buffer: Buffer): Promise<void> {
    if (!this.firstFrameBuffer) this.firstFrameBuffer = Buffer.from(buffer);
  }

  async finish(): Promise<EncoderResult> {
    if (!this.firstFrameBuffer) {
      return { success: false, outputPath: this.outputPath, duration: 0, fileSize: 0, error: "No frames supplied" };
    }
    const existing = await stat(this.outputPath).catch(() => null);
    if (existing && !this.overwrite) {
      return { success: false, outputPath: this.outputPath, duration: 0, fileSize: 0, error: "Output exists (use overwrite)" };
    }
    const pngBuf = rgbaToPng(this.firstFrameBuffer, this.width, this.height);
    try {
      const emitted = await emitStill(pngBuf, this.outputPath, this.format, {
        alpha: this.alpha,
        quality: this.quality,
      });
      return { success: true, outputPath: this.outputPath, duration: 0, fileSize: emitted.bytes };
    } catch (error) {
      return {
        success: false,
        outputPath: this.outputPath,
        duration: 0,
        fileSize: 0,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async cancel(): Promise<void> {}
}

export class AnimationSink implements FrameSink {
  private readonly queue = new AsyncQueue<Buffer>(16);
  private readonly encodePromise: Promise<{ success: boolean; outputPath: string; error?: string; frames: number; width: number; height: number; fps?: number }>;
  private readonly fps: number;
  private readonly outputPath: string;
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
    this.fps = options.fps;
    this.outputPath = options.outputPath;
    if (options.format === "gif") {
      this.encodePromise = encodeGif(this.queue, this.outputPath, {
        fps: options.fps,
        overwrite: options.overwrite,
        quality: options.gif?.quality,
        dither: options.gif?.dither,
        maxFrames: options.gif?.maxFrames,
        loops: options.gif?.loops,
        inputFormat: "rgba",
        width: options.width,
        height: options.height,
      });
    } else {
      this.encodePromise = encodeApng(this.queue, this.outputPath, {
        fps: options.fps,
        overwrite: options.overwrite,
        maxFrames: options.gif?.maxFrames,
        inputFormat: "rgba",
        width: options.width,
        height: options.height,
      });
    }
  }

  async addFrame(buffer: Buffer): Promise<void> {
    await this.queue.enqueue(Buffer.from(buffer));
    this.frameCount++;
  }

  async finish(): Promise<EncoderResult> {
    this.queue.close();
    const res = await this.encodePromise;
    if (!res.success) {
      return { success: false, outputPath: this.outputPath, duration: 0, fileSize: 0, error: res.error };
    }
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
  }
}

export class SequenceSink implements FrameSink {
  private readonly outputDir: string;
  private readonly stagedDir: string;
  private readonly pattern: string;
  private readonly frameFormat: "png" | "jpg" | "webp";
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
    this.frameFormat = format === "jpg" ? "jpg" : format === "webp" ? "webp" : "png";
    this.pattern = `frame-%05d.${this.frameFormat}`;
  }

  async addFrame(buffer: Buffer, index?: number): Promise<void> {
    await mkdir(this.stagedDir, { recursive: true });
    const frameIndex = index ?? this.frameCount;
    const framePath = join(this.stagedDir, frameFileName(this.pattern, frameIndex));
    const pngBuf = rgbaToPng(buffer, this.width, this.height);
    if (this.frameFormat === "png") {
      await writeFile(framePath, pngBuf);
      this.totalBytes += pngBuf.length;
    } else {
      const encoded = await encodeStill(pngBuf, framePath, this.frameFormat, { overwrite: true });
      if (!encoded.success) {
        throw createError(ErrorCode.CC4002, {
          details: encoded.error ?? `Sequence ${this.frameFormat} encode failed`,
        }, { location: { file: framePath } });
      }
      this.totalBytes += (await stat(framePath).catch(() => null))?.size ?? 0;
    }
    this.frameCount++;
  }

  async finish(): Promise<EncoderResult> {
    if (this.frameCount === 0) {
      await rm(this.stagedDir, { recursive: true, force: true }).catch(() => undefined);
      return { success: false, outputPath: this.outputDir, duration: 0, fileSize: 0, error: "No frames supplied" };
    }
    const existing = await stat(this.outputDir).catch(() => null);
    if (existing && !this.overwrite) {
      await rm(this.stagedDir, { recursive: true, force: true }).catch(() => undefined);
      return { success: false, outputPath: this.outputDir, duration: 0, fileSize: 0, error: "Frame sequence already exists (use overwrite)" };
    }
    const backupDir = existing ? `${this.outputDir}.bak-${process.pid}-${Date.now()}` : null;
    if (backupDir) await rename(this.outputDir, backupDir);
    try {
      await rename(this.stagedDir, this.outputDir);
      if (backupDir) await rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
    } catch (err) {
      if (backupDir) await rename(backupDir, this.outputDir).catch(() => undefined);
      throw err;
    }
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
  alpha?: boolean;
  gifQuality?: number;
  gifDither?: AnimatedGifOptions["dither"];
  gifMaxFrames?: number;
  stillQuality?: number;
  maxPages?: number;
}): FrameSink | null {
  const { plan, format, outputPath, composition, overwrite } = options;
  if (plan.strategy === "animation") {
    if (format !== "gif" && format !== "apng") {
      throw createError(ErrorCode.CC1008, { format, supported: "gif, apng" });
    }
    return new AnimationSink({
      format,
      outputPath,
      width: composition.width,
      height: composition.height,
      fps: composition.fps,
      overwrite,
      gif: { quality: options.gifQuality, dither: options.gifDither, maxFrames: options.gifMaxFrames },
    });
  }
  if (plan.strategy === "sequence") {
    return new SequenceSink({ outputDir: outputPath, width: composition.width, height: composition.height, fps: composition.fps, overwrite, format });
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
    if (format !== "png" && format !== "jpg" && format !== "webp" && format !== "avif") {
      throw createError(ErrorCode.CC1008, { format, supported: "png, jpg, webp, avif" });
    }
    return new StillSink({
      outputPath,
      format,
      width: composition.width,
      height: composition.height,
      overwrite,
      alpha: options.alpha ?? (plan.defaultAlpha === true),
      quality: options.stillQuality,
    });
  }
  return null;
}
