import type { ByteBudget } from "./memory.js";
import { estimateChunkBytes, estimateFrameBytes, formatBytes } from "./memory.js";
import type { FrameChunk } from "./chunk-identity.js";
import { splitChunk } from "./chunk-identity.js";

export function chunkBytes(
  chunk: FrameChunk,
  frameWidth: number,
  frameHeight: number,
  bitDepth: 8 | 10 = 8,
): number {
  return estimateChunkBytes(chunk.frames.length, frameWidth, frameHeight, 0, bitDepth);
}

export function chunkLimit(maxChunkBytes: number | undefined, budget: ByteBudget | undefined): number | undefined {
  if (maxChunkBytes === undefined) return budget?.limitBytes;
  return Math.min(maxChunkBytes, budget?.limitBytes ?? maxChunkBytes);
}

export function assertChunkFits(bytes: number, limit: number | undefined): void {
  if (limit !== undefined && bytes > limit) {
    throw new Error(
      `Render chunk needs ${formatBytes(bytes)} of frames, over the ${formatBytes(limit)} chunk budget. Reduce the chunk size or raise the render memory budget.`,
    );
  }
}

export function planChunks(
  chunks: readonly FrameChunk[],
  frameWidth: number,
  frameHeight: number,
  maxChunkBytes: number | undefined,
  budget: ByteBudget | undefined,
  bitDepth: 8 | 10 = 8,
  maxSlotFrames?: number,
): FrameChunk[] {
  const limit = maxChunkBytes ?? budget?.limitBytes;
  const planned: FrameChunk[] = [];
  for (const chunk of chunks) {
    const bytes = chunkBytes(chunk, frameWidth, frameHeight, bitDepth);
    const frameSize = Math.max(1, estimateFrameBytes(frameWidth, frameHeight, bitDepth));
    const maxByBytes = limit !== undefined ? Math.max(1, Math.floor(limit / frameSize)) : chunk.frames.length;
    const maxBySlots = maxSlotFrames !== undefined && maxSlotFrames > 0 ? maxSlotFrames : chunk.frames.length;
    const maxFrames = Math.max(1, Math.min(maxByBytes, maxBySlots));
    if (((limit !== undefined && bytes > limit) || chunk.frames.length > maxFrames) && chunk.frames.length > 1) {
      planned.push(...splitChunk(chunk, maxFrames));
    } else {
      planned.push(chunk);
    }
  }
  return planned;
}
