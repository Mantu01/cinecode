import type { MediaCache } from "../media/cache.js";
import { createError, ErrorCode } from "../errors/index.js";
import { decodeAudioFile } from "./decode.js";
import type { AudioBuffer } from "./types.js";

const ANALYSIS_SAMPLE_RATE = 48000;

let explicitHelperCache: MediaCache | undefined;

export function setVisualizerMediaCache(cache: MediaCache): void {
  explicitHelperCache = cache;
}

const decodedBuffersByCache = new WeakMap<MediaCache, Map<string, Promise<AudioBuffer | undefined>>>();

export function getAnalysisBuffer(src: string, cache?: MediaCache | null): Promise<AudioBuffer | undefined> {
  const effectiveCache = cache ?? explicitHelperCache;
  if (!effectiveCache) {
    return Promise.reject(
      createError(ErrorCode.CC4001, {
        frame: 0,
        source: src,
        reason: "Audio visualizer analysis requires an explicit MediaCache on RenderSession",
      }),
    );
  }
  let perCache = decodedBuffersByCache.get(effectiveCache);
  if (perCache === undefined) {
    perCache = new Map();
    decodedBuffersByCache.set(effectiveCache, perCache);
  }
  let pending = perCache.get(src);
  if (pending === undefined) {
    pending = loadAnalysisBuffer(src, effectiveCache);
    perCache.set(src, pending);
  }
  return pending;
}

async function loadAnalysisBuffer(src: string, cache: MediaCache): Promise<AudioBuffer | undefined> {
  try {
    const decoded = await decodeAudioFile(src, {
      cache,
      targetSampleRate: ANALYSIS_SAMPLE_RATE,
      targetChannels: 1,
    });
    return decoded.buffer;
  // Note: handled: optional value absent; caller handles the fallback
  } catch {
    return undefined;
  }
}

export function extractVisualizerSample(
  buffer: AudioBuffer,
  startSample: number,
  windowSize: number,
): Float32Array {
  const window = new Float32Array(windowSize);
  const channels = Math.max(1, buffer.channels);
  const first = Math.max(0, Math.floor(startSample));
  for (let i = 0; i < windowSize; i += 1) {
    const index = (first + i) * channels;
    if (index + channels - 1 >= buffer.data.length) break;
    let sum = 0;
    for (let c = 0; c < channels; c += 1) {
      sum += buffer.data[index + c]!;
    }
    window[i] = sum / channels;
  }
  return window;
}
