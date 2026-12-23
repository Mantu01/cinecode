import { Canvas, loadImage } from "@napi-rs/canvas";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { writeFileAtomic } from "../shared/atomic-fs.js";
import type { Composition } from "../core/types/index.js";
import { compositionTotalFrames } from "../core/time/index.js";

export interface FrameScore {
  readonly score: number;
  readonly sharpness: number;
  readonly contrast: number;
  readonly exposure: number;
  readonly colorVariety: number;
  readonly motion: number;
}

export interface ThumbnailCandidate {
  readonly frame: number;
  readonly buffer: Buffer;
  readonly score: FrameScore;
}

export interface ThumbnailSelection extends ThumbnailCandidate {
  readonly candidates: readonly { readonly frame: number; readonly score: number }[];
}

export type ThumbnailFormat = "png" | "jpg" | "webp";

export interface ThumbnailSize {
  readonly label: string;
  readonly width: number;
  readonly height: number;
}

export interface ThumbnailOptions {
  readonly outputDir?: string;
  readonly formats?: readonly ThumbnailFormat[];
  readonly sizes?: readonly ThumbnailSize[];
  readonly frame?: number;
  readonly seed?: number;
  readonly sampleCount?: number;
  readonly excludeEdges?: boolean;
  readonly preferMidpoint?: boolean;
  readonly frameIndices?: readonly number[];
  readonly renderFrame?: (composition: Composition, frame: number, seed: number) => Promise<Buffer>;
}

export interface ThumbnailResult {
  readonly selection: ThumbnailSelection;
  readonly files: readonly { readonly path: string; readonly format: ThumbnailFormat; readonly width: number; readonly height: number }[];
}

export const DEFAULT_THUMBNAIL_SIZES: readonly ThumbnailSize[] = [
  { label: "full", width: 0, height: 0 },
  { label: "hd", width: 1920, height: 1080 },
  { label: "social", width: 1280, height: 720 },
];

const ANALYSIS_WIDTH = 320;

interface Metrics {
  readonly luminance: Float32Array;
  readonly width: number;
  readonly height: number;
}

async function analyzeFrame(frame: Buffer): Promise<Metrics> {
  const image = await loadImage(frame);
  const scale = Math.min(1, ANALYSIS_WIDTH / image.width);
  const width = Math.max(2, Math.round(image.width * scale));
  const height = Math.max(2, Math.round(image.height * scale));
  const canvas = new Canvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  const luminance = new Float32Array(width * height);
  for (let i = 0; i < luminance.length; i += 1) {
    luminance[i] = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
  }
  return { luminance, width, height };
}

function laplacianVariance(metrics: Metrics): number {
  const { luminance, width, height } = metrics;
  let sum = 0;
  let sumSquares = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x;
      const value = -4 * luminance[index]! + luminance[index - 1]! + luminance[index + 1]! + luminance[index - width]! + luminance[index + width]!;
      sum += value;
      sumSquares += value * value;
      count += 1;
    }
  }
  if (count === 0) return 0;
  const mean = sum / count;
  return sumSquares / count - mean * mean;
}

function contrastStdDev(metrics: Metrics): number {
  const values = metrics.luminance;
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  const variance = values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function colorVariety(metrics: Metrics): number {
  const { luminance, width } = metrics;
  const buckets = new Set<number>();
  for (let i = 0; i < luminance.length; i += 4) {
    const sample = luminance[Math.floor(i / width) * width + (i % width)] ?? 0;
    buckets.add(Math.min(15, Math.floor((sample / 255) * 16)));
  }
  return buckets.size / 16;
}

export async function scoreFrame(frame: Buffer, previous?: Buffer): Promise<FrameScore> {
  const metrics = await analyzeFrame(frame);
  const sharpness = Math.min(1, Math.sqrt(Math.max(0, laplacianVariance(metrics))) / 40);
  const contrast = Math.min(1, contrastStdDev(metrics) / 80);
  const mean = metrics.luminance.reduce((total, value) => total + value, 0) / metrics.luminance.length;
  const exposure = Math.max(0, 1 - Math.abs(mean - 128) / 128);
  const variety = colorVariety(metrics);

  let motion = 0;
  if (previous) {
    const other = await analyzeFrame(previous);
    const length = Math.min(metrics.luminance.length, other.luminance.length);
    let difference = 0;
    for (let i = 0; i < length; i += 1) {
      difference += Math.abs(metrics.luminance[i]! - other.luminance[i]!);
    }
    motion = Math.min(1, difference / length / 40);
  }
  const motionPenalty = previous ? Math.max(0, 1 - Math.abs(motion - 0.25)) : 1;
  const score = Math.max(0, Math.min(1, 0.3 * sharpness + 0.25 * contrast + 0.2 * exposure + 0.15 * variety + 0.1 * motionPenalty));
  return { score, sharpness, contrast, exposure, colorVariety: variety, motion };
}

function selectFrames(total: number, options: ThumbnailOptions): number[] {
  if (options.frameIndices?.length) {
    return [...new Set(options.frameIndices)].filter((frame) => frame >= 0 && frame < total).sort((a, b) => a - b);
  }
  const count = Math.max(1, options.sampleCount ?? 10);
  const start = options.excludeEdges === false ? 0 : Math.floor(total * 0.05);
  const end = options.excludeEdges === false ? total - 1 : Math.ceil(total * 0.95) - 1;
  const span = Math.max(0, end - start);
  const frames: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const ratio = count === 1 ? 0.5 : index / (count - 1);
    const biased = options.preferMidpoint ? 0.5 + (ratio - 0.5) * 0.6 : ratio;
    frames.push(Math.round(start + biased * span));
  }
  return [...new Set(frames.map((frame) => Math.max(0, Math.min(total - 1, frame))))];
}

