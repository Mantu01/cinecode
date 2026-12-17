import type { Composition } from "../core/types/index.js";
import { compositionTotalFrames } from "../core/time/index.js";
import { ErrorCode } from "../errors/codes.js";
import type { RenderCache } from "./cache.js";
import {
  DEFAULT_RECOVERY,
  createFallbackFrameBuffer,
  resolveStrategy,
  type RecoveryPolicy,
} from "./recovery.js";
import type { FrameChunk, FrameManager } from "./worker-types.js";
import type { ProgressReporter } from "./progress.js";

export interface ChunkIdentity {
  readonly id: string;
  readonly chunkIndex: number;
  readonly partIndex: number;
  readonly startFrame: number;
  readonly endFrame: number;
}

export function formatChunkId(
  chunkIndex: number,
  partIndex: number,
  startFrame: number,
  endFrame: number,
): string {
  return `chunk-${chunkIndex}.part-${partIndex}[${startFrame}..${endFrame}]`;
}

export function createChunkIdentity(
  chunkIndex: number,
  partIndex: number,
  startFrame: number,
  endFrame: number,
): ChunkIdentity {
  return {
    id: formatChunkId(chunkIndex, partIndex, startFrame, endFrame),
    chunkIndex,
    partIndex,
    startFrame,
    endFrame,
  };
}

export interface FrameChunkShape {
  readonly identity: ChunkIdentity;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly frames: readonly number[];
}

export function createChunks(totalFrames: number, chunkSize: number): FrameChunkShape[] {
  const chunks: FrameChunkShape[] = [];
  let chunkIndex = 0;
  for (let start = 0; start < totalFrames; start += chunkSize) {
    const end = Math.min(start + chunkSize, totalFrames);
    const frames: number[] = [];
    for (let f = start; f < end; f++) frames.push(f);
    chunks.push({
      identity: createChunkIdentity(chunkIndex, 0, start, end),
      startFrame: start,
      endFrame: end,
      frames,
    });
    chunkIndex++;
  }
  return chunks;
}

export function splitChunk(chunk: FrameChunkShape, maxFramesPerPart: number): FrameChunkShape[] {
  if (chunk.frames.length <= maxFramesPerPart || maxFramesPerPart <= 0) return [chunk];
  const parts: FrameChunkShape[] = [];
  let partIndex = 0;
  for (let i = 0; i < chunk.frames.length; i += maxFramesPerPart) {
    const slice = chunk.frames.slice(i, i + maxFramesPerPart);
    const startFrame = slice[0]!;
    const endFrame = slice[slice.length - 1]! + 1;
    parts.push({
      identity: createChunkIdentity(chunk.identity.chunkIndex, partIndex, startFrame, endFrame),
      startFrame,
      endFrame,
      frames: slice,
    });
    partIndex++;
  }
  return parts;
}

export function estimateComplexity(composition: Composition): number {
  let complexity = 0;
  for (const track of composition.rootTimeline.tracks) {
    if (track.kind === "audio") continue;
    for (const clip of track.clips) {
      const typedClip = clip as {
        effects?: unknown[];
        transitionIn?: boolean;
        transitionOut?: boolean;
        matte?: unknown;
        mask?: unknown;
      };
      complexity += typedClip.effects?.length ?? 0;
      if (typedClip.transitionIn || typedClip.transitionOut) complexity += 0.5;
      if (typedClip.matte) complexity += 0.3;
      if (typedClip.mask) complexity += 0.2;
    }
  }
  return complexity;
}

export function resolveChunkSize(composition: Composition, defaultChunkSize = 32): number {
  const totalFrames = compositionTotalFrames(composition);
  if (totalFrames < 300) return 128;
  if (totalFrames > 10000) return 16;
  if (estimateComplexity(composition) > 5) return 8;
  return defaultChunkSize;
}

export interface ChunkPartitionResult {
  readonly reusedByChunk: Map<number, readonly { index: number; buffer: Buffer }[]>;
  readonly cachedGapsByChunk: Map<number, ReadonlyMap<number, Buffer>>;
  readonly chunksToRender: { chunkIndex: number; chunk: FrameChunk }[];
}

