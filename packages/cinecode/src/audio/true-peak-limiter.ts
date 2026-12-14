import type { AudioBuffer } from "./types.js";
import { measureTruePeak } from "./limiter.js";

export interface TruePeakLimiterOptions {
  readonly ceilingDb?: number;
  readonly lookaheadMs?: number;
  readonly attackMs?: number;
  readonly releaseMs?: number;
  readonly minimumReleaseMs?: number;
  readonly maximumReleaseMs?: number;
}

export interface TruePeakLimiterResult {
  readonly buffer: AudioBuffer;
  readonly engaged: boolean;
  readonly truePeakDbBefore: number;
  readonly truePeakDbAfter: number;
  readonly appliedGainDb: number;
  readonly limiterDuration: number;
  readonly warningCode: string | null;
  readonly warningMessage: string | null;
}

function measureFrameTruePeaks(
  data: Float32Array,
  channels: number,
  length: number,
  sampleRate: number,
): Float32Array {
  const framePeaks = new Float32Array(length);
  const windowBuffer: AudioBuffer = { sampleRate, channels, length: 1, data: new Float32Array(channels) };
  for (let frame = 0; frame < length; frame += 1) {
    let peak = 0;
    for (let ch = 0; ch < channels; ch += 1) {
      const sample = Math.abs(data[frame * channels + ch] ?? 0);
      if (sample > peak) peak = sample;
    }
    framePeaks[frame] = peak;
  }
  void windowBuffer;
  return framePeaks;
}

export function applyTruePeakLimiterWithPeak(
  buffer: AudioBuffer,
  interpolatedPeakAt: (data: Float32Array, frameIndex: number, channelCount: number, channel: number, frameCount: number) => number,
  options: TruePeakLimiterOptions = {},
): TruePeakLimiterResult {
  const { sampleRate, channels, length, data } = buffer;
  const ceilingDb = options.ceilingDb ?? -1;
  const ceiling = 10 ** (ceilingDb / 20);
  const hardCeiling = ceiling * 0.98;
  const lookaheadSamples = Math.max(1, Math.round(((options.lookaheadMs ?? 5) / 1000) * sampleRate));
  const attackTime = Math.max(0.00005, (options.attackMs ?? 0.1) / 1000);
  const minimumRelease = Math.max(0.005, (options.minimumReleaseMs ?? 50) / 1000);
  const maximumRelease = Math.max(minimumRelease, (options.maximumReleaseMs ?? 250) / 1000);

  const framePeaks = new Float32Array(length);
  for (let frame = 0; frame < length; frame += 1) {
    let peak = 0;
    for (let channel = 0; channel < channels; channel += 1) {
      const value = interpolatedPeakAt(data, frame, channels, channel, length);
      if (value > peak) peak = value;
    }
    framePeaks[frame] = peak;
  }
  void measureFrameTruePeaks;

  const initialPeak = framePeaks.reduce((maximum, value) => Math.max(maximum, value), 0);
  const output = new Float32Array(data.length);
  output.set(data);

  if (initialPeak <= ceiling) {
    return {
      buffer,
      engaged: false,
      truePeakDbBefore: initialPeak > 0 ? 20 * Math.log10(initialPeak) : -Infinity,
      truePeakDbAfter: initialPeak > 0 ? 20 * Math.log10(initialPeak) : -Infinity,
      appliedGainDb: 0,
      limiterDuration: 0,
      warningCode: null,
      warningMessage: null,
    };
  }

  const attackCoefficient = Math.exp(-1 / (attackTime * sampleRate));
  const minimumReleaseCoefficient = Math.exp(-1 / (minimumRelease * sampleRate));
  const maximumReleaseCoefficient = Math.exp(-1 / (maximumRelease * sampleRate));
  const envelope = new Float32Array(length);
  let gain = 1;
  let engaged = false;
  let lowestGain = 1;
  let limitedFrames = 0;

  for (let frame = 0; frame < length; frame += 1) {
    let requiredGain = 1;
    const lookaheadEnd = Math.min(length - 1, frame + lookaheadSamples);
    for (let ahead = frame; ahead <= lookaheadEnd; ahead += 1) {
      const peak = framePeaks[ahead] ?? 0;
      if (peak > ceiling) {
        const candidate = ceiling / peak;
        if (candidate < requiredGain) requiredGain = candidate;
      }
    }

    if (requiredGain < gain) {
      gain = attackCoefficient * gain + (1 - attackCoefficient) * requiredGain;
      limitedFrames += 1;
      engaged = true;
    } else {
      const reduction = Math.min(1, Math.max(0, 1 - requiredGain));
      const releaseSeconds = minimumRelease + (maximumRelease - minimumRelease) * reduction;
      const releaseCoefficient = Math.min(
        maximumReleaseCoefficient,
        Math.max(minimumReleaseCoefficient, Math.exp(-1 / (releaseSeconds * sampleRate))),
      );
      gain = releaseCoefficient * gain + (1 - releaseCoefficient) * 1;
    }

    if (gain < requiredGain) gain = requiredGain;
    if (gain > 1) gain = 1;
    if (gain < lowestGain) lowestGain = gain;
    envelope[frame] = gain;
  }

  for (let frame = 0; frame < length; frame += 1) {
    const delayedFrame = frame - lookaheadSamples;
    if (delayedFrame < 0) {
      const headGain = Math.min(envelope[frame] ?? 1, envelope[0] ?? 1);
      for (let channel = 0; channel < channels; channel += 1) {
        const index = frame * channels + channel;
        const headValue = (output[index] ?? 0) * headGain;
        output[index] = headValue > hardCeiling ? hardCeiling : headValue < -hardCeiling ? -hardCeiling : headValue;
      }
      continue;
    }
    const gainValue = envelope[frame] ?? 1;
    for (let channel = 0; channel < channels; channel += 1) {
      const index = delayedFrame * channels + channel;
      const value = (output[index] ?? 0) * gainValue;
      output[index] = value > hardCeiling ? hardCeiling : value < -hardCeiling ? -hardCeiling : value;
    }
  }

  const tailGain = envelope[length - 1] ?? 1;
  for (let frame = Math.max(0, length - lookaheadSamples); frame < length; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const index = frame * channels + channel;
      const value = (output[index] ?? 0) * tailGain;
      output[index] = value > hardCeiling ? hardCeiling : value < -hardCeiling ? -hardCeiling : value;
    }
  }

  const limited: AudioBuffer = { sampleRate, channels, length, data: output };
  const after = measureTruePeak(limited).peak;
  const warningMessage = engaged
    ? `True-peak limiter engaged: gain reduction=${(20 * Math.log10(lowestGain)).toFixed(1)}dB, limited frames=${limitedFrames}`
    : null;

  return {
    buffer: limited,
    engaged,
    truePeakDbBefore: 20 * Math.log10(initialPeak),
    truePeakDbAfter: after > 0 ? 20 * Math.log10(after) : -Infinity,
    appliedGainDb: 20 * Math.log10(lowestGain),
    limiterDuration: limitedFrames / sampleRate,
    warningCode: engaged ? "CC5002" : null,
    warningMessage,
  };
}
