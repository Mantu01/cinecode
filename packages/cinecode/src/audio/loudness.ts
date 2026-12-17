import { createError, ErrorCode } from "../errors/index.js";
import { applyBiquad, type Biquad } from "./fft.js";
import { measureTruePeakDb, peakLimiter } from "./limiter.js";
import { scaleBuffer } from "./metering.js";
import type { AudioBuffer } from "./types.js";

export type KWeightingBiquad = Biquad;

export interface KWeightingCoefficients {
  readonly shelf: KWeightingBiquad;
  readonly highPass: KWeightingBiquad;
}

export interface LoudnessOptions {
  readonly channelWeights?: readonly number[];
  readonly blockDurationSeconds?: number;
  readonly hopSeconds?: number;
  readonly absoluteGateLufs?: number;
  readonly relativeGateLu?: number;
}

export interface LoudnessBlock {
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly lufs: number;
  readonly channelEnergies: readonly number[];
}

export interface LoudnessMeasurement {
  readonly integratedLufs: number;
  readonly blockLufs: readonly LoudnessBlock[];
  readonly gatedBlockCount: number;
  readonly blockCount: number;
  readonly momentaryLufs: readonly { readonly timeSeconds: number; readonly lufs: number }[];
  readonly shortTermLufs: readonly { readonly timeSeconds: number; readonly lufs: number }[];
}

export interface LoudnessPreset {
  readonly name: string;
  readonly targetLufs: number;
  readonly maxTruePeakDb: number;
}

export type AudioLoudnessSetting =
  | "off"
  | "web"
  | "broadcast"
  | { readonly targetLufs: number; readonly maxTruePeakDb?: number };

export type LoudnessPresetName = keyof typeof LOUDNESS_PRESETS;

export interface LoudnessNormalizationOptions {
  readonly preset?: LoudnessPresetName | LoudnessPreset;
  readonly targetLufs?: number;
  readonly maxTruePeakDb?: number;
  readonly limit?: boolean;
}

export interface LoudnessNormalizationResult {
  readonly buffer: AudioBuffer;
  readonly preset: LoudnessPreset;
  readonly measuredLufs: number;
  readonly appliedGainDb: number;
  readonly truePeakDbBefore: number;
  readonly truePeakDbAfter: number;
  readonly limited: boolean;
}

const SHELF_FREQUENCY = 1681.974450955533;
const SHELF_GAIN_DB = 3.999843853973347;
const SHELF_Q = 0.7071752369554196;
const HIGH_PASS_FREQUENCY = 38.13547087602444;
const HIGH_PASS_Q = 0.5003270373238773;
const LOUDNESS_OFFSET = -0.691;

export const LOUDNESS_PRESETS: Readonly<Record<string, LoudnessPreset>> = {
  web: { name: "web", targetLufs: -14, maxTruePeakDb: -1 },
  broadcast: { name: "broadcast", targetLufs: -23, maxTruePeakDb: -1 },
  youtube: { name: "youtube", targetLufs: -14, maxTruePeakDb: -1 },
  spotify: { name: "spotify", targetLufs: -14, maxTruePeakDb: -1 },
  "apple-music": { name: "apple-music", targetLufs: -16, maxTruePeakDb: -1 },
  podcast: { name: "podcast", targetLufs: -16, maxTruePeakDb: -1 },
  "ebu-r128": { name: "ebu-r128", targetLufs: -23, maxTruePeakDb: -1 },
  "atsc-a85": { name: "atsc-a85", targetLufs: -24, maxTruePeakDb: -2 },
};

export function kWeightingCoefficients(sampleRate: number): KWeightingCoefficients {
  if (!(sampleRate > 0)) throw createError(ErrorCode.CC5101, { sampleRate });
  const shelfK = Math.tan((Math.PI * SHELF_FREQUENCY) / sampleRate);
  const shelfVh = 10 ** (SHELF_GAIN_DB / 20);
  const shelfVb = shelfVh ** 0.4996667741545416;
  const shelfDen = 1 + shelfK / SHELF_Q + shelfK * shelfK;
  const shelf: KWeightingBiquad = {
    b0: (shelfVh + (shelfVb * shelfK) / SHELF_Q + shelfK * shelfK) / shelfDen,
    b1: (2 * (shelfK * shelfK - shelfVh)) / shelfDen,
    b2: (shelfVh - (shelfVb * shelfK) / SHELF_Q + shelfK * shelfK) / shelfDen,
    a1: (2 * (shelfK * shelfK - 1)) / shelfDen,
    a2: (1 - shelfK / SHELF_Q + shelfK * shelfK) / shelfDen,
  };
  const hpK = Math.tan((Math.PI * HIGH_PASS_FREQUENCY) / sampleRate);
  const hpDen = 1 + hpK / HIGH_PASS_Q + hpK * hpK;
  const highPass: KWeightingBiquad = {
    b0: 1 / hpDen,
    b1: -2 / hpDen,
    b2: 1 / hpDen,
    a1: (2 * (hpK * hpK - 1)) / hpDen,
    a2: (1 - hpK / HIGH_PASS_Q + hpK * hpK) / hpDen,
  };
  return { shelf, highPass };
}

