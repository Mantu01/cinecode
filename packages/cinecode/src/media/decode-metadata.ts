import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, statSync, unlinkSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Composition } from "../core/types/index.js";
import { resolveBinary } from "../binary/resolver.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { writeFileAtomicSync } from "../shared/atomic-fs.js";
import { recordFramesFromCache, recordProcessSpawn } from "./cache-helpers.js";
import type { MediaCache, MediaMetadata } from "./cache.js";
import type { DecodedFrame, DiskEntry, MemoryEntry } from "./decode-types.js";
import { inspectMedia } from "./inspector.js";

export class DecodeFrameStore {
  readonly memoryLru = new Map<string, MemoryEntry>();
  readonly diskLru = new Map<string, DiskEntry>();
  private readonly memoryBudgetBytes: number;
  private readonly diskBudgetBytes: number;
  private readonly tempDir: string;

  currentMemoryBytes = 0;
  currentDiskBytes = 0;
  memoryHits = 0;
  diskHits = 0;
  spillCount = 0;
  evictionCount = 0;

  constructor(tempDir: string, memoryBudgetBytes: number, diskBudgetBytes: number) {
    this.tempDir = tempDir;
    this.memoryBudgetBytes = memoryBudgetBytes;
    this.diskBudgetBytes = diskBudgetBytes;
  }

  async tryRead(key: string): Promise<DecodedFrame | undefined> {
    const mem = this.memoryLru.get(key);
    if (mem) {
      this.memoryHits += 1;
      recordFramesFromCache(1, mem.bytes);
      this.memoryLru.delete(key);
      this.memoryLru.set(key, mem);
      return mem.frame;
    }
    const disk = this.diskLru.get(key);
    if (disk) {
      this.diskHits += 1;
      this.diskLru.delete(key);
      this.diskLru.set(key, disk);
      const buffer = await readFile(disk.filePath);
      recordFramesFromCache(1, disk.bytes);
      return { width: disk.width, height: disk.height, format: disk.format, buffer };
    }
    return undefined;
  }

  store(src: string, frameIndex: number, frame: DecodedFrame): void {
    const key = `${src}@${frameIndex}`;
    const bytes = frame.buffer.byteLength;

    if (this.memoryLru.has(key)) {
      this.currentMemoryBytes -= this.memoryLru.get(key)!.bytes;
      this.memoryLru.delete(key);
    }
    if (this.diskLru.has(key)) {
      const diskEntry = this.diskLru.get(key)!;
      this.currentDiskBytes -= diskEntry.bytes;
      this.diskLru.delete(key);
      try {
        unlinkSync(diskEntry.filePath);
      } catch {
        // Note: file may already have been removed
      }
    }

    while (this.currentMemoryBytes + bytes > this.memoryBudgetBytes && this.memoryLru.size > 0) {
      const oldestKey = this.memoryLru.keys().next().value!;
      const oldest = this.memoryLru.get(oldestKey)!;
      this.memoryLru.delete(oldestKey);
      this.currentMemoryBytes -= oldest.bytes;
      this.spillToDisk(oldestKey, oldest.frame);
    }

    this.memoryLru.set(key, { frame, bytes });
    this.currentMemoryBytes += bytes;
  }

  private spillToDisk(key: string, frame: DecodedFrame): void {
    const bytes = frame.buffer.byteLength;
    while (this.currentDiskBytes + bytes > this.diskBudgetBytes && this.diskLru.size > 0) {
      const oldestDiskKey = this.diskLru.keys().next().value!;
      const oldestDisk = this.diskLru.get(oldestDiskKey)!;
      this.diskLru.delete(oldestDiskKey);
      this.currentDiskBytes -= oldestDisk.bytes;
      try {
        unlinkSync(oldestDisk.filePath);
      } catch {
        // Note: file may already have been removed
      }
      this.evictionCount += 1;
    }

    const digest = createHash("sha256").update(key).digest("hex").slice(0, 32);
    const filePath = join(this.tempDir, `spill_${digest}.raw`);
    try {
      writeFileAtomicSync(filePath, frame.buffer);
      this.diskLru.set(key, {
        filePath,
        width: frame.width,
        height: frame.height,
        format: frame.format,
        bytes,
      });
      this.currentDiskBytes += bytes;
      this.spillCount += 1;
    } catch {
      // Note: ignore transient spill write error
    }
  }

