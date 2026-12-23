import { createError, ErrorCode } from "../errors/index.js";

/**
 * Single source of truth for all Cinecode configuration and runtime defaults.
 * Covers: project roots & entry, video geometry & fps, image defaults,
 * render defaults, audio defaults, dev host/port/hmr, and binary paths.
 */

export const DEFAULT_THEME_PATH = "./cinecode.theme.ts";

export const DEFAULT_PROJECT = {
  entry: "./main.ts",
  sourceDir: "./src",
  mediaDir: "./media",
  outputDir: "./output",
  cacheDir: ".cinecode/cache",
} as const;

export const DEFAULT_VIDEO = {
  width: 1920,
  height: 1080,
  fps: 30,
  background: "#000000",
  lang: "en",
} as const;

export const DEFAULT_IMAGES = {
  defaultFormat: "png" as const,
  quality: 90,
  scaleFactor: 1,
} as const;

export const DEFAULT_DEV = {
  port: 3000,
  host: "127.0.0.1", // Loopback everywhere
  open: false,
  hmr: true,
} as const;

export const DEFAULT_AUDIO = {
  sampleRate: 48000,
  channels: 2 as const,
  masterVolume: 1,
  dither: true,
  loudness: "off" as const,
} as const;

export const DEFAULT_COLOR_MANAGEMENT = {
  enabled: false,
  workingColorSpace: "srgb" as const,
  outputColorSpace: "srgb" as const,
} as const;

export const DEFAULT_CHUNK_SIZE = 50;
export const DEFAULT_MEMORY_BUDGET = "1GB";

export function parseMemoryBudgetMb(value: unknown): number {
  if (typeof value === "number") {
    if (Number.isNaN(value) || !Number.isFinite(value) || value <= 0) {
      throw createError(ErrorCode.CC1003, { key: "render.memoryBudget", path: String(value), reason: `Invalid memory budget: ${value}` });
    }
    return value > 100000 ? Math.round(value / (1024 * 1024)) : Math.round(value);
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    throw createError(ErrorCode.CC1003, { key: "render.memoryBudget", path: String(value), reason: `Invalid memory budget: ${String(value)}` });
  }
  const str = value.trim().toUpperCase();
  const match = /^(\d+(?:\.\d+)?)\s*(B|KB|K|MB|M|GB|G|TB|T|GIB|MIB|KIB)?$/.exec(str);
  if (!match) {
    throw createError(ErrorCode.CC1003, { key: "render.memoryBudget", path: value, reason: `Invalid memory budget: ${value}` });
  }
  const amount = Number(match[1]);
  const unit = match[2] ?? "MB";
  let bytes: number;
  switch (unit) {
    case "B":
      bytes = amount;
      break;
    case "KB":
    case "K":
    case "KIB":
      bytes = amount * 1024;
      break;
    case "MB":
    case "M":
    case "MIB":
      bytes = amount * 1024 * 1024;
      break;
    case "GB":
    case "G":
    case "GIB":
      bytes = amount * 1024 * 1024 * 1024;
      break;
    case "TB":
    case "T":
      bytes = amount * 1024 * 1024 * 1024 * 1024;
      break;
    default:
      bytes = amount * 1024 * 1024;
  }
  const mb = Math.round(bytes / (1024 * 1024));
  if (mb < 16) {
    throw createError(ErrorCode.CC1003, { key: "render.memoryBudget", path: String(value), reason: `Memory budget ${value} is below minimum 16MB` });
  }
  return mb;
}

/**
 * Adaptive chunk size rule:
 * Scales with composition length and worker pool size,
 * bounded between 10 and 100 frames to prevent worker starvation and memory blowup.
 */
export function calculateAdaptiveChunkSize(totalFrames: number, workerCount: number): number {
  if (workerCount <= 0 || totalFrames <= 0) return DEFAULT_CHUNK_SIZE;
  const targetChunksPerWorker = 4;
  const rawSize = Math.floor(totalFrames / (workerCount * targetChunksPerWorker));
  return Math.min(100, Math.max(10, rawSize));
}

export const DEFAULT_RENDER_CACHE = {
  boundedLayers: true,
  staticLayers: true,
  frameReuse: true,
} as const;

export const DEFAULT_RENDER = {
  fps: 30,
  resolution: "1920x1080",
  format: "mp4" as const,
  quality: "medium" as const,
  codec: "h264" as const,
  preset: "slow" as const,
  hardwareAcceleration: "off" as const,
  content: "auto" as const,
  concurrency: "auto" as const,
  chunkSize: DEFAULT_CHUNK_SIZE,
  memoryBudgetMb: 1024,
  colorManagement: DEFAULT_COLOR_MANAGEMENT,
  overwrite: false,
  alpha: false,
  twoPass: false,
  noEffects: false,
  fonts: "auto" as const,
  strictFonts: false,
  frameErrorPolicy: "auto" as const,
  planner: "direct" as "direct" | "legacy",
  motionBlur: "off" as const,
  precision: "standard" as const,
  dither: "auto" as const,
  bitDepth: 8 as const,
  cache: DEFAULT_RENDER_CACHE,
} as const;

export const DEFAULT_MEDIA_LIMITS = {
  maxImagePixels: 100_000_000,
  maxSvgBytes: 2 * 1024 * 1024,
  maxSvgNodes: 10_000,
  decodeTimeoutMs: 30_000,
} as const;

export const DEFAULT_BINARIES = {
  ffmpegPath: undefined as string | undefined,
  ffprobePath: undefined as string | undefined,
} as const;

export const DEFAULTS = {
  project: DEFAULT_PROJECT,
  theme: DEFAULT_THEME_PATH,
  video: DEFAULT_VIDEO,
  images: DEFAULT_IMAGES,
  dev: DEFAULT_DEV,
  audio: DEFAULT_AUDIO,
  render: DEFAULT_RENDER,
  binaries: DEFAULT_BINARIES,
  mediaLimits: DEFAULT_MEDIA_LIMITS,
  memoryBudget: DEFAULT_MEMORY_BUDGET,
  concurrency: "auto" as const,
  overwrite: false,
  gitignore: true,
  allowNetwork: false,
  autoDiscoverPlugins: true,
  ignorePatterns: [] as readonly string[],
  agentRules: true,
} as const;
