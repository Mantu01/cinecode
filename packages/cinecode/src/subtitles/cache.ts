import { createError, ErrorCode } from "../errors/index.js";
import type { Composition, SubtitleClip } from "../core/types/index.js";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { getGlobalCacheService } from "../pipeline/global-cache.js";
import { LruCache } from "../shared/lru-cache.js";
import type { SubtitleCueStyle, SubtitleEntry } from "./parser.js";
import { parseAss, parseSrt, parseVtt, parseVttCueStyles } from "./parser.js";

export type SubtitleFormat = "srt" | "vtt" | "ass" | "ssa";

export function detectSubtitleFormat(filePath: string): SubtitleFormat {
  const ext = extname(filePath).toLowerCase();
  if (ext === ".vtt") return "vtt";
  if (ext === ".ass" || ext === ".ssa") return "ass";
  return "srt";
}

export function parseSubtitleText(text: string, format: SubtitleFormat): SubtitleEntry[] {
  if (format === "vtt") return parseVtt(text);
  if (format === "ass" || format === "ssa") return parseAss(text);
  return parseSrt(text);
}

export async function loadSubtitles(filePath: string): Promise<SubtitleEntry[]> {
  return parseSubtitleText(await readFile(filePath, "utf-8"), detectSubtitleFormat(filePath));
}

export interface SubtitleCacheData {
  readonly entries: SubtitleEntry[];
  readonly cueStyle?: SubtitleCueStyle;
}

interface CachedSubtitleRecord {
  readonly signature: string;
  readonly promise: Promise<SubtitleCacheData>;
}

const MAX_SUBTITLE_CACHE = 64;
let syncingFromGlobal = false;
const subtitleCache = new LruCache<string, CachedSubtitleRecord>({
  maxEntries: MAX_SUBTITLE_CACHE,
  onEvict: (evictedKey) => {
    if (!syncingFromGlobal) getGlobalCacheService().delete("subtitles", evictedKey);
  },
});
const SUBTITLE_FILE_EXT = /\.(srt|vtt|ass|ssa)$/i;
const PATH_PREFIX = /^(?:\.\.?[\\/]|[\\/]|~[\\/]|[a-zA-Z]:[\\/])/;

function looksLikeInlineContent(value: string): boolean {
  const trimmed = value.trimStart();
  return (
    value.includes("\n") ||
    value.includes("\r") ||
    value.includes("-->") ||
    trimmed.startsWith("WEBVTT") ||
    trimmed.startsWith("[Script Info]") ||
    trimmed.includes("Dialogue:")
  );
}

/** Returns the referenced subtitle file path when a clip points to a file rather than inline text. */
export function subtitlePath(clip: Pick<SubtitleClip, "src" | "text">): string | undefined {
  const explicitSrc = typeof clip.src === "string" && clip.src.trim().length > 0 ? clip.src : undefined;
  const candidate =
    explicitSrc ?? (typeof clip.text === "string" && clip.text.trim().length > 0 ? clip.text : undefined);
  if (!candidate) return undefined;
  if (looksLikeInlineContent(candidate)) return undefined;
  if (explicitSrc !== undefined) {
    if (
      SUBTITLE_FILE_EXT.test(explicitSrc.trim()) ||
      PATH_PREFIX.test(explicitSrc) ||
      explicitSrc.includes("/") ||
      explicitSrc.includes("\\") ||
      existsSync(explicitSrc)
    ) {
      return explicitSrc;
    }
    return undefined;
  }
  const trimmed = candidate.trim();
  if (SUBTITLE_FILE_EXT.test(trimmed) || PATH_PREFIX.test(trimmed) || existsSync(trimmed)) {
    return trimmed;
  }
  return undefined;
}

async function loadSubtitleData(filePath: string): Promise<SubtitleCacheData> {
  const raw = await readFile(filePath, "utf-8");
  const format = detectSubtitleFormat(filePath);
  const entries = parseSubtitleText(raw, format);
  const cueStyle = format === "vtt" ? parseVttCueStyles(raw) : undefined;
  return { entries, cueStyle };
}

/** Loads and caches parsed subtitle entries and optional VTT cue styles keyed by file mtime and size. */
export async function getSubtitleData(filePath: string): Promise<SubtitleCacheData> {
  const key = resolve(filePath);
  const info = await stat(key);
  const signature = `${info.mtimeMs}:${info.size}`;
  const cached = subtitleCache.peek(key);
  if (cached && cached.signature === signature) {
    subtitleCache.get(key);
    getGlobalCacheService().get("subtitles", key);
    return cached.promise;
  }
  const promise = loadSubtitleData(key).catch((error) => {
    subtitleCache.delete(key);
    throw error;
  });
  subtitleCache.set(key, { signature, promise });
  getGlobalCacheService().set("subtitles", key, signature, Math.max(256, info.size), {
    suppressReplaceEvict: true,
    onEvict: (evictedKey) => {
      syncingFromGlobal = true;
      try {
        subtitleCache.delete(evictedKey);
      } finally {
        syncingFromGlobal = false;
      }
    },
  });
  return promise;
}

/** Loads and caches parsed subtitle entries for a file path. */
export async function getSubtitleEntries(filePath: string): Promise<SubtitleEntry[]> {
  return (await getSubtitleData(filePath)).entries;
}

/** Resolves subtitle entries and cue styles for either a file-backed or inline subtitle clip. */
export async function clipSubtitles(
  clip: Pick<SubtitleClip, "src" | "text">,
  inlineDurationSeconds = Number.POSITIVE_INFINITY,
): Promise<SubtitleCacheData> {
  const filePath = subtitlePath(clip);
  if (filePath !== undefined) {
    try {
      return await getSubtitleData(filePath);
    } catch (error) {
      throw createError(
        ErrorCode.CC2003,
        { path: filePath, reason: `Subtitle file "${filePath}" could not be loaded: ${error instanceof Error ? error.message : String(error)}` },
        { location: { file: filePath }, cause: error },
      );
    }
  }
  const raw = (clip.text ?? clip.src ?? "").trim();
  if (!raw) return { entries: [] };
  if (raw.startsWith("WEBVTT")) {
    return { entries: parseSubtitleText(raw, "vtt"), cueStyle: parseVttCueStyles(raw) };
  }
  if (raw.startsWith("[Script Info]") || raw.includes("Dialogue:")) {
    return { entries: parseSubtitleText(raw, "ass") };
  }
  if (raw.includes("-->")) {
    return { entries: parseSubtitleText(raw, "srt") };
  }
  return {
    entries: [{ id: 1, startTime: 0, endTime: inlineDurationSeconds, text: raw }],
  };
}

export function clearSubtitleCache(): void {
  syncingFromGlobal = true;
  try {
    subtitleCache.clear();
  } finally {
    syncingFromGlobal = false;
  }
  getGlobalCacheService().clear("subtitles");
}

export function isSubtitleCached(filePath: string): boolean {
  return subtitleCache.has(resolve(filePath));
}

export async function preloadSubtitles(composition: Composition): Promise<void> {
  const files = new Set<string>();
  for (const track of composition.rootTimeline.tracks) {
    if (track.kind !== "subtitle") continue;
    for (const clip of track.clips) {
      const filePath = subtitlePath(clip as SubtitleClip);
      if (filePath !== undefined) files.add(filePath);
    }
  }
  await Promise.all([...files].map((file) => getSubtitleEntries(file).catch(() => [])));
}
