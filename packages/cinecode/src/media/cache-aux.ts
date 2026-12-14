import { mkdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "../shared/atomic-fs.js";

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
