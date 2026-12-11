import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import type {
  CinecodeConfig,
  DevConfig,
  ImageConfig,
  PluginConfigEntry,
  ProjectConfig,
  RenderConfig,
  VideoConfig,
} from "../core/types/index.js";
import {
  calculateAdaptiveChunkSize,
  DEFAULT_AUDIO,
  DEFAULT_CHUNK_SIZE,
  DEFAULT_COLOR_MANAGEMENT,
  DEFAULT_DEV,
  DEFAULT_IMAGES,
  DEFAULT_PROJECT,
  DEFAULT_RENDER,
  DEFAULT_VIDEO,
  DEFAULTS,
  parseMemoryBudgetMb,
} from "./defaults.js";
import { CONFIG_FILENAMES } from "./project.js";
import { RESOLUTION_DIMENSIONS, SCHEMA_VERSION } from "./zod-schema.js";

export {
  calculateAdaptiveChunkSize,
  DEFAULT_AUDIO,
  DEFAULT_CHUNK_SIZE,
  DEFAULT_COLOR_MANAGEMENT,
  DEFAULT_DEV,
  DEFAULT_IMAGES,
  DEFAULT_PROJECT,
  DEFAULT_RENDER,
  DEFAULT_VIDEO,
  DEFAULTS,
  SCHEMA_VERSION,
};

export function deepFreeze<T>(obj: T): Readonly<T> {
  if (obj === null || typeof obj !== "object" || Object.isFrozen(obj)) return obj;
  Object.freeze(obj);
  for (const value of Object.values(obj as Record<string, unknown>)) {
    if (value !== null && typeof value === "object") deepFreeze(value);
  }
  return obj;
}

export function createDefaultConfig(): CinecodeConfig {
  return {
    schemaVersion: SCHEMA_VERSION,
    project: { ...DEFAULT_PROJECT },
    video: { ...DEFAULT_VIDEO },
    images: { ...DEFAULT_IMAGES },
    dev: { ...DEFAULT_DEV },
    sourceDir: DEFAULT_PROJECT.sourceDir,
    mediaDir: DEFAULT_PROJECT.mediaDir,
    outputDir: DEFAULT_PROJECT.outputDir,
    cacheDir: DEFAULT_PROJECT.cacheDir,
    cloudMedia: [],
    render: {
      ...DEFAULT_RENDER,
      colorManagement: { ...DEFAULT_COLOR_MANAGEMENT },
    },
    audio: { ...DEFAULT_AUDIO },
    fonts: [],
    concurrency: "auto",
    overwrite: false,
    gitignore: true,
    plugins: [],
    pluginPrecedence: [],
    autoDiscoverPlugins: true,
    ignorePatterns: [],
    agentRules: true,
  };
}

export function getDefaultConfig(): CinecodeConfig {
  return deepFreeze(createDefaultConfig());
}

export const DEFAULT_CONFIG: CinecodeConfig = getDefaultConfig();

function normalizePluginEntries(raw: unknown): PluginConfigEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry) => (typeof entry === "string" ? { source: entry } : (entry as PluginConfigEntry)));
}

export function parseResolutionString(value: string | undefined): { width: number; height: number } | null {
  if (!value) return null;
  const preset = RESOLUTION_DIMENSIONS[value.toLowerCase() as keyof typeof RESOLUTION_DIMENSIONS];
  if (preset) return preset;
  const match = value.match(/^(\d+)x(\d+)$/i);
  if (!match) return null;
  return { width: parseInt(match[1]!, 10), height: parseInt(match[2]!, 10) };
}

