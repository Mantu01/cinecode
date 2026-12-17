import {
  applyTruePeakLimiterWithPeak,
  type TruePeakLimiterOptions,
  type TruePeakLimiterResult,
} from "./true-peak-limiter.js";
import type { AudioBuffer } from "./types.js";

export type { TruePeakLimiterOptions, TruePeakLimiterResult };

export interface LimiterResult {
  readonly buffer: AudioBuffer;
  readonly engaged: boolean;
  readonly peakLevel: number;
  readonly limiterGain: number;
  readonly limiterDuration: number;
  readonly warningCode: string | null;
  readonly warningMessage: string | null;
}

export interface LimiterOptions {
  readonly threshold: number;
  readonly attackTime: number;
  readonly releaseTime: number;
  readonly lookaheadTime: number;
  readonly sampleRate: number;
}

export interface BlockLimiter {
  processBlock(data: Float32Array, blockStart: number, frames: number): void;
  readonly peakAfter: number;
  readonly engaged: boolean;
  readonly limitedFrames: number;
}

export const LIMITER_CEILING = 0.95;
export const LIMITER_LOOKAHEAD_SECONDS = 0.001;
export const LIMITER_RELEASE_SECONDS = 0.1;
export const TRUE_PEAK_OVERSAMPLING = 4;

const DEFAULT_OPTIONS: LimiterOptions = {
  threshold: 0.95,
  attackTime: 0.003,
  releaseTime: 0.1,
  lookaheadTime: 0.001,
  sampleRate: 48000,
};

export function createLimiter(options: Partial<LimiterOptions> = {}): {
  process: (buffer: AudioBuffer) => LimiterResult;
  setThreshold: (threshold: number) => void;
  setAttackTime: (time: number) => void;
  setReleaseTime: (time: number) => void;
} {
  let opts = { ...DEFAULT_OPTIONS, ...options };

  function calculateEnvelope(buffer: AudioBuffer): Float32Array {
    const { data, sampleRate, channels } = buffer;
    const length = data.length / channels;
    const envelope = new Float32Array(length);
    const lookaheadSamples = Math.floor(opts.lookaheadTime * sampleRate);
    const attackRate = 1 / (opts.attackTime * sampleRate);
    const releaseRate = 1 / (opts.releaseTime * sampleRate);
    let envValue = 1;

    for (let i = 0; i < length; i++) {
      let maxAhead = 0;
      const lookaheadEnd = Math.min(i + lookaheadSamples, length - 1);
      for (let j = i; j <= lookaheadEnd; j++) {
        for (let c = 0; c < channels; c++) {
          const abs = Math.abs(data[j * channels + c]!);
          if (abs > maxAhead) maxAhead = abs;
        }
      }
      const targetGain = maxAhead > opts.threshold ? opts.threshold / maxAhead : 1;
      envValue = targetGain < envValue ? Math.max(targetGain, envValue - attackRate) : Math.min(1, envValue + releaseRate);
      envelope[i] = envValue;
    }
    return envelope;
  }

  return {
    process(buffer: AudioBuffer): LimiterResult {
      const { data, sampleRate, channels, length } = buffer;
      const envelope = calculateEnvelope(buffer);
      let engaged = false;
      let limiterGain = 1;
      let limiterDuration = 0;
      let inLimiter = false;
      let limiterStartSample = 0;
      let peakLevel = 0;

      for (let i = 0; i < length; i++) {
        for (let c = 0; c < channels; c++) {
          const abs = Math.abs(data[i * channels + c]!);
          if (abs > peakLevel) peakLevel = abs;
        }
        const gain = envelope[i]!;
        if (gain < 1 && !inLimiter) {
          inLimiter = true;
          engaged = true;
          limiterStartSample = i;
        } else if (gain >= 1 && inLimiter) {
          inLimiter = false;
          limiterDuration += (i - limiterStartSample) / sampleRate;
        }
        if (gain < limiterGain) limiterGain = gain;
        for (let c = 0; c < channels; c++) data[i * channels + c]! *= gain;
      }
      if (inLimiter) limiterDuration += (length - limiterStartSample) / sampleRate;

      return {
        buffer,
        engaged,
        peakLevel,
        limiterGain,
        limiterDuration,
        warningCode: engaged ? "CC5001" : null,
        warningMessage: engaged
          ? `Limiter engaged: peak=${peakLevel.toFixed(3)}, gain reduction=${(20 * Math.log10(limiterGain)).toFixed(1)}dB, duration=${limiterDuration.toFixed(3)}s`
          : null,
      };
    },
    setThreshold(threshold: number): void { opts = { ...opts, threshold }; },
    setAttackTime(attackTime: number): void { opts = { ...opts, attackTime }; },
    setReleaseTime(releaseTime: number): void { opts = { ...opts, releaseTime }; },
  };
}

export function applyLimiter(buffer: AudioBuffer, options: Partial<LimiterOptions> = {}): LimiterResult {
  return createLimiter(options).process(buffer);
}

const SINC_HALF_TAPS = 8;

function sinc(value: number): number {
  if (Math.abs(value) < 1e-9) return 1;
  const angle = Math.PI * value;
  return Math.sin(angle) / angle;
}

