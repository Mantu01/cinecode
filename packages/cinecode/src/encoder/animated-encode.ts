import { Canvas, loadImage } from "@napi-rs/canvas";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { GifDitherMode } from "../core/output-plan.js";
import { createScopedTempDir } from "../pipeline/temp-dir.js";
import { pipeRawAnimatedGif, pipeRawAnimatedPng } from "./animated-pipe.js";
import { frameStream, pngSize, runFfmpeg, writeFramesToDir, type FfmpegResult, type FrameSource } from "./output-common.js";

export interface AnimatedPngOptions {
  readonly fps?: number;
  readonly overwrite?: boolean;
  readonly plays?: number;
  readonly maxFrames?: number;
  readonly cacheDir?: string;
  readonly tempRoot?: string;
  readonly jobId?: string;
  readonly inputFormat?: "png" | "rgba";
  readonly width?: number;
  readonly height?: number;
}

export interface AnimatedPngResult extends FfmpegResult {
  readonly frames: number;
  readonly width: number;
  readonly height: number;
}

/** Encode frames as an APNG via raw pipe or project-scoped temporary frame directory. */
export async function encodeAnimatedPng(
  frames: FrameSource,
  outputPath: string,
  options: AnimatedPngOptions = {},
): Promise<AnimatedPngResult> {
  const { fps = 30, overwrite = false, plays = 0, maxFrames } = options;
  if (options.inputFormat === "rgba" && options.width && options.height) {
    return pipeRawAnimatedPng(frames, outputPath, {
      width: options.width,
      height: options.height,
      fps,
      overwrite,
      plays,
      maxFrames,
    });
  }
  const scoped = await createScopedTempDir({
    cacheDir: options.cacheDir ?? options.tempRoot,
    prefix: "apng",
    jobId: options.jobId,
  });
  try {
    const written = await writeFramesToDir(frames, scoped.path, { maxFrames });
    if (written.count === 0) {
      return { success: false, outputPath, error: "No frames supplied", frames: 0, width: 0, height: 0 };
    }
    const result = await runFfmpeg([
      "-v", "error",
      ...(overwrite ? ["-y"] : ["-n"]),
      "-framerate", String(fps),
      "-start_number", "0",
      "-i", join(scoped.path, written.pattern),
      "-c:v", "apng",
      "-pix_fmt", "rgba",
      "-f", "apng",
      "-plays", String(Math.max(0, Math.round(plays))),
      outputPath,
    ]);
    return { ...result, frames: written.count, width: written.width, height: written.height };
  } finally {
    await scoped.cleanup();
  }
}

export interface AnimatedGifOptions {
  readonly fps?: number;
  readonly overwrite?: boolean;
  readonly maxWidth?: number;
  /** Palette quality 1-8 (higher = more colors, larger file). */
  readonly quality?: number;
  /** Dithering algorithm: floyd-steinberg, sierra-2, atkinson, or none. */
  readonly dither?: GifDitherMode;
  /** Number of loop iterations; 0 = infinite. */
  readonly loops?: number;
  readonly maxFrames?: number;
  readonly cacheDir?: string;
  readonly tempRoot?: string;
  readonly jobId?: string;
  readonly inputFormat?: "png" | "rgba";
  readonly width?: number;
  readonly height?: number;
}

export interface AnimatedGifResult extends FfmpegResult {
  readonly frames: number;
  readonly width: number;
  readonly height: number;
  readonly fileSize: number;
}

const FFMPEG_DITHER: Readonly<Record<NonNullable<AnimatedGifOptions["dither"]>, string>> = {
  "floyd-steinberg": "floyd_steinberg",
  "sierra-2": "sierra2",
  atkinson: "atkinson",
  none: "none",
};

/** Encodes animated GIF via single-pass raw pipe or two-pass PNG pipeline. */
export async function encodeAnimatedGif(
  frames: FrameSource,
  outputPath: string,
  options: AnimatedGifOptions = {},
): Promise<AnimatedGifResult> {
  const {
    fps = 12,
    overwrite = false,
    maxWidth,
    quality = 8,
    dither = "floyd-steinberg",
    loops = 0,
    maxFrames,
  } = options;
  if (options.inputFormat === "rgba" && options.width && options.height) {
    return pipeRawAnimatedGif(frames, outputPath, {
      width: options.width,
      height: options.height,
      fps,
      overwrite,
      maxWidth,
      quality,
      dither,
      loops,
      maxFrames,
    });
  }
  const scoped = await createScopedTempDir({
    cacheDir: options.cacheDir ?? options.tempRoot,
    prefix: "gif",
    jobId: options.jobId,
  });
  try {
    const written = await writeFramesToDir(frames, scoped.path, { maxFrames });
    if (written.count === 0) {
      return { success: false, outputPath, error: "No frames supplied", frames: 0, width: 0, height: 0, fileSize: 0 };
    }
    const maxColors = Math.max(16, Math.min(256, Math.round((256 * quality) / 8)));
    const chain = [`fps=${fps}`, ...(maxWidth ? [`scale=${maxWidth}:-1:flags=lanczos`] : [])].join(",");
    const palettePath = join(scoped.path, "palette.png");
    const source = join(scoped.path, written.pattern);

    const palettePass = await runFfmpeg([
      "-v", "error", "-y",
      "-framerate", String(fps),
      "-start_number", "0",
      "-i", source,
      "-vf", `${chain},palettegen=max_colors=${maxColors}:stats_mode=diff`,
      palettePath,
    ]);
    if (!palettePass.success) {
      return {
        success: false,
        outputPath,
        error: `Palette generation failed: ${palettePass.error}`,
        frames: written.count,
        width: written.width,
        height: written.height,
        fileSize: 0,
      };
    }

    const encoded = await runFfmpeg([
      "-v", "error",
      ...(overwrite ? ["-y"] : ["-n"]),
      "-framerate", String(fps),
      "-start_number", "0",
      "-i", source,
      "-i", palettePath,
      "-lavfi", `[0:v]${chain}[x];[x][1:v]paletteuse=dither=${FFMPEG_DITHER[dither]}:diff_mode=rectangle`,
      "-loop", String(Math.max(0, Math.round(loops))),
      outputPath,
    ]);
    const fileSize = (await stat(outputPath).catch(() => null))?.size ?? 0;
    return { ...encoded, frames: written.count, width: written.width, height: written.height, fileSize };
  } finally {
    await scoped.cleanup();
  }
}

export interface SpriteSheetOptions {
  readonly columns?: number;
  readonly padding?: number;
  readonly background?: string;
  readonly overwrite?: boolean;
  /** Total frame count, needed to size the grid before frames arrive. */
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

/** Compose rendered PNG frames into a sprite sheet atlas PNG plus JSON metadata sidecar. */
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
  await writeFile(outputPngPath, canvas.toBuffer("image/png"));
  await writeFile(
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
