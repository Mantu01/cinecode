import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { execFfmpeg } from "../binary/ffmpeg.js";
import { ErrorCode } from "../errors/codes.js";
import { recordWarning } from "../errors/degradations.js";
import { writeFileAtomic } from "../shared/atomic-fs.js";
import type { ChapterMarker } from "../core/types/composition.js";
import type { SubtitleEntry } from "../subtitles/parser.js";

export interface Chapter {
  readonly time: number;
  readonly title: string;
  readonly end?: number;
}

export interface TranscriptLine {
  readonly start: number;
  readonly end?: number;
  readonly text: string;
}

export interface EmbedChaptersOptions {
  readonly videoPath: string;
  readonly chapters: readonly ChapterMarker[];
  readonly outputPath: string;
  readonly tempDir: string;
  readonly duration: number;
}

export function normalizeChapters(chapters: readonly ChapterMarker[], duration?: number): Chapter[] {
  const sorted = [...chapters]
    .filter((chapter) => Number.isFinite(chapter.time) && chapter.time >= 0)
    .sort((left, right) => left.time - right.time)
    .map((chapter) => ({ time: chapter.time, title: chapter.title.trim() || "Chapter" }));

  if (sorted.length === 0) return [];
  const normalized = sorted[0]!.time === 0 ? sorted : [{ time: 0, title: "Intro" } as Chapter, ...sorted];
  return normalized.map((chapter, index) => {
    const next = normalized[index + 1];
    const end = next ? next.time : duration;
    return end !== undefined ? { ...chapter, end: Math.max(chapter.time + 0.001, end) } : chapter;
  });
}

function escapeMetadata(value: string): string {
  return value.replace(/([=;#\\\n])/g, "\\$1");
}

export function chapterMeta(chapters: readonly Chapter[], duration: number): string {
  const lines = [";FFMETADATA1"];
  for (let index = 0; index < chapters.length; index += 1) {
    const chapter = chapters[index]!;
    const next = chapters[index + 1];
    const start = Math.round(chapter.time * 1000);
    const end = Math.round((next ? next.time : duration) * 1000);
    lines.push("[CHAPTER]", "TIMEBASE=1/1000", `START=${start}`, `END=${Math.max(start + 1, end)}`, `title=${escapeMetadata(chapter.title)}`);
  }
  return `${lines.join("\n")}\n`;
}

export async function embedChaptersIntoVideo(options: EmbedChaptersOptions): Promise<boolean> {
  const chapters = normalizeChapters(options.chapters, options.duration);
  if (chapters.length === 0) return false;

  const metadataPath = join(options.tempDir, `chapters-${randomUUID().slice(0, 8)}.txt`);
  try {
    await writeFileAtomic(metadataPath, chapterMeta(chapters, options.duration), "utf-8");
    const { code, stderr } = await execFfmpeg([
      "-v", "error", "-y",
      "-i", options.videoPath,
      "-i", metadataPath,
      "-map_metadata", "1",
      "-map_chapters", "1",
      "-c", "copy",
      options.outputPath,
    ]);
    if (code !== 0) {
      if (stderr) recordWarning({ code: ErrorCode.CC8002, message: `chapter embedding failed: ${stderr}` });
      return false;
    }
    return true;
  } catch (error) {
    recordWarning({ code: ErrorCode.CC8002, message: `chapter embedding failed: ${error instanceof Error ? error.message : String(error)}` });
    return false;
  } finally {
    await rm(metadataPath, { force: true }).catch(() => undefined);
  }
}

export function transcriptChapters(lines: readonly TranscriptLine[]): ChapterMarker[] {
  return lines
    .filter((line) => line.text.trim().length > 0)
    .map((line) => ({
      time: Math.max(0, line.start),
      title: line.text.trim().replace(/\s+/g, " ").slice(0, 80),
    }))
    .sort((left, right) => left.time - right.time);
}

export function chaptersFromSubtitles(entries: readonly SubtitleEntry[]): ChapterMarker[] {
  return transcriptChapters(entries.map((entry) => ({
    start: entry.startTime,
    end: entry.endTime,
    text: entry.text,
  })));
}

export function splitChapters(
  duration: number,
  minutesPerChapter = 5,
  titlePrefix = "Part",
): ChapterMarker[] {
  const interval = Math.max(0.1, minutesPerChapter * 60);
  const chapters: ChapterMarker[] = [];
  let index = 1;
  for (let time = 0; time < duration; time += interval) {
    chapters.push({
      time,
      title: index === 1 ? "Intro" : `${titlePrefix} ${index}`,
    });
    index += 1;
  }
  return chapters;
}
