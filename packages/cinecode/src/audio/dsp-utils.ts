import { random } from "../core/random/prng.js";
import { createError, ErrorCode } from "../errors/codes.js";
import type { AudioBuffer } from "./types.js";

export interface ScheduledAudioEvent<T = unknown> {
  readonly id?: string;
  readonly time: number;
  readonly sample: number;
  readonly data?: T;
}

export interface AudioEventInput<T = unknown> {
  readonly id?: string;
  readonly time: number;
  readonly data?: T;
}

export interface AudioVariationOptions {
  readonly cents?: number;
  readonly db?: number;
  readonly ms?: number;
}

export interface AudioVariationResult<T = unknown> {
  readonly index?: number;
  readonly item?: T;
  readonly cents: number;
  readonly pitchFactor: number;
  readonly db: number;
  readonly gain: number;
  readonly offsetSec: number;
}

export interface LoopPoints {
  readonly startSample: number;
  readonly endSample: number;
  readonly rootPitchHz?: number;
}

function sinc(x: number): number {
  if (Math.abs(x) < 1e-8) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

/** Band-limited Hann-windowed sinc resampler for alias-free rate or pitch changes. */
export function resampleSinc(source: AudioBuffer, targetRate: number, taps = 16): AudioBuffer {
  if (!Number.isFinite(targetRate) || targetRate <= 0) {
    throw createError(ErrorCode.CC3106, { clip: "resampleSinc", reason: `invalid targetRate ${targetRate}` });
  }
  const ratio = source.sampleRate / targetRate;
  if (ratio === 1) return source;
  const half = Math.max(2, Math.min(64, Math.ceil((taps / 2) * Math.max(1, ratio))));
  const cutoff = Math.min(1, 1 / ratio);
  const length = Math.max(1, Math.round(source.length / ratio));
  const out = new Float32Array(length * source.channels);
  for (let i = 0; i < length; i += 1) {
    const pos = i * ratio;
    const center = Math.floor(pos);
    for (let c = 0; c < source.channels; c += 1) {
      let sum = 0;
      let norm = 0;
      for (let k = -half; k <= half; k += 1) {
        const idx = center + k;
        if (idx < 0 || idx >= source.length) continue;
        const d = pos - idx;
        const win = 0.5 * (1 + Math.cos((Math.PI * d) / (half + 1)));
        const w = cutoff * sinc(d * cutoff) * win;
        sum += source.data[idx * source.channels + c]! * w;
        norm += w;
      }
      out[i * source.channels + c] = norm > 1e-8 ? sum / norm : 0;
    }
  }
  return { sampleRate: targetRate, channels: source.channels, length, data: out };
}

/** Pitch-preserving deterministic WSOLA overlap-add time-stretch. `rate > 1` speeds up (shorter). */
export function timeStretch(source: AudioBuffer, rate: number, windowSize = 1024): AudioBuffer {
  if (!Number.isFinite(rate) || rate <= 0) {
    throw createError(ErrorCode.CC3106, { clip: "timeStretch", reason: `invalid rate ${rate}` });
  }
  if (Math.abs(rate - 1) < 1e-6 || source.length < 4) return source;
  const win = Math.max(64, Math.min(source.length, windowSize & ~1));
  const hopOut = win >> 1;
  const hopIn = hopOut * rate;
  const search = Math.min(hopOut >> 1, 128);
  const outLen = Math.max(1, Math.round(source.length / rate));
  const out = new Float32Array(outLen * source.channels);
  const norm = new Float32Array(outLen);
  const hann = new Float32Array(win);
  for (let i = 0; i < win; i += 1) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (win - 1)));

  let outPos = 0;
  let lastIn = 0;
  while (outPos < outLen) {
    const targetIn = Math.round((outPos / hopOut) * hopIn);
    let bestIn = Math.max(0, Math.min(source.length - 1, targetIn));
    if (outPos > 0 && search > 0 && targetIn + 4 < source.length) {
      let bestScore = -Infinity;
      const refStart = Math.min(source.length - 1, lastIn + hopOut);
      const cmpLen = Math.min(hopOut >> 1, source.length - refStart, win);
      if (cmpLen > 1) {
        for (let off = -search; off <= search; off += 4) {
          const cand = targetIn + off;
          if (cand < 0 || cand + cmpLen >= source.length) continue;
          let score = 0;
          for (let i = 0; i < cmpLen; i += 2) {
            score += source.data[(refStart + i) * source.channels]! * source.data[(cand + i) * source.channels]!;
          }
          if (score > bestScore) { bestScore = score; bestIn = cand; }
        }
      }
    }
    const copyLen = Math.min(win, outLen - outPos, source.length - bestIn);
    for (let i = 0; i < copyLen; i += 1) {
      const w = hann[i]!;
      norm[outPos + i]! += w;
      for (let c = 0; c < source.channels; c += 1) {
        out[(outPos + i) * source.channels + c]! += source.data[(bestIn + i) * source.channels + c]! * w;
      }
    }
    lastIn = bestIn;
    outPos += hopOut;
  }
  for (let i = 0; i < outLen; i += 1) {
    const n = norm[i]!;
    if (n > 1e-6) {
      for (let c = 0; c < source.channels; c += 1) out[i * source.channels + c]! /= n;
    }
  }
  return { sampleRate: source.sampleRate, channels: source.channels, length: outLen, data: out };
}

