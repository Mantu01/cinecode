import { statSync } from "node:fs";
import { mkdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { createError, ErrorCode } from "../errors/index.js";
import { DEFAULT_MEDIA_LIMITS } from "../config/defaults.js";
import { writeFileAtomic } from "../shared/atomic-fs.js";

export interface InstrumentationCounters {
  processSpawns: number;
  framesDecoded: number;
  framesFromCache: number;
  bytesTransferred: number;
}

const counters: InstrumentationCounters = {
  processSpawns: 0,
  framesDecoded: 0,
  framesFromCache: 0,
  bytesTransferred: 0,
};

export function getInstrumentationCounters(): Readonly<InstrumentationCounters> {
  return { ...counters };
}

export function recordProcessSpawn(): void {
  counters.processSpawns++;
}

export function recordFramesDecoded(count: number, bytes: number): void {
  counters.framesDecoded += count;
  counters.bytesTransferred += bytes;
}

export function recordFramesFromCache(count = 1, bytes = 0): void {
  counters.framesFromCache += count;
  counters.bytesTransferred += bytes;
}

export function resetInstrumentationCounters(): void {
  counters.processSpawns = 0;
  counters.framesDecoded = 0;
  counters.framesFromCache = 0;
  counters.bytesTransferred = 0;
}

export interface MediaSafetyLimits {
  readonly maxImagePixels?: number;
  readonly maxSvgBytes?: number;
  readonly maxSvgNodes?: number;
  readonly decodeTimeoutMs?: number;
}

export function resolveMediaLimits(limits?: MediaSafetyLimits): Required<MediaSafetyLimits> {
  return {
    maxImagePixels: limits?.maxImagePixels ?? DEFAULT_MEDIA_LIMITS.maxImagePixels,
    maxSvgBytes: limits?.maxSvgBytes ?? DEFAULT_MEDIA_LIMITS.maxSvgBytes,
    maxSvgNodes: limits?.maxSvgNodes ?? DEFAULT_MEDIA_LIMITS.maxSvgNodes,
    decodeTimeoutMs: limits?.decodeTimeoutMs ?? DEFAULT_MEDIA_LIMITS.decodeTimeoutMs,
  };
}

export function assertNonEmptyMediaFile(filePath: string): number {
  let size: number;
  try {
    size = statSync(filePath).size;
  } catch (err) {
    throw createError(ErrorCode.CC2001, { path: filePath }, { cause: err, location: { file: filePath } });
  }
  if (size <= 0) {
    throw createError(
      ErrorCode.CC2003,
      { path: filePath, reason: "media file is empty (0 bytes)" },
      { location: { file: filePath }, fixHint: "Replace the truncated or empty media file with a valid asset." },
    );
  }
  return size;
}

export function assertSafeMediaDimensions(
  width: number,
  height: number,
  sourcePath: string,
  maxPixels = DEFAULT_MEDIA_LIMITS.maxImagePixels,
): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw createError(
      ErrorCode.CC2003,
      { path: sourcePath, reason: `invalid media dimensions (${width}x${height})` },
      { location: { file: sourcePath } },
    );
  }
  const pixels = width * height;
  if (pixels > maxPixels) {
    throw createError(
      ErrorCode.CC2003,
      {
        path: sourcePath,
        reason: `media dimensions ${width}x${height} (${pixels} pixels) exceed maxImagePixels limit (${maxPixels})`,
      },
      {
        location: { file: sourcePath },
        fixHint: "Resize the media asset or raise mediaLimits.maxImagePixels in cinecode.config.ts.",
      },
    );
  }
}

export interface CachedAudioResult {
  readonly buffer: Buffer;
  readonly duration: number;
  readonly originalSampleRate: number;
  readonly originalChannels: number;
}

export async function safeMkdir(dir: string): Promise<void> {
  for (let i = 0; i < 5; i++) {
    try {
      await mkdir(dir, { recursive: true });
      return;
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === "EPERM" && i < 4) {
        await new Promise((r) => setTimeout(r, 25 * (i + 1)));
        continue;
      }
      throw err;
    }
  }
}

export async function getCachedAudioBuffer(
  audioDir: string,
  cacheKey: string,
  filePath: string,
): Promise<{ readonly result: CachedAudioResult | null; readonly hit: boolean }> {
  const fileStat = await stat(filePath).catch(() => null);
  if (!fileStat) return { result: null, hit: false };
  const metaPath = join(audioDir, `${cacheKey}.json`);
  const dataPath = join(audioDir, `${cacheKey}.f32`);
  try {
    const rawMeta = await readFile(metaPath, "utf8");
    const meta = JSON.parse(rawMeta) as {
      readonly fileMtime: number;
      readonly fileSize: number;
      readonly duration: number;
      readonly originalSampleRate: number;
      readonly originalChannels: number;
    };
    if (meta.fileMtime !== fileStat.mtimeMs || meta.fileSize !== fileStat.size) {
      return { result: null, hit: false };
    }
    const buffer = await readFile(dataPath);
    return {
      result: {
        buffer,
        duration: meta.duration,
        originalSampleRate: meta.originalSampleRate,
        originalChannels: meta.originalChannels,
      },
      hit: true,
    };
  } catch { // Note: handled: corrupt or missing audio cache entry falls back to decode
    return { result: null, hit: false };
  }
}

export async function setCachedAudioBuffer(
  audioDir: string,
  cacheKey: string,
  filePath: string,
  entry: CachedAudioResult,
): Promise<void> {
  const fileStat = await stat(filePath);
  await safeMkdir(audioDir);
  await writeFileAtomic(join(audioDir, `${cacheKey}.f32`), entry.buffer);
  await writeFileAtomic(
    join(audioDir, `${cacheKey}.json`),
    JSON.stringify({
      fileMtime: fileStat.mtimeMs,
      fileSize: fileStat.size,
      duration: entry.duration,
      originalSampleRate: entry.originalSampleRate,
      originalChannels: entry.originalChannels,
    }),
  );
}

export function computeRemoteFilePath(remoteDir: string, key: string, uri: string): string {
  const match = /\.([A-Za-z0-9]{1,8})(?:[?#].*)?$/.exec(uri);
  const extension = match ? match[1]!.toLowerCase() : "bin";
  return join(remoteDir, `${key}.${extension}`);
}

export async function getCachedRemoteBuffer(remoteDir: string, key: string, uri: string): Promise<Buffer | null> {
  try {
    return await readFile(computeRemoteFilePath(remoteDir, key, uri));
  } catch { // Note: handled: optional value absent; caller handles the fallback
    return null;
  }
}

export async function setCachedRemoteBuffer(remoteDir: string, key: string, uri: string, buffer: Buffer): Promise<string> {
  const path = computeRemoteFilePath(remoteDir, key, uri);
  await safeMkdir(remoteDir);
  await writeFileAtomic(path, buffer);
  return path;
}
