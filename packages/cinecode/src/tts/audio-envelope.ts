import type { AudioBuffer } from "../audio/types.js";
import {
  enforceMinimumVisemeDwell,
  normalizeVisemeCode,
  visemeIndex,
  visemeOpenAmount,
  type PhonemeVisemeCue,
  type VisemeCode,
} from "./phoneme-g2p.js";
import type { WordBoundary } from "./ssml-parser.js";

export interface AudioEnvelopeWindow {
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly rms: number;
  readonly peak: number;
  readonly zeroCrossingRate: number;
  readonly isSilent: boolean;
}

export interface AudioEnvelopeOptions {
  readonly fps?: number;
  readonly windowSeconds?: number;
  readonly silenceThreshold?: number;
  readonly minDwellFrames?: number;
}

export interface LipSyncSample {
  readonly timeSeconds: number;
  readonly viseme: VisemeCode;
  readonly index: number;
  readonly openAmount: number;
  readonly boundaryIndex: number;
  readonly text?: string;
}

/** Computes RMS energy, peak amplitude, and zero-crossing rate per time window for an `AudioBuffer`. */
export function analyzeAudioEnvelope(
  buffer: AudioBuffer,
  options: AudioEnvelopeOptions = {},
): readonly AudioEnvelopeWindow[] {
  const sampleRate = buffer.sampleRate > 0 ? buffer.sampleRate : 22050;
  const channels = Math.max(1, buffer.channels);
  const totalSamples = Math.min(buffer.length, Math.floor(buffer.data.length / channels));
  if (totalSamples <= 0) return [];

  const fps = options.fps && options.fps > 0 ? options.fps : 24;
  const windowSeconds = options.windowSeconds && options.windowSeconds > 0 ? options.windowSeconds : 1 / fps;
  const silenceThreshold = options.silenceThreshold ?? 0.015;
  const samplesPerWindow = Math.max(1, Math.round(sampleRate * windowSeconds));

  const windows: AudioEnvelopeWindow[] = [];
  for (let start = 0; start < totalSamples; start += samplesPerWindow) {
    const end = Math.min(totalSamples, start + samplesPerWindow);
    const count = Math.max(1, end - start);
    let sumSq = 0;
    let peak = 0;
    let zeroCrossings = 0;
    let prevSample = 0;

    for (let s = start; s < end; s++) {
      let mono = 0;
      const base = s * channels;
      for (let ch = 0; ch < channels; ch++) {
        mono += buffer.data[base + ch] ?? 0;
      }
      mono /= channels;
      const abs = Math.abs(mono);
      if (abs > peak) peak = abs;
      sumSq += mono * mono;
      if (s > start && ((prevSample >= 0 && mono < 0) || (prevSample < 0 && mono >= 0))) {
        zeroCrossings += 1;
      }
      prevSample = mono;
    }

    const rms = Math.sqrt(sumSq / count);
    const zeroCrossingRate = count > 1 ? zeroCrossings / (count - 1) : 0;
    windows.push({
      startSeconds: start / sampleRate,
      endSeconds: end / sampleRate,
      rms,
      peak,
      zeroCrossingRate,
      isSilent: rms < silenceThreshold,
    });
  }
  return windows;
}

function measureSliceEnergy(
  windows: readonly AudioEnvelopeWindow[],
  startSeconds: number,
  endSeconds: number,
): { rms: number; peak: number; zcr: number; activeWindows: number; totalWindows: number } {
  if (windows.length === 0 || endSeconds <= startSeconds) {
    return { rms: 0, peak: 0, zcr: 0, activeWindows: 0, totalWindows: 0 };
  }
  let weightedRms = 0;
  let weightedZcr = 0;
  let totalOverlap = 0;
  let maxPeak = 0;
  let count = 0;
  let active = 0;
  for (const w of windows) {
    const overlap = Math.min(w.endSeconds, endSeconds) - Math.max(w.startSeconds, startSeconds);
    if (overlap <= 1e-6) continue;
    weightedRms += w.rms * overlap;
    weightedZcr += w.zeroCrossingRate * overlap;
    totalOverlap += overlap;
    if (w.peak > maxPeak) maxPeak = w.peak;
    if (!w.isSilent) active += 1;
    count += 1;
  }
  if (totalOverlap <= 0 || count === 0) {
    return { rms: 0, peak: 0, zcr: 0, activeWindows: 0, totalWindows: 0 };
  }
  return {
    rms: weightedRms / totalOverlap,
    peak: maxPeak,
    zcr: weightedZcr / totalOverlap,
    activeWindows: active,
    totalWindows: count,
  };
}