/** Shifts pitch by `semitones` while preserving duration via WSOLA + sinc resampling. */
export function pitchShift(source: AudioBuffer, semitones: number): AudioBuffer {
  if (!Number.isFinite(semitones)) {
    throw createError(ErrorCode.CC3106, { clip: "pitchShift", reason: `invalid semitones ${semitones}` });
  }
  if (Math.abs(semitones) < 1e-6) return source;
  const factor = 2 ** (semitones / 12);
  // Note: stretch first by 1/factor, then resample at sampleRate * factor back to sampleRate
  const stretched = timeStretch(source, 1 / factor);
  const shifted = resampleSinc({ ...stretched, sampleRate: source.sampleRate * factor }, source.sampleRate);
  if (shifted.length === source.length) return shifted;
  const out = new Float32Array(source.length * source.channels);
  out.set(shifted.data.subarray(0, Math.min(shifted.data.length, out.length)));
  return { sampleRate: source.sampleRate, channels: source.channels, length: source.length, data: out };
}

/** Converts timed audio events into sample-accurate sorted markers (`n = round(t * sr)`). */
export function scheduleEvents<T>(events: readonly AudioEventInput<T>[], sampleRate: number): ScheduledAudioEvent<T>[] {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw createError(ErrorCode.CC3106, { clip: "scheduleEvents", reason: `invalid sampleRate ${sampleRate}` });
  }
  return events
    .map((event) => {
      if (!Number.isFinite(event.time) || event.time < 0) {
        throw createError(ErrorCode.CC3106, { clip: event.id ?? "event", reason: `event time must be finite and >= 0, got ${event.time}` });
      }
      return {
        ...(event.id !== undefined ? { id: event.id } : {}),
        time: event.time,
        sample: Math.round(event.time * sampleRate),
        ...(event.data !== undefined ? { data: event.data } : {}),
      };
    })
    .sort((a, b) => a.sample - b.sample);
}

