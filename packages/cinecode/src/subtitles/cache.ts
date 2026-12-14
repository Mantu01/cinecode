import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import type { SubtitleClip } from "../core/types/clips.js";
import { getGlobalCacheService } from "../pipeline/global-cache.js";
import { detectSubtitleFormat, parseSubtitleText } from "./load.js";
import { parseVttCueStyles, type SubtitleCueStyle, type SubtitleEntry } from "./parser.js";

export interface SubtitleCacheData {
  readonly entries: SubtitleEntry[];
  readonly cueStyle?: SubtitleCueStyle;
}

interface CachedSubtitleRecord {
  readonly signature: string;
  readonly promise: Promise<SubtitleCacheData>;
}

const MAX_SUBTITLE_CACHE = 64;
const subtitleCache = new Map<string, CachedSubtitleRecord>();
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
export function resolveSubtitleFilePath(clip: Pick<SubtitleClip, "src" | "text">): string | undefined {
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
  const cached = subtitleCache.get(key);
  if (cached && cached.signature === signature) {
    subtitleCache.delete(key);
    subtitleCache.set(key, cached);
    return cached.promise;
  }
  const promise = loadSubtitleData(key).catch((error) => {
    subtitleCache.delete(key);
    throw error;
  });
  subtitleCache.set(key, { signature, promise });
  getGlobalCacheService().set("subtitles", key, signature, Math.max(256, info.size), {
    onEvict: (evictedKey) => subtitleCache.delete(evictedKey),
  });
  while (subtitleCache.size > MAX_SUBTITLE_CACHE) {
    const oldest = subtitleCache.keys().next().value;
    if (oldest === undefined) break;
    subtitleCache.delete(oldest);
    getGlobalCacheService().delete("subtitles", oldest);
  }
  return promise;
}

/** Loads and caches parsed subtitle entries for a file path. */
export async function getSubtitleEntries(filePath: string): Promise<SubtitleEntry[]> {
  return (await getSubtitleData(filePath)).entries;
}

/** Resolves subtitle entries and cue styles for either a file-backed or inline subtitle clip. */
export async function resolveClipSubtitleData(
  clip: Pick<SubtitleClip, "src" | "text">,
  inlineDurationSeconds = Number.POSITIVE_INFINITY,
): Promise<SubtitleCacheData> {
  const filePath = resolveSubtitleFilePath(clip);
  if (filePath !== undefined) {
    try {
      return await getSubtitleData(filePath);
    } catch (error) {
      throw new Error(
        `Subtitle file "${filePath}" could not be loaded: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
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
  subtitleCache.clear();
  getGlobalCacheService().clear("subtitles");
}

export function isSubtitleCached(filePath: string): boolean {
  return subtitleCache.has(resolve(filePath));
}