/**
 * Aligns G2P lip-sync boundaries against rendered `AudioBuffer` RMS energy and ZCR so silent spans
 * lock cleanly to `"rest"`, voiced peaks drive open `"AI"`/`"O"` shapes, and dwell stays `>= 2f`.
 */
export function alignBoundariesWithAudioEnvelope(
  boundaries: readonly WordBoundary[],
  buffer: AudioBuffer,
  options: AudioEnvelopeOptions = {},
): readonly PhonemeVisemeCue[] {
  if (boundaries.length === 0) return [];
  const fps = options.fps && options.fps > 0 ? options.fps : 24;
  const silenceThreshold = options.silenceThreshold ?? 0.015;
  const minDwellFrames = options.minDwellFrames ?? 2;
  const windows = analyzeAudioEnvelope(buffer, options);

  const aligned: PhonemeVisemeCue[] = boundaries.map((b) => {
    const baseViseme = normalizeVisemeCode(b.viseme);
    const phoneme = (b as { phoneme?: string }).phoneme ?? baseViseme;
    const word = (b as { word?: string }).word;
    const energy = measureSliceEnergy(windows, b.startSeconds, b.endSeconds);
    const hasSignal = energy.totalWindows === 0 ? baseViseme !== "rest" : energy.rms >= silenceThreshold;
    let viseme: VisemeCode = hasSignal ? baseViseme : "rest";
    if (hasSignal && viseme === "rest" && b.text.replace(/[^a-z0-9]/gi, "").length > 0) {
      viseme = energy.zcr < 0.2 ? "O" : "E";
    } else if (hasSignal && energy.rms >= 0.25 && energy.zcr < 0.16 && (viseme === "E" || viseme === "U" || viseme === "L")) {
      viseme = viseme === "U" ? "O" : "AI";
    }
    const baseOpen = visemeOpenAmount(viseme);
    const energyBoost = hasSignal && energy.totalWindows > 0 ? Math.min(1, energy.rms / 0.25) : baseOpen;
    const openAmount = viseme === "rest" ? 0 : Math.max(0.1, Math.min(1, baseOpen * 0.65 + energyBoost * 0.35));
    return {
      text: b.text,
      phoneme,
      ...(word !== undefined ? { word } : {}),
      startSeconds: b.startSeconds,
      endSeconds: b.endSeconds,
      viseme,
      index: visemeIndex(viseme),
      openAmount,
    };
  });

  return enforceMinimumVisemeDwell(aligned, fps, minDwellFrames, true);
}

/**
 * Samples a lip-sync curve (`WordBoundary[]` or synthesized track result) at `timeSeconds` for driving
 * `CelClip.index` / procedural character mouth switches.
 */
export function sampleLipSyncCurve(
  source:
    | readonly WordBoundary[]
    | { readonly boundaries?: readonly WordBoundary[]; readonly wordBoundaries?: readonly WordBoundary[] },
  timeSeconds: number,
): LipSyncSample {
  const boundaries = Array.isArray(source)
    ? source
    : (source as { boundaries?: readonly WordBoundary[]; wordBoundaries?: readonly WordBoundary[] }).boundaries ??
      (source as { wordBoundaries?: readonly WordBoundary[] }).wordBoundaries ??
      [];
  if (!Number.isFinite(timeSeconds) || boundaries.length === 0) {
    return { timeSeconds: Math.max(0, timeSeconds || 0), viseme: "rest", index: 0, openAmount: 0, boundaryIndex: -1 };
  }

  let lo = 0;
  let hi = boundaries.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const item = boundaries[mid]!;
    if (timeSeconds < item.startSeconds) {
      hi = mid - 1;
    } else if (timeSeconds >= item.endSeconds) {
      lo = mid + 1;
    } else {
      const viseme = normalizeVisemeCode(item.viseme);
      const openAmount =
        typeof (item as { openAmount?: unknown }).openAmount === "number"
          ? ((item as { openAmount: number }).openAmount)
          : visemeOpenAmount(viseme);
      return {
        timeSeconds,
        viseme,
        index: visemeIndex(viseme),
        openAmount,
        boundaryIndex: mid,
        text: item.text,
      };
    }
  }

  return { timeSeconds, viseme: "rest", index: 0, openAmount: 0, boundaryIndex: -1 };
}
