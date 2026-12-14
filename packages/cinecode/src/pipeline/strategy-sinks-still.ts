import { rename, rm, stat, writeFile } from "node:fs/promises";
import { encodeStillImage, type StillImageFormat } from "../encoder/outputs.js";
import { withAtomicOutput } from "../encoder/output.js";
import { PdfDocumentBuilder, appendHybridPdfPage } from "../pdf/index.js";
import type { Composition } from "../core/types/index.js";
import type { EncoderResult } from "../encoder/index.js";
import { rgbaToPng, type FrameSink } from "./strategy-sinks-common.js";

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
    if (this.maxPages !== undefined && this.frameCount >= this.maxPages) {
      return;
    }
    const builder = await this.builderPromise;
    const frameIdx = index ?? this.frameCount;
    if (this.vectorComposition) {
      await appendHybridPdfPage(builder.document, this.vectorComposition, frameIdx, {
        width: this.width,
        height: this.height,
      });
    } else {
      const pngBuf = rgbaToPng(buffer, this.width, this.height);
      await builder.addPngFrame(pngBuf);
    }
    this.frameCount++;
  }

  async finish(): Promise<EncoderResult> {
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
  private readonly stagedPath: string;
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
    this.stagedPath = `${options.outputPath}.${process.pid}.tmp.${options.format}`;
  }

  async addFrame(buffer: Buffer): Promise<void> {
    if (!this.firstFrameBuffer) {
      this.firstFrameBuffer = buffer;
    }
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
    const result = await encodeStillImage(pngBuf, this.stagedPath, this.format, {
      overwrite: true,
      alpha: this.alpha,
      quality: this.quality,
    });
    if (!result.success) {
      await rm(this.stagedPath, { force: true }).catch(() => undefined);
      return { success: false, outputPath: this.outputPath, duration: 0, fileSize: 0, error: result.error };
    }
    if (existing) await rm(this.outputPath, { force: true });
    await rename(this.stagedPath, this.outputPath);
    const fileSize = (await stat(this.outputPath).catch(() => null))?.size ?? 0;
    return {
      success: true,
      outputPath: this.outputPath,
      duration: 0,
      fileSize,
    };
  }

  async cancel(): Promise<void> {
    await rm(this.stagedPath, { force: true }).catch(() => undefined);
  }
}
