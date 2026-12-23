import { Canvas, loadImage } from "@napi-rs/canvas";
import { mkdir, readdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { execFfmpeg } from "../binary/ffmpeg.js";
import { createError, ErrorCode } from "../errors/index.js";
import { writeFileAtomic } from "../shared/atomic-fs.js";

export interface FfmpegResult {
  readonly success: boolean;
  readonly outputPath: string;
  readonly error?: string;
}

export type FrameSource = AsyncIterable<Buffer> | readonly Buffer[];

export interface WrittenFrames {
  readonly count: number;
  readonly width: number;
  readonly height: number;
  readonly directory: string;
  readonly pattern: string;
}

export async function* frameStream(source: FrameSource): AsyncGenerator<Buffer> {
  if (Symbol.asyncIterator in (source as object)) {
    for await (const frame of source as AsyncIterable<Buffer>) yield frame;
    return;
  }
  for (const frame of source as readonly Buffer[]) yield frame;
}

export function isPngBuffer(buffer: Buffer): boolean {
  return buffer.length > 8 && buffer.readUInt32BE(0) === 0x89504e47;
}

export function pngSize(buffer: Buffer): { width: number; height: number } {
  if (buffer.length < 24 || !isPngBuffer(buffer)) {
    throw createError(ErrorCode.CC4002, { details: "frame sequence expects PNG frames from the renderer" });
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

export function frameFileName(pattern: string, index: number): string {
  return pattern.replace(/%0?(\d*)d/, (_match, pad: string) =>
    String(index).padStart(pad === "" ? 1 : Number(pad), "0"),
  );
}

export async function writeFrames(
  frames: FrameSource,
  directory: string,
  options: { readonly pattern?: string; readonly maxFrames?: number } = {},
): Promise<WrittenFrames> {
  const pattern = options.pattern ?? "frame-%05d.png";
  let count = 0;
  let width = 0;
  let height = 0;
  for await (const frame of frameStream(frames)) {
    if (options.maxFrames !== undefined && count >= options.maxFrames) break;
    if (count === 0) ({ width, height } = pngSize(frame));
    await writeFileAtomic(join(directory, frameFileName(pattern, count)), frame);
    count += 1;
  }
  return { count, width, height, directory, pattern };
}

export async function runFfmpeg(args: readonly string[], stdinData?: Buffer): Promise<FfmpegResult> {
  const outputPath = args[args.length - 1] ?? "";
  const res = await execFfmpeg(args, { stdin: stdinData });
  if (res.error) return { success: false, outputPath, error: `Failed to spawn ffmpeg: ${res.error.message}` };
  if (res.code !== 0) return { success: false, outputPath, error: `ffmpeg failed: ${res.stderr}` };
  return { success: true, outputPath };
}

export interface FrameSequenceOptions {
  readonly overwrite?: boolean;
  readonly pattern?: string;
  readonly maxFrames?: number;
}

export interface FrameSequenceResult extends FfmpegResult {
  readonly frames: number;
  readonly width: number;
  readonly height: number;
  readonly directory: string;
  readonly pattern: string;
}

export async function writeFrameSequence(
  frames: FrameSource,
  outputDir: string,
  options: FrameSequenceOptions = {},
): Promise<FrameSequenceResult> {
  const { overwrite = false, pattern = "frame-%05d.png", maxFrames } = options;
  await mkdir(outputDir, { recursive: true });
  const outputPath = join(outputDir, pattern);
  const existing = await stat(join(outputDir, frameFileName(pattern, 0))).catch(() => null);
  if (existing && !overwrite) {
    return {
      success: false,
      outputPath,
      error: "Frame sequence already exists (use overwrite)",
      frames: 0,
      width: 0,
      height: 0,
      directory: outputDir,
      pattern,
    };
  }
  const written = await writeFrames(frames, outputDir, { pattern, maxFrames });
  if (written.count === 0) {
    return {
      success: false,
      outputPath,
      error: "No frames supplied",
      frames: 0,
      width: 0,
      height: 0,
      directory: outputDir,
      pattern,
    };
  }
  return {
    success: true,
    outputPath,
    frames: written.count,
    width: written.width,
    height: written.height,
    directory: outputDir,
    pattern,
  };
}

export async function verifyFrameSequence(directory: string, expectedCount: number): Promise<void> {
  const entries = await readdir(directory);
  const frameFiles = entries
    .filter((entry) => /^(?:frame[-_.]?|image[-_.]?)(\d+)\.(?:png|jpg|jpeg|webp)$/i.test(entry))
    .map((entry) => ({
      name: entry,
      index: Number(entry.match(/(\d+)(?=\.[^.]+$)/)?.[1] ?? -1),
    }))
    .filter((entry) => entry.index >= 0)
    .sort((left, right) => left.index - right.index);
  if (frameFiles.length !== expectedCount) {
    throw createError(ErrorCode.CC4010, { frame: frameFiles.length, reason: `Sequence frame count: expected ${expectedCount}, observed ${frameFiles.length}` });
  }
  for (let index = 0; index < frameFiles.length; index += 1) {
    if (frameFiles[index]?.index !== index) {
      throw createError(ErrorCode.CC4010, { frame: index, reason: `Sequence gap: expected frame ${index}, observed ${frameFiles[index]?.index ?? "missing"}` });
    }
  }
}

export interface SpriteSheetOptions {
  readonly columns?: number;
  readonly padding?: number;
  readonly background?: string;
  readonly overwrite?: boolean;
  readonly frameCount?: number;
  readonly maxFrames?: number;
}

export interface SpriteSheetResult extends FfmpegResult {
  readonly columns: number;
  readonly rows: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly frames: number;
  readonly width: number;
  readonly height: number;
  readonly metadataPath: string;
}

export async function writeSpriteSheet(
  frames: FrameSource,
  outputPngPath: string,
  options: SpriteSheetOptions = {},
): Promise<SpriteSheetResult> {
  const { padding = 0, background = "#00000000", overwrite = false, frameCount, maxFrames } = options;
  const metadataPath = outputPngPath.replace(/\.[^.]+$/, "") + ".json";
  const empty = (error: string): SpriteSheetResult => ({
    success: false,
    outputPath: outputPngPath,
    error,
    columns: 0,
    rows: 0,
    cellWidth: 0,
    cellHeight: 0,
    frames: 0,
    width: 0,
    height: 0,
    metadataPath,
  });

  const total = frameCount ?? (Array.isArray(frames) ? frames.length : undefined);
  if (total === undefined && options.columns === undefined) {
    return empty("Sprite sheets from a frame stream need frameCount or columns");
  }
  const planned = Math.min(maxFrames ?? total ?? Infinity, total ?? Infinity);
  const columns = options.columns && options.columns > 0 ? Math.min(options.columns, planned) : Math.ceil(Math.sqrt(planned || 1));
  const rows = Math.max(1, Math.ceil((planned || 1) / columns));

  if (!overwrite) {
    try {
      await stat(outputPngPath);
      return empty("File exists (use overwrite)");
    } catch {
      // Note: no existing sheet
    }
  }

  let cellWidth = 0;
  let cellHeight = 0;
  let canvas: Canvas | null = null;
  let ctx: ReturnType<Canvas["getContext"]> | null = null;
  const rects: { index: number; x: number; y: number; w: number; h: number }[] = [];

  for await (const frame of frameStream(frames)) {
    if (maxFrames !== undefined && rects.length >= maxFrames) break;
    if (rects.length >= planned) break;
    if (!canvas) {
      ({ width: cellWidth, height: cellHeight } = pngSize(frame));
      const width = columns * cellWidth + (columns - 1) * padding;
      const height = rows * cellHeight + (rows - 1) * padding;
      canvas = new Canvas(width, height);
      ctx = canvas.getContext("2d");
      if (background !== "#00000000") {
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, width, height);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    }
    const image = await loadImage(frame);
    const index = rects.length;
    const x = (index % columns) * (cellWidth + padding);
    const y = Math.floor(index / columns) * (cellHeight + padding);
    ctx!.drawImage(image, x, y, image.width, image.height);
    rects.push({ index, x, y, w: image.width, h: image.height });
  }

  if (!canvas || rects.length === 0) return empty("No frames supplied");

  await mkdir(dirname(outputPngPath), { recursive: true });
  const width = columns * cellWidth + (columns - 1) * padding;
  const height = rows * cellHeight + (rows - 1) * padding;
  await writeFileAtomic(outputPngPath, canvas.toBuffer("image/png"));
  await writeFileAtomic(
    metadataPath,
    `${JSON.stringify({ width, height, columns, rows, cellWidth, cellHeight, frames: rects }, null, 2)}\n`,
    "utf8",
  );

  return {
    success: true,
    outputPath: outputPngPath,
    columns,
    rows,
    cellWidth,
    cellHeight,
    frames: rects.length,
    width,
    height,
    metadataPath,
  };
}