export async function selectThumbnailFrame(
  composition: Composition,
  options: ThumbnailOptions = {},
): Promise<ThumbnailSelection> {
  const total = Math.max(1, compositionTotalFrames(composition));
  const frames = selectFrames(total, options);
  const seed = options.seed ?? 0;
  const render = options.renderFrame ?? (async (comp, frame, renderSeed) => {
    const { renderFrame } = await import("../renderer/engine.js");
    const result = await renderFrame(comp, frame, renderSeed);
    return result.canvas.encode("png");
  });

  const candidates: ThumbnailCandidate[] = [];
  let previous: Buffer | undefined;
  for (const frame of frames) {
    const buffer = await render(composition, frame, seed);
    const score = await scoreFrame(buffer, previous);
    candidates.push({ frame, buffer, score });
    previous = buffer;
  }

  if (candidates.length === 0) {
    const buffer = await render(composition, 0, seed);
    return { frame: 0, buffer, score: await scoreFrame(buffer), candidates: [] };
  }

  const best = candidates.reduce((winner, candidate) =>
    candidate.score.score > winner.score.score ? candidate : winner,
  );
  return {
    ...best,
    candidates: candidates
      .map((candidate) => ({ frame: candidate.frame, score: candidate.score.score }))
      .sort((left, right) => right.score - left.score),
  };
}

async function encodeVariant(buffer: Buffer, width: number, height: number, format: ThumbnailFormat, quality: number): Promise<Buffer> {
  const image = await loadImage(buffer);
  const targetWidth = width > 0 ? width : image.width;
  const targetHeight = height > 0 ? height : image.height;
  if (targetWidth === image.width && targetHeight === image.height && format === "png") return buffer;
  const canvas = new Canvas(targetWidth, targetHeight);
  canvas.getContext("2d").drawImage(image, 0, 0, targetWidth, targetHeight);
  if (format === "jpg") return canvas.encode("jpeg", quality);
  if (format === "webp") return canvas.encode("webp", quality);
  return canvas.encode("png");
}

export async function generateThumbnail(
  composition: Composition,
  outputPaths: string | readonly string[],
  options: ThumbnailOptions = {},
): Promise<ThumbnailResult> {
  const paths = typeof outputPaths === "string" ? [outputPaths] : outputPaths;
  const formats = options.formats ?? ["png"];
  const sizes = options.sizes ?? DEFAULT_THUMBNAIL_SIZES;
  const selection = await selectThumbnailFrame(composition, {
    ...(options.frame !== undefined ? { frameIndices: [options.frame] } : {}),
    seed: options.seed,
    renderFrame: options.renderFrame,
    sampleCount: options.sampleCount,
    excludeEdges: options.excludeEdges,
    preferMidpoint: options.preferMidpoint,
  });

  const files: { path: string; format: ThumbnailFormat; width: number; height: number }[] = [];
  for (const target of paths) {
    await mkdir(dirname(target), { recursive: true });
    const variant = sizes[0] ?? { label: "full", width: 0, height: 0 };
    for (const format of formats) {
      const buffer = await encodeVariant(selection.buffer, variant.width, variant.height, format, 90);
      const path = formats.length === 1 ? target : target.replace(/(\.[a-z0-9]+)?$/i, `.${format}`);
      await writeFileAtomic(path, buffer);
      files.push({ path, format, width: variant.width || composition.width, height: variant.height || composition.height });
    }
  }

  if (options.outputDir) {
    await mkdir(options.outputDir, { recursive: true });
    for (const size of sizes.slice(1)) {
      for (const format of formats) {
        const buffer = await encodeVariant(selection.buffer, size.width, size.height, format, 88);
        const path = join(options.outputDir, `thumbnail-${size.label}.${format}`);
        await writeFileAtomic(path, buffer);
        files.push({ path, format, width: size.width, height: size.height });
      }
    }
  }

  return { selection, files };
}
