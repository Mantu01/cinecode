import { execFile, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { Composition } from "../core/types/index.js";
import { resolveBinary } from "../binary/resolver.js";
import { recordProcessSpawn } from "./instrumentation.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { createScopedTempDirSync, type ScopedTempDir } from "../pipeline/temp-dir.js";
import type { MediaCache, MediaMetadata } from "./cache.js";
import { closeDecoderPipe, openDecoderPipe, pullNextPipeFrame, type PipeHost } from "./decode-pipe.js";
import { DecodeFrameStore } from "./decode-spill.js";
import {
  DEFAULT_DISK_BUDGET,
  DEFAULT_MEMORY_BUDGET,
  DEFAULT_PREFETCH_AHEAD,
  type ActiveDecoderPipe,
  type DecodedFrame,
  type DecodeServiceStats,
  type SharedDecodeService,
  type SharedDecodeServiceOptions,
} from "./decode-types.js";
import { inspectMedia } from "./inspector.js";

export type {
  DecodedFrame,
  DecodeServiceStats,
  SharedDecodeService,
  SharedDecodeServiceOptions,
} from "./decode-types.js";

function findAffectedClips(composition: Composition | undefined, src: string): string[] {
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

export class DefaultSharedDecodeService implements SharedDecodeService {
  private readonly mediaCache: MediaCache;
  private readonly composition?: Composition;
  private readonly tempDir: string;
  private readonly ownedTemp: ScopedTempDir | null;
  private readonly prefetchAhead: number;
  private readonly onDecode?: (info: { src: string; startFrame: number; count: number }) => void;

  private readonly store: DecodeFrameStore;
  private readonly metadataCache = new Map<string, MediaMetadata>();
  private readonly keyframeCache = new Map<string, number[]>();
  private readonly activePipes = new Map<string, ActiveDecoderPipe>();
  private readonly activeProcesses = new Set<ChildProcess>();
  private readonly sourceLocks = new Map<string, Promise<void>>();
  private readonly pipeHost: PipeHost;

  private decodeCount = 0;
  private framesDecoded = 0;
  private aborted = false;

  constructor(options: SharedDecodeServiceOptions) {
    this.mediaCache = options.mediaCache;
    this.composition = options.composition;
    const memoryBudgetBytes = options.memoryBudgetBytes ?? DEFAULT_MEMORY_BUDGET;
    const diskBudgetBytes = options.diskBudgetBytes ?? DEFAULT_DISK_BUDGET;
    this.prefetchAhead = options.prefetchAhead ?? DEFAULT_PREFETCH_AHEAD;
    this.onDecode = options.onDecode;

    if (options.tempDir) {
      this.ownedTemp = null;
      this.tempDir = options.tempDir;
      mkdirSync(this.tempDir, { recursive: true });
    } else {
      this.ownedTemp = createScopedTempDirSync({ cacheDir: options.cacheDir, prefix: "decode" });
      this.tempDir = this.ownedTemp.path;
    }

    this.store = new DecodeFrameStore(this.tempDir, memoryBudgetBytes, diskBudgetBytes);
    this.pipeHost = {
      activePipes: this.activePipes,
      activeProcesses: this.activeProcesses,
      isAborted: () => this.aborted,
      onDecodeOpen: (src, startFrame) => {
        this.decodeCount += 1;
        this.onDecode?.({ src, startFrame, count: 1 });
      },
      onFrameDecoded: () => {
        this.framesDecoded += 1;
      },
    };
  }

  getOpenPipeCount(): number {
    return this.activePipes.size;
  }

  private async probeIdrKeyframes(src: string, fps: number): Promise<number[] | null> {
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

  async getKeyframeIndex(src: string): Promise<readonly number[]> {
    const cached = this.keyframeCache.get(src);
    if (cached) return cached;
    const metadata = await this.getMetadata(src);
    if (metadata.keyframes && metadata.keyframes.length > 0) {
      const existing = [...metadata.keyframes];
      this.keyframeCache.set(src, existing);
      return existing;
    }
    const probed = await this.probeIdrKeyframes(src, metadata.fps);
    if (probed && probed.length > 0) {
      this.keyframeCache.set(src, probed);
      await this.mediaCache.setMetadata(src, { ...metadata, keyframes: probed }).catch(() => undefined);
      return probed;
    }
    const gop = Math.max(1, Math.round(metadata.fps));
    const totalFrames = Math.max(1, Math.round(metadata.duration * metadata.fps));
    const list: number[] = [];
    for (let f = 0; f < totalFrames; f += gop) list.push(f);
    this.keyframeCache.set(src, list);
    return list;
  }

  setKeyframeIndex(src: string, keyframes: readonly number[]): void {
    this.keyframeCache.set(src, [...keyframes]);
  }

  getStats(): DecodeServiceStats {
    return {
      decodeCount: this.decodeCount,
      framesDecoded: this.framesDecoded,
      memoryHits: this.store.memoryHits,
      diskHits: this.store.diskHits,
      memoryBytes: this.store.currentMemoryBytes,
      diskBytes: this.store.currentDiskBytes,
      spillCount: this.store.spillCount,
      evictionCount: this.store.evictionCount,
    };
  }

  async requestFrame(src: string, frameIndex: number): Promise<DecodedFrame> {
    const results = await this.requestFrames(src, [frameIndex]);
    const frame = results.get(frameIndex);
    if (!frame) {
      throw createError(
        ErrorCode.CC4001,
        { frame: frameIndex, source: src, reason: "decode returned no frame" },
        { location: { file: src } },
      );
    }
    return frame;
  }

  async requestRange(src: string, startFrame: number, count: number): Promise<DecodedFrame[]> {
    if (count <= 0) return [];
    const indices: number[] = [];
    for (let i = 0; i < count; i += 1) indices.push(startFrame + i);
    const map = await this.requestFrames(src, indices);
    const list: DecodedFrame[] = [];
    for (const idx of indices) {
      const f = map.get(idx);
      if (f) list.push(f);
    }
    return list;
  }

  private assertNotAborted(): void {
    if (this.aborted) throw createError(ErrorCode.CC4003, { details: "decode service is cancelled" });
  }

  async requestFrames(src: string, frameIndices: readonly number[]): Promise<Map<number, DecodedFrame>> {
    this.assertNotAborted();
    if (frameIndices.length === 0) return new Map();

    const uniqueSorted = Array.from(new Set(frameIndices)).sort((a, b) => a - b);
    const results = new Map<number, DecodedFrame>();
    const missing: number[] = [];

    for (const frameIdx of uniqueSorted) {
      const hit = await this.store.tryRead(`${src}@${frameIdx}`);
      if (hit) results.set(frameIdx, hit);
      else missing.push(frameIdx);
    }
    if (missing.length === 0) return results;

    await this.runWithSourceLock(src, async () => {
      this.assertNotAborted();
      const metadata = await this.getMetadata(src);

      for (const targetFrame of missing) {
        this.assertNotAborted();
        const mem = this.store.memoryLru.get(`${src}@${targetFrame}`);
        if (mem) {
          results.set(targetFrame, mem.frame);
          continue;
        }

        let pipe = this.activePipes.get(src);
        const sequentialLimit = Math.max(30, this.prefetchAhead);
        if (!pipe || pipe.currentFrame > targetFrame || targetFrame - pipe.currentFrame > sequentialLimit) {
          await closeDecoderPipe(this.pipeHost, src);
          const keyframes = await this.getKeyframeIndex(src);
          let kf = 0;
          for (const k of keyframes) {
            if (k <= targetFrame && k > kf) kf = k;
          }
          pipe = await openDecoderPipe(this.pipeHost, src, kf, metadata);
        }

        while (pipe.currentFrame < targetFrame) {
          const fBuf = await pullNextPipeFrame(this.pipeHost, pipe);
          this.store.store(src, pipe.currentFrame - 1, {
            width: metadata.width,
            height: metadata.height,
            format: "rgba",
            buffer: fBuf,
          });
        }

        const targetBuf = await pullNextPipeFrame(this.pipeHost, pipe);
        const decoded: DecodedFrame = {
          width: metadata.width,
          height: metadata.height,
          format: "rgba",
          buffer: targetBuf,
        };
        this.store.store(src, targetFrame, decoded);
        results.set(targetFrame, decoded);
      }
    });

    return results;
  }

  private async runWithSourceLock<T>(src: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.sourceLocks.get(src) ?? Promise.resolve();
    let release: () => void = () => {};
    const next = new Promise<void>((res) => {
      release = res;
    });
    this.sourceLocks.set(src, next);
    try {
      await prev;
      return await fn();
    } finally {
      release();
      if (this.sourceLocks.get(src) === next) {
        this.sourceLocks.delete(src);
      }
    }
  }

  async getMetadata(src: string): Promise<MediaMetadata> {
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

    const cached = this.metadataCache.get(identity);
    if (cached) return cached;

    const fromMediaCache = await this.mediaCache.getMetadata(src).catch(() => null);
    if (fromMediaCache) {
      this.metadataCache.set(identity, fromMediaCache);
      return fromMediaCache;
    }

    try {
      const inspected = await inspectMedia(src, { cache: this.mediaCache, sourceDir: process.cwd() });
      this.metadataCache.set(identity, inspected);
      return inspected;
    } catch (err: unknown) {
      const affected = findAffectedClips(this.composition, src);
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

  async cancel(): Promise<void> {
    this.aborted = true;
    const err = createError(ErrorCode.CC4003, { details: "decode service is cancelled" });
    for (const [, pipe] of this.activePipes.entries()) {
      pipe.error = err;
      if (pipe.waiting) {
        const cb = pipe.waiting;
        pipe.waiting = null;
        cb(err);
      }
    }
    const procs = [...Array.from(this.activePipes.values(), (p) => p.process), ...this.activeProcesses];
    this.activePipes.clear();
    this.activeProcesses.clear();
    for (const proc of procs) {
      try {
        proc.kill("SIGKILL");
      } catch {
        // Note: already exited
      }
    }
  }

  async dispose(): Promise<void> {
    await this.cancel();
    this.store.clear();
    if (this.ownedTemp) {
      await this.ownedTemp.cleanup();
      return;
    }
    if (existsSync(this.tempDir)) {
      try {
        rmSync(this.tempDir, { recursive: true, force: true });
      } catch {
        // Note: temp dir may already be removed
      }
    }
  }
}

export function createSharedDecodeService(options: SharedDecodeServiceOptions): SharedDecodeService {
  return new DefaultSharedDecodeService(options);
}
