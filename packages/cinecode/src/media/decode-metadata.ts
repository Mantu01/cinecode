import { execFile } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { Composition } from "../core/types/index.js";
import { resolveBinary } from "../binary/resolver.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { recordProcessSpawn } from "./instrumentation.js";
import type { MediaCache, MediaMetadata } from "./cache.js";
import { inspectMedia } from "./inspector.js";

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