export function normalizeConfig(raw: Record<string, unknown>): CinecodeConfig {
  const rawProject = (raw.project as Partial<ProjectConfig> | undefined) ?? {};
  const rawVideo = (raw.video as Partial<VideoConfig> | undefined) ?? {};
  const rawImages = (raw.images as Partial<ImageConfig> | undefined) ?? {};
  const rawDev = (raw.dev as Partial<DevConfig> | undefined) ?? {};
  const rawRender = (raw.render as Partial<RenderConfig> | undefined) ?? {};
  const rawAudio = (raw.audio as CinecodeConfig["audio"]) ?? {};
  const rawBinaries = raw.binaries as CinecodeConfig["binaries"] | undefined;

  const entry = rawProject.entry ?? (raw.entry as string | undefined) ?? DEFAULT_PROJECT.entry;
  const sourceDir = rawProject.sourceDir ?? (raw.sourceDir as string | undefined) ?? DEFAULT_PROJECT.sourceDir;
  const mediaDir = rawProject.mediaDir ?? (raw.mediaDir as string | undefined) ?? DEFAULT_PROJECT.mediaDir;
  const outputDir = rawProject.outputDir ?? (raw.outputDir as string | undefined) ?? DEFAULT_PROJECT.outputDir;
  const cacheDir = rawProject.cacheDir ?? (raw.cacheDir as string | undefined) ?? DEFAULT_PROJECT.cacheDir;
  const allowCoLocatedMedia = (raw.allowCoLocatedMedia as boolean | undefined) ?? false;

  const legacyResolution = rawRender.resolution;
  const fromLegacy = parseResolutionString(legacyResolution);
  const width = rawVideo.width ?? (raw.width as number | undefined) ?? fromLegacy?.width ?? DEFAULT_VIDEO.width;
  const height = rawVideo.height ?? (raw.height as number | undefined) ?? fromLegacy?.height ?? DEFAULT_VIDEO.height;
  const fps = rawVideo.fps ?? (raw.fps as number | undefined) ?? rawRender.fps ?? DEFAULT_VIDEO.fps;
  const background = rawVideo.background ?? (raw.background as string | undefined) ?? DEFAULT_VIDEO.background;
  const duration = rawVideo.defaultDuration ?? (raw.duration as number | string | undefined);
  const lang = rawVideo.lang ?? DEFAULT_VIDEO.lang;

  const project: ProjectConfig = {
    entry,
    sourceDir,
    mediaDir,
    outputDir,
    cacheDir,
    ...(rawProject.unsafeAllowExternalPaths !== undefined ? { unsafeAllowExternalPaths: rawProject.unsafeAllowExternalPaths } : {}),
  };
  const video: VideoConfig = { width, height, fps, defaultDuration: duration, background, lang };
  const rawMemoryBudget = (rawRender as { memoryBudget?: unknown }).memoryBudget;
  const memoryBudgetMb =
    rawRender.memoryBudgetMb ??
    (rawMemoryBudget !== undefined ? parseMemoryBudgetMb(rawMemoryBudget) : undefined) ??
    DEFAULT_RENDER.memoryBudgetMb;

  const render: RenderConfig = {
    fps,
    resolution: `${width}x${height}`,
    format: rawRender.format ?? DEFAULT_RENDER.format!,
    quality: rawRender.quality ?? DEFAULT_RENDER.quality!,
    codec: rawRender.codec ?? DEFAULT_RENDER.codec!,
    preset: rawRender.preset ?? DEFAULT_RENDER.preset!,
    hardwareAcceleration: rawRender.hardwareAcceleration ?? DEFAULT_RENDER.hardwareAcceleration!,
    content: rawRender.content ?? DEFAULT_RENDER.content,
    concurrency: rawRender.concurrency ?? (raw.concurrency as number | "auto" | undefined) ?? DEFAULT_RENDER.concurrency,
    chunkSize: rawRender.chunkSize ?? DEFAULT_RENDER.chunkSize,
    memoryBudgetMb,
    overwrite: rawRender.overwrite ?? (raw.overwrite as boolean | undefined) ?? false,
    alpha: rawRender.alpha ?? false,
    twoPass: rawRender.twoPass ?? false,
    noEffects: rawRender.noEffects ?? false,
    fonts: rawRender.fonts ?? DEFAULT_RENDER.fonts,
    strictFonts: rawRender.strictFonts ?? false,
    ...(rawRender.useSystemFonts !== undefined ? { useSystemFonts: rawRender.useSystemFonts } : {}),
    planner: rawRender.planner ?? DEFAULT_RENDER.planner,
    motionBlur: rawRender.motionBlur ?? DEFAULT_RENDER.motionBlur,
    precision: rawRender.precision ?? DEFAULT_RENDER.precision,
    dither: rawRender.dither ?? DEFAULT_RENDER.dither,
    bitDepth: rawRender.bitDepth ?? DEFAULT_RENDER.bitDepth,
  };
  if (rawMemoryBudget !== undefined) Object.assign(render, { memoryBudget: rawMemoryBudget as string | number });
  if (rawRender.cache) Object.assign(render, { cache: { ...DEFAULT_RENDER.cache, ...rawRender.cache } });
  for (const key of [
    "crf", "platformPreset", "bitrate", "colorManagement", "audioCodec", "audioBitrate",
    "gifQuality", "gifDither", "gifMaxFrames", "seed", "effects", "frameErrorPolicy",
  ] as const) {
    if (rawRender[key] !== undefined) Object.assign(render, { [key]: rawRender[key] });
  }

  return {
    schemaVersion: (raw.schemaVersion as CinecodeConfig["schemaVersion"] | undefined) ?? SCHEMA_VERSION,
    project,
    video,
    images: {
      defaultFormat: rawImages.defaultFormat ?? DEFAULT_IMAGES.defaultFormat,
      quality: rawImages.quality ?? DEFAULT_IMAGES.quality,
      scaleFactor: rawImages.scaleFactor ?? DEFAULT_IMAGES.scaleFactor,
    },
    dev: {
      port: rawDev.port ?? DEFAULT_DEV.port,
      host: rawDev.host ?? DEFAULT_DEV.host,
      open: rawDev.open ?? DEFAULT_DEV.open,
      hmr: rawDev.hmr ?? DEFAULT_DEV.hmr,
      ...(rawDev.maxHmrRevisions !== undefined ? { maxHmrRevisions: rawDev.maxHmrRevisions } : {}),
      ...(rawDev.memoryBudgetMb !== undefined ? { memoryBudgetMb: rawDev.memoryBudgetMb } : {}),
    },
    sourceDir,
    mediaDir,
    outputDir,
    cacheDir,
    binaries: rawBinaries
      ? {
          ...(rawBinaries.ffmpegPath !== undefined ? { ffmpegPath: rawBinaries.ffmpegPath } : {}),
          ...(rawBinaries.ffprobePath !== undefined ? { ffprobePath: rawBinaries.ffprobePath } : {}),
          ...(rawBinaries.allowSystemBinaries !== undefined ? { allowSystemBinaries: rawBinaries.allowSystemBinaries } : {}),
          ...(rawBinaries.strictIsolation !== undefined ? { strictIsolation: rawBinaries.strictIsolation } : {}),
        }
      : undefined,
    mediaLimits: raw.mediaLimits as CinecodeConfig["mediaLimits"],
    allowCoLocatedMedia,
    allowNetwork: (raw.allowNetwork as boolean | undefined) ?? false,
    cloudMedia: (raw.cloudMedia as CinecodeConfig["cloudMedia"]) ?? DEFAULT_CONFIG.cloudMedia,
    render,
    audio: {
      sampleRate: rawAudio?.sampleRate ?? DEFAULT_CONFIG.audio?.sampleRate,
      channels: rawAudio?.channels ?? DEFAULT_CONFIG.audio?.channels,
      masterVolume: rawAudio?.masterVolume ?? DEFAULT_CONFIG.audio?.masterVolume,
      dither: rawAudio?.dither ?? DEFAULT_AUDIO.dither,
      loudness: rawAudio?.loudness ?? DEFAULT_AUDIO.loudness,
    },
    fonts: (raw.fonts as CinecodeConfig["fonts"]) ?? DEFAULT_CONFIG.fonts,
    concurrency: (raw.concurrency as CinecodeConfig["concurrency"]) ?? DEFAULT_CONFIG.concurrency,
    overwrite: (raw.overwrite as boolean | undefined) ?? DEFAULT_CONFIG.overwrite,
    gitignore: (raw.gitignore as boolean | undefined) ?? DEFAULT_CONFIG.gitignore,
    plugins: normalizePluginEntries(raw.plugins),
    pluginAllowlist: raw.pluginAllowlist as string[] | undefined,
    pluginPrecedence: (raw.pluginPrecedence as string[] | undefined) ?? DEFAULT_CONFIG.pluginPrecedence,
    autoDiscoverPlugins: (raw.autoDiscoverPlugins as boolean | undefined) ?? DEFAULT_CONFIG.autoDiscoverPlugins,
    ignorePatterns: (raw.ignorePatterns as string[] | undefined) ?? DEFAULT_CONFIG.ignorePatterns,
    agentRules: (raw.agentRules as boolean | undefined) ?? DEFAULT_CONFIG.agentRules,
  };
}

export function resolveConfigPath(configPath: string | undefined, cwd = process.cwd()): string {
  return isAbsolute(configPath ?? "") ? configPath! : resolve(cwd, configPath ?? "cinecode.config.js");
}

/** Convenience: locate any canonical cinecode config in a directory. */
export function findConfigFile(dir = process.cwd()): string {
  for (const candidate of CONFIG_FILENAMES) {
    const full = resolve(dir, candidate);
    if (existsSync(full)) return full;
  }
  return resolve(dir, CONFIG_FILENAMES[0]);
}
