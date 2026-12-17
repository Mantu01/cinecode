import type { ChildProcess } from "node:child_process";
import type { Composition } from "../core/types/index.js";
import type { MediaCache, MediaMetadata } from "./cache.js";

export interface DecodedFrame {
  readonly width: number;
  readonly height: number;
  readonly format: "rgba";
  readonly buffer: Buffer;
}

export interface DecodeServiceStats {
  readonly decodeCount: number;
  readonly framesDecoded: number;
  readonly memoryHits: number;
  readonly diskHits: number;
  readonly memoryBytes: number;
  readonly diskBytes: number;
  readonly spillCount: number;
  readonly evictionCount: number;
}

export interface SharedDecodeServiceOptions {
  readonly mediaCache: MediaCache;
  readonly composition?: Composition;
  readonly memoryBudgetBytes?: number;
  readonly diskBudgetBytes?: number;
  readonly cacheDir?: string;
  readonly tempDir?: string;
  readonly rootDir?: string;
  readonly mediaDir?: string;
  readonly prefetchAhead?: number;
  readonly onDecode?: (info: { src: string; startFrame: number; count: number }) => void;
  readonly logger?: (msg: string) => void;
}

export interface SharedDecodeService {
  requestFrame(src: string, frameIndex: number): Promise<DecodedFrame>;
  requestFrames(src: string, frameIndices: readonly number[]): Promise<Map<number, DecodedFrame>>;
  requestRange(src: string, startFrame: number, count: number): Promise<DecodedFrame[]>;
  getKeyframeIndex?(src: string): Promise<readonly number[]>;
  setKeyframeIndex?(src: string, keyframes: readonly number[]): void;
  getOpenPipeCount?(): number;
  getMetadata?(src: string): Promise<MediaMetadata>;
  getStats(): DecodeServiceStats;
  cancel(): Promise<void>;
  dispose(): Promise<void>;
}

export interface MemoryEntry {
  readonly frame: DecodedFrame;
  readonly bytes: number;
}

export interface DiskEntry {
  readonly filePath: string;
  readonly width: number;
  readonly height: number;
  readonly format: "rgba";
  readonly bytes: number;
}

export interface ActiveDecoderPipe {
  readonly process: ChildProcess;
  currentFrame: number;
  readonly metadata: MediaMetadata;
  readonly frameBytes: number;
  chunks: Buffer[];
  totalBytes: number;
  ended: boolean;
  error: Error | null;
  waiting: ((err?: Error) => void) | null;
}

export const DEFAULT_MEMORY_BUDGET = 128 * 1024 * 1024;
export const DEFAULT_DISK_BUDGET = 512 * 1024 * 1024;
export const DEFAULT_PREFETCH_AHEAD = 8;