/** Mixes a source buffer into `target` at exact sample index `Math.round(timeSec * target.sampleRate)`. */
export function placeEvent(target: AudioBuffer, source: AudioBuffer, timeSec: number, gain = 1): number {
  if (!Number.isFinite(timeSec) || timeSec < 0) {
    throw createError(ErrorCode.CC3106, { clip: "placeEvent", reason: `event time must be finite and >= 0, got ${timeSec}` });
  }
  if (source.sampleRate !== target.sampleRate) {
    throw createError(ErrorCode.CC3106, {
      clip: "placeEvent",
      reason: `source sampleRate (${source.sampleRate}) must match target sampleRate (${target.sampleRate})`,
    });
  }
  const start = Math.round(timeSec * target.sampleRate);
  const channels = Math.min(target.channels, source.channels);
  const count = Math.min(source.length, Math.max(0, target.length - start));
  for (let i = 0; i < count; i += 1) {
    for (let c = 0; c < channels; c += 1) {
      target.data[(start + i) * target.channels + c]! += source.data[i * source.channels + c]! * gain;
    }
  }
  return start;
}

/** Generates deterministic round-robin selection and pitch/gain/time jitter for audio variation. */
export function audioVariation<T>(seed: number, items?: readonly T[], options: AudioVariationOptions = {}): AudioVariationResult<T> {
  const rng = random(seed >>> 0);
  const index = items && items.length > 0 ? rng.int(items.length) : undefined;
  const cents = options.cents ? rng.range(-options.cents, options.cents) : 0;
  const db = options.db ? rng.range(-options.db, options.db) : 0;
  const offsetSec = options.ms ? rng.range(-options.ms, options.ms) / 1000 : 0;
  return {
    ...(index !== undefined ? { index, item: items![index] } : {}),
    cents,
    pitchFactor: 2 ** (cents / 1200),
    db,
    gain: 10 ** (db / 20),
    offsetSec,
  };
}

/** Finds nearest upward zero-crossing near `sample` for click-free looping. */
export function findZeroCrossing(buffer: AudioBuffer, sample: number, window = 256, channel = 0): number {
  const ch = Math.min(Math.max(0, channel), buffer.channels - 1);
  const target = Math.max(1, Math.min(buffer.length - 1, Math.round(sample)));
  const lo = Math.max(1, target - window);
  const hi = Math.min(buffer.length - 1, target + window);
  let best = target;
  let bestDist = Infinity;
  for (let i = lo; i <= hi; i += 1) {
    const prev = buffer.data[(i - 1) * buffer.channels + ch]!;
    const curr = buffer.data[i * buffer.channels + ch]!;
    if (prev <= 0 && curr >= 0) {
      const dist = Math.abs(i - target);
      if (dist < bestDist) { bestDist = dist; best = i; }
    }
  }
  return best;
}

/** Builds zero-crossing-aligned loop-point metadata. */
export function createLoopPoints(buffer: AudioBuffer, startSec: number, endSec: number, rootPitchHz?: number): LoopPoints {
  const startSample = findZeroCrossing(buffer, startSec * buffer.sampleRate);
  const endSample = findZeroCrossing(buffer, endSec * buffer.sampleRate);
  if (endSample <= startSample) {
    throw createError(ErrorCode.CC3106, { clip: "loop", reason: `loop end (${endSample}) must follow start (${startSample})` });
  }
  return { startSample, endSample, ...(rootPitchHz !== undefined ? { rootPitchHz } : {}) };
}

/** Removes isolated single-sample clicks/spikes by linear interpolation from neighbors. */
export function declick(buffer: AudioBuffer, threshold = 0.5): AudioBuffer {
  const out = new Float32Array(buffer.data);
  for (let i = 1; i < buffer.length - 1; i += 1) {
    for (let c = 0; c < buffer.channels; c += 1) {
      const idx = i * buffer.channels + c;
      const prev = buffer.data[(i - 1) * buffer.channels + c]!;
      const curr = buffer.data[idx]!;
      const next = buffer.data[(i + 1) * buffer.channels + c]!;
      const interp = 0.5 * (prev + next);
      if (Math.abs(curr - interp) > threshold && Math.abs(prev - next) < threshold * 0.5) {
        out[idx] = interp;
      }
    }
  }
  return { sampleRate: buffer.sampleRate, channels: buffer.channels, length: buffer.length, data: out };
}