const PHASE_KERNELS: readonly Float64Array[] = Array.from({ length: TRUE_PEAK_OVERSAMPLING }, (_, phase) => {
  const kernel = new Float64Array(SINC_HALF_TAPS * 2);
  if (phase === 0) {
    kernel[SINC_HALF_TAPS] = 1;
    return kernel;
  }
  const fraction = phase / TRUE_PEAK_OVERSAMPLING;
  let sum = 0;
  for (let tap = 0; tap < kernel.length; tap += 1) {
    const offset = SINC_HALF_TAPS - tap - 1 + fraction;
    const window = 0.5 + 0.5 * Math.cos((Math.PI * offset) / SINC_HALF_TAPS);
    const weight = sinc(offset) * (Math.abs(offset) < SINC_HALF_TAPS ? window : 0);
    kernel[tap] = weight;
    sum += weight;
  }
  if (sum !== 0) for (let tap = 0; tap < kernel.length; tap += 1) kernel[tap] = kernel[tap]! / sum;
  return kernel;
});

function interpolatedPeakAt(data: Float32Array, frameIndex: number, channelCount: number, channel: number, frameCount: number): number {
  let peak = Math.abs(data[frameIndex * channelCount + channel] ?? 0);
  for (let phase = 1; phase < TRUE_PEAK_OVERSAMPLING; phase += 1) {
    const kernel = PHASE_KERNELS[phase]!;
    let value = 0;
    for (let tap = 0; tap < kernel.length; tap += 1) {
      const sourceFrame = frameIndex + tap - SINC_HALF_TAPS + 1;
      if (sourceFrame >= 0 && sourceFrame < frameCount) value += (data[sourceFrame * channelCount + channel] ?? 0) * kernel[tap]!;
    }
    const magnitude = Math.abs(value);
    if (magnitude > peak) peak = magnitude;
  }
  return peak;
}

export function measureTruePeak(buffer: AudioBuffer): { readonly peak: number; readonly peakDb: number } {
  const { channels, length, data } = buffer;
  let peak = 0;
  for (let frame = 0; frame < length; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const value = interpolatedPeakAt(data, frame, channels, channel, length);
      if (value > peak) peak = value;
    }
  }
  return { peak, peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity };
}

export function measureTruePeakDb(buffer: AudioBuffer): number {
  return measureTruePeak(buffer).peakDb;
}

export function peakLimiter(buffer: AudioBuffer, options: TruePeakLimiterOptions = {}): TruePeakLimiterResult {
  return applyTruePeakLimiterWithPeak(buffer, interpolatedPeakAt, options);
}

export function createBlockLimiter(sampleRate: number, channels: number, totalFrames: number): BlockLimiter {
  const lookahead = Math.max(0, Math.min(Math.round(sampleRate * LIMITER_LOOKAHEAD_SECONDS), totalFrames - 1));
  if (lookahead === 0) return { processBlock(): void {}, peakAfter: 0, engaged: false, limitedFrames: 0 };
  const delay = new Float32Array(lookahead * channels);
  const queueSize = lookahead + 1;
  const queue = new Float32Array(queueSize);
  const release = 1 - Math.exp(-1 / (LIMITER_RELEASE_SECONDS * sampleRate));
  let write = 0;
  let head = 0;
  let count = 0;
  let gain = 1;
  let rampStep = 0;
  let engaged = false;
  let limitedFrames = 0;
  let peakAfter = 0;

  return {
    processBlock(data: Float32Array, blockStart: number, frames: number): void {
      for (let frame = 0; frame < frames; frame += 1) {
        const base = (blockStart + frame) * channels;
        let peak = 0;
        for (let channel = 0; channel < channels; channel += 1) {
          const value = Math.abs(data[base + channel] ?? 0);
          if (value > peak) peak = value;
        }
        const required = peak > LIMITER_CEILING ? LIMITER_CEILING / peak : 1;
        while (count > 0 && queue[(head + count - 1) % queueSize]! >= required) count -= 1;
        queue[(head + count) % queueSize] = required;
        count += 1;
        if (count > queueSize) {
          head = (head + 1) % queueSize;
          count -= 1;
        }
        const windowMin = queue[head]!;
        if (windowMin < gain) {
          if (rampStep === 0) rampStep = (gain - windowMin) / lookahead;
          gain = Math.max(windowMin, gain - rampStep);
        } else {
          rampStep = 0;
          gain = Math.min(windowMin, gain + (windowMin - gain) * release);
        }
        const ringBase = write * channels;
        for (let channel = 0; channel < channels; channel += 1) {
          const delayed = delay[ringBase + channel]!;
          delay[ringBase + channel] = data[base + channel] ?? 0;
          const value = Math.max(-LIMITER_CEILING, Math.min(LIMITER_CEILING, delayed * gain));
          data[base + channel] = value;
          const abs = Math.abs(value);
          if (abs > peakAfter) peakAfter = abs;
        }
        write = (write + 1) % lookahead;
        if (gain < 0.9999) {
          engaged = true;
          limitedFrames += 1;
        }
      }
    },
    get peakAfter(): number { return peakAfter; },
    get engaged(): boolean { return engaged; },
    get limitedFrames(): number { return limitedFrames; },
  };
}