export async function partitionChunksForRender(params: {
  readonly chunks: readonly FrameChunk[];
  readonly renderCache: RenderCache;
  readonly compositionHash: string;
  readonly noCache: boolean;
  readonly fresh: boolean;
  readonly canResume: boolean;
  readonly resumedFrames: ReadonlySet<number>;
}): Promise<ChunkPartitionResult> {
  const { chunks, renderCache, compositionHash, noCache, fresh, canResume, resumedFrames } = params;
  const reusedByChunk = new Map<number, readonly { index: number; buffer: Buffer }[]>();
  const cachedGapsByChunk = new Map<number, ReadonlyMap<number, Buffer>>();
  const chunksToRender: { chunkIndex: number; chunk: FrameChunk }[] = [];

  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
    const chunk = chunks[chunkIndex]!;
    if (!noCache && !fresh) {
      if (canResume) {
        if (chunk.frames.every((frameIndex) => resumedFrames.has(frameIndex))) {
          const cachedChunk = await renderCache.getChunk(compositionHash, chunkIndex);
          const exactChunk =
            cachedChunk !== null &&
            cachedChunk.length === chunk.frames.length &&
            cachedChunk.every((frame, at) => frame.index === chunk.frames[at]);
          if (cachedChunk && exactChunk) {
            reusedByChunk.set(chunkIndex, cachedChunk);
            continue;
          }
        }
        const cachedByIndex = new Map<number, Buffer>();
        for (const frameIndex of chunk.frames) {
          const buffer = await renderCache.getFrame(compositionHash, frameIndex);
          if (buffer) cachedByIndex.set(frameIndex, buffer);
        }
        const missingFrames = chunk.frames.filter((frameIndex) => !resumedFrames.has(frameIndex) || !cachedByIndex.has(frameIndex));
        if (missingFrames.length === 0) {
          reusedByChunk.set(
            chunkIndex,
            chunk.frames.map((index) => ({ index, buffer: cachedByIndex.get(index)! })),
          );
          continue;
        }
        const reusableCache = new Map<number, Buffer>();
        for (const [frameIndex, buffer] of cachedByIndex) {
          if (resumedFrames.has(frameIndex)) reusableCache.set(frameIndex, buffer);
        }
        if (reusableCache.size > 0) cachedGapsByChunk.set(chunkIndex, reusableCache);
        chunksToRender.push({ chunkIndex, chunk: { ...chunk, frames: missingFrames } });
        continue;
      }
      const cachedFrames = await renderCache.getChunk(compositionHash, chunkIndex);
      const exactChunk =
        cachedFrames !== null &&
        cachedFrames.length === chunk.frames.length &&
        cachedFrames.every((frame, at) => frame.index === chunk.frames[at]);
      if (cachedFrames && exactChunk) {
        reusedByChunk.set(chunkIndex, cachedFrames);
        continue;
      }
    }
    chunksToRender.push({ chunkIndex, chunk });
  }

  return { reusedByChunk, cachedGapsByChunk, chunksToRender };
}

export async function handleChunkFailure(params: {
  readonly result: { chunkIndex: number; error?: string; frames: readonly { readonly index: number; readonly buffer: Buffer }[] };
  readonly chunksToRender: readonly { chunkIndex: number; chunk: FrameChunk }[];
  readonly workerManager: FrameManager;
  readonly recovery?: RecoveryPolicy;
  readonly processedComposition: Composition;
  readonly reporter: ProgressReporter;
}): Promise<readonly { readonly index: number; readonly buffer: Buffer }[]> {
  const { result, chunksToRender, workerManager, recovery, processedComposition, reporter } = params;
  if (!result.error) return result.frames;

  const strategy = resolveStrategy(recovery, "frame");
  const allowFallback = recovery?.fallbackFrame ?? DEFAULT_RECOVERY.fallbackFrame;
  const chunkError = new Error(result.error);
  if (strategy === "abort") throw chunkError;

  let recoveredFrames: readonly { readonly index: number; readonly buffer: Buffer }[] | null = null;
  if (strategy === "retry") {
    const retries = Math.max(0, recovery?.maxRetries ?? DEFAULT_RECOVERY.maxRetries);
    for (let attempt = 1; attempt <= retries; attempt += 1) {
      const targetChunk = chunksToRender.find((c) => c.chunkIndex === result.chunkIndex)?.chunk;
      if (targetChunk) {
        const retryResults = await workerManager.processChunks([targetChunk]);
        const retryResult = retryResults[0];
        if (retryResult && !retryResult.error) {
          recoveredFrames = retryResult.frames;
          reporter.reportWarning(`[CC4001] chunk ${result.chunkIndex} recovered on retry ${attempt}: ${result.error}`);
          break;
        }
      }
    }
  }

  if (recoveredFrames) return recoveredFrames;

  if ((strategy === "skip" || strategy === "retry") && allowFallback) {
    const targetChunk = chunksToRender.find((c) => c.chunkIndex === result.chunkIndex)?.chunk;
    const framesList = targetChunk ? targetChunk.frames : result.frames.map((f) => f.index);
    reporter.reportDegradation(
      `[CC4001] chunk ${result.chunkIndex} failed: ${result.error} — placeholder frames substituted for ${framesList.length} frame(s)`,
      {
        code: ErrorCode.CC4001,
        what: `chunk ${result.chunkIndex} failed to render`,
        input: processedComposition.name,
        instead: `${framesList.length} placeholder frame(s) substituted`,
      },
    );
    return framesList.map((frame) => ({ index: frame, buffer: createFallbackFrameBuffer(processedComposition) }));
  }

  throw chunkError;
}