export function applyKWeighting(samples: Float32Array, sampleRate: number): Float32Array {
  const coefficients = kWeightingCoefficients(sampleRate);
  return applyBiquad(applyBiquad(samples, coefficients.shelf), coefficients.highPass);
}

export function defaultChannelWeights(channels: number): readonly number[] {
  if (channels === 6) return [1, 1, 1, 0, 1.41, 1.41];
  if (channels === 8) return [1, 1, 1, 0, 1.41, 1.41, 1.41, 1.41];
  return Array.from({ length: channels }, () => 1);
}

function weightsFor(buffer: AudioBuffer, options: LoudnessOptions): readonly number[] {
  const weights = options.channelWeights ?? defaultChannelWeights(buffer.channels);
  return weights.length < buffer.channels ? Array.from({ length: buffer.channels }, (_, index) => weights[index] ?? 1) : weights;
}

function weightedEnergy(channelEnergies: readonly number[], weights: readonly number[]): number {
  let total = 0;
  for (let channel = 0; channel < channelEnergies.length; channel += 1) {
    total += (weights[channel] ?? 1) * (channelEnergies[channel] ?? 0);
  }
  return total;
}

function energyToLufs(energy: number): number {
  return energy > 0 ? LOUDNESS_OFFSET + 10 * Math.log10(energy) : -Infinity;
}

function slidingLoudness(
  weightedChannels: readonly Float32Array[],
  weights: readonly number[],
  sampleRate: number,
  windowSeconds: number,
  hopSeconds: number,
  length: number,
): { readonly timeSeconds: number; readonly lufs: number }[] {
  const windowSamples = Math.max(1, Math.round(windowSeconds * sampleRate));
  const hopSamples = Math.max(1, Math.round(hopSeconds * sampleRate));
  const result: { timeSeconds: number; lufs: number }[] = [];
  if (length < windowSamples) return result;
  const prefixSums = weightedChannels.map((samples) => {
    const sums = new Float64Array(length + 1);
    for (let index = 0; index < length; index += 1) {
      const value = samples[index] ?? 0;
      sums[index + 1] = (sums[index] ?? 0) + value * value;
    }
    return sums;
  });
  for (let start = 0; start + windowSamples <= length; start += hopSamples) {
    let energy = 0;
    for (let channel = 0; channel < weightedChannels.length; channel += 1) {
      const sums = prefixSums[channel]!;
      energy += (weights[channel] ?? 1) * (((sums[start + windowSamples] ?? 0) - (sums[start] ?? 0)) / windowSamples);
    }
    result.push({ timeSeconds: start / sampleRate, lufs: energyToLufs(energy) });
  }
  return result;
}

export function measureLufs(buffer: AudioBuffer, options: LoudnessOptions = {}): LoudnessMeasurement {
  const { sampleRate, channels, length, data } = buffer;
  const weights = weightsFor(buffer, options);
  const weightedChannels: Float32Array[] = [];
  for (let channel = 0; channel < channels; channel += 1) {
    const extracted = new Float32Array(length);
    for (let index = 0; index < length; index += 1) extracted[index] = data[index * channels + channel] ?? 0;
    weightedChannels.push(applyKWeighting(extracted, sampleRate));
  }

  const blockSamples = Math.max(1, Math.round((options.blockDurationSeconds ?? 0.4) * sampleRate));
  const hopSamples = Math.max(1, Math.round((options.hopSeconds ?? 0.1) * sampleRate));
  const absoluteGate = options.absoluteGateLufs ?? -70;
  const relativeGate = options.relativeGateLu ?? 10;

  const blocks: LoudnessBlock[] = [];
  for (let start = 0; start + blockSamples <= length; start += hopSamples) {
    const channelEnergies: number[] = [];
    for (let channel = 0; channel < channels; channel += 1) {
      const samples = weightedChannels[channel]!;
      let sum = 0;
      for (let index = start; index < start + blockSamples; index += 1) {
        const value = samples[index] ?? 0;
        sum += value * value;
      }
      channelEnergies.push(sum / blockSamples);
    }
    blocks.push({
      startSeconds: start / sampleRate,
      endSeconds: (start + blockSamples) / sampleRate,
      lufs: energyToLufs(weightedEnergy(channelEnergies, weights)),
      channelEnergies,
    });
  }

  const absoluteGated = blocks.filter((block) => block.lufs > absoluteGate);
  let integratedLufs = -Infinity;
  let gatedBlockCount = 0;
  if (absoluteGated.length > 0) {
    const absoluteMean = absoluteGated.reduce((total, block) => total + weightedEnergy(block.channelEnergies, weights), 0) / absoluteGated.length;
    const relativeThreshold = energyToLufs(absoluteMean) - relativeGate;
    const finalGated = absoluteGated.filter((block) => block.lufs > relativeThreshold);
    gatedBlockCount = finalGated.length;
    if (finalGated.length > 0) {
      const finalMean = finalGated.reduce((total, block) => total + weightedEnergy(block.channelEnergies, weights), 0) / finalGated.length;
      integratedLufs = energyToLufs(finalMean);
    }
  }

  return {
    integratedLufs,
    blockLufs: blocks,
    gatedBlockCount,
    blockCount: blocks.length,
    momentaryLufs: slidingLoudness(weightedChannels, weights, sampleRate, 0.4, 0.1, length),
    shortTermLufs: slidingLoudness(weightedChannels, weights, sampleRate, 3, 0.1, length),
  };
}