  clear(): void {
    this.memoryLru.clear();
    this.currentMemoryBytes = 0;
    this.diskLru.clear();
    this.currentDiskBytes = 0;
  }
}

export function findAffectedClips(composition: Composition | undefined, src: string): string[] {
  if (!composition) return [];
  const affected: string[] = [];
  for (const track of composition.rootTimeline.tracks) {
    const trackName = (track as { id?: string; name?: string }).id ?? (track as { name?: string }).name ?? track.kind;
    for (const clip of track.clips) {
      if ((clip as { src?: string }).src === src) {
        const clipId = (clip as { id?: string; name?: string }).id ?? (clip as { name?: string }).name ?? clip.type;
        affected.push(`${trackName}:${clipId}`);
      }
    }
  }
  return affected;
}

export async function probeIdrKeyframes(src: string, fps: number): Promise<number[] | null> {
  let ffprobePath: string;
  try {
    ffprobePath = resolveBinary("ffprobe").path;
  } catch {
    return null;
  }
  return new Promise((resolvePromise) => {
    recordProcessSpawn();
    execFile(
      ffprobePath,
      ["-v", "error", "-select_streams", "v:0", "-show_packets", "-show_entries", "packet=pts_time,flags", "-of", "csv=p=0", src],
      { windowsHide: true, timeout: 10000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => {
        if (error || !stdout) {
          resolvePromise(null);
          return;
        }
        const keyframes = new Set<number>([0]);
        for (const rawLine of stdout.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line) continue;
          const [ptsStr, flags = ""] = line.split(",");
          if (!flags.includes("K")) continue;
          const pts = Number.parseFloat(ptsStr ?? "");
          if (Number.isFinite(pts) && pts >= 0) {
            keyframes.add(Math.max(0, Math.round(pts * fps)));
          }
        }
        const sorted = [...keyframes].sort((a, b) => a - b);
        resolvePromise(sorted.length > 0 ? sorted : null);
      },
    );
  });
}

export async function resolveAndCacheMediaMetadata(params: {
  readonly src: string;
  readonly mediaCache: MediaCache;
  readonly metadataCache: Map<string, MediaMetadata>;
  readonly composition?: Composition;
  readonly rootDir?: string;
  readonly mediaDir?: string;
}): Promise<MediaMetadata> {
  const { src, mediaCache, metadataCache, composition } = params;
  const resolvedPath = resolve(src);
  let identity = resolvedPath;
  try {
    if (existsSync(resolvedPath)) {
      const stat = statSync(resolvedPath);
      identity = `${resolvedPath}:${stat.mtimeMs}:${stat.size}`;
    }
  } catch {
    // Note: stat error falls back to unsuffixed identity
  }

  const cached = metadataCache.get(identity);
  if (cached) return cached;

  const fromMediaCache = await mediaCache.getMetadata(src).catch(() => null);
  if (fromMediaCache) {
    metadataCache.set(identity, fromMediaCache);
    return fromMediaCache;
  }

  try {
    const sourceDir = params.mediaDir ?? params.rootDir ?? process.env.CINECODE_PROJECT_ROOT ?? process.cwd();
    const inspected = await inspectMedia(src, { cache: mediaCache, sourceDir });
    metadataCache.set(identity, inspected);
    return inspected;
  } catch (err: unknown) {
    const affected = findAffectedClips(composition, src);
    const reason =
      affected.length > 0
        ? `failed to inspect media (affected clips: ${affected.join(", ")}): ${err instanceof Error ? err.message : String(err)}`
        : `failed to inspect media: ${err instanceof Error ? err.message : String(err)}`;
    throw createError(
      ErrorCode.CC4001,
      {
        frame: 0,
        source: src,
        reason,
        ...(affected.length > 0 ? { affectedClips: affected.join(", ") } : {}),
      },
      { location: { file: src }, cause: err },
    );
  }
}