export function lufsIntegrated(buffer: AudioBuffer, options: LoudnessOptions = {}): number {
  return measureLufs(buffer, options).integratedLufs;
}

export function lufsMomentary(buffer: AudioBuffer, options: LoudnessOptions = {}): readonly { readonly timeSeconds: number; readonly lufs: number }[] {
  return measureLufs(buffer, options).momentaryLufs;
}

export function lufsShortTerm(buffer: AudioBuffer, options: LoudnessOptions = {}): readonly { readonly timeSeconds: number; readonly lufs: number }[] {
  return measureLufs(buffer, options).shortTermLufs;
}

export function resolveLoudnessPreset(
  preset: LoudnessPresetName | LoudnessPreset | undefined,
  overrides: { readonly targetLufs?: number; readonly maxTruePeakDb?: number } = {},
): LoudnessPreset {
  const base = typeof preset === "string"
    ? (LOUDNESS_PRESETS[preset] ?? LOUDNESS_PRESETS.youtube!)
    : preset ?? LOUDNESS_PRESETS.youtube!;
  return {
    name: base.name,
    targetLufs: overrides.targetLufs ?? base.targetLufs,
    maxTruePeakDb: overrides.maxTruePeakDb ?? base.maxTruePeakDb,
  };
}

export function requiredGainForTarget(measuredLufs: number, targetLufs: number): number {
  return Number.isFinite(measuredLufs) ? targetLufs - measuredLufs : 0;
}

export function normalizeAudio(buffer: AudioBuffer, options: LoudnessNormalizationOptions = {}): LoudnessNormalizationResult {
  const preset = resolveLoudnessPreset(options.preset, options);
  const measurement = measureLufs(buffer);
  const appliedGainDb = requiredGainForTarget(measurement.integratedLufs, preset.targetLufs);
  const normalized = scaleBuffer(buffer, appliedGainDb === 0 ? 1 : 10 ** (appliedGainDb / 20));
  const truePeakDbBefore = measureTruePeakDb(normalized);
  if (options.limit === false) {
    return { buffer: normalized, preset, measuredLufs: measurement.integratedLufs, appliedGainDb, truePeakDbBefore, truePeakDbAfter: truePeakDbBefore, limited: false };
  }
  const limited = peakLimiter(normalized, { ceilingDb: preset.maxTruePeakDb });
  return { buffer: limited.buffer, preset, measuredLufs: measurement.integratedLufs, appliedGainDb, truePeakDbBefore, truePeakDbAfter: limited.truePeakDbAfter, limited: limited.engaged };
}

export function normalizePreset(
  buffer: AudioBuffer,
  preset: LoudnessPresetName,
  options: Omit<LoudnessNormalizationOptions, "preset"> = {},
): LoudnessNormalizationResult {
  return normalizeAudio(buffer, { ...options, preset });
}

export function applyLoudnessSetting(buffer: AudioBuffer, setting: AudioLoudnessSetting | undefined): LoudnessNormalizationResult | null {
  if (!setting || setting === "off") return null;
  if (typeof setting === "string") return normalizeAudio(buffer, { preset: setting });
  return normalizeAudio(buffer, { targetLufs: setting.targetLufs, maxTruePeakDb: setting.maxTruePeakDb ?? -1 });
}
