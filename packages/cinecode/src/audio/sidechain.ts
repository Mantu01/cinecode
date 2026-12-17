import { applyBiquad, highPassCoefficients, lowPassCoefficients } from "./fft.js";
import { fromDb, toDb } from "./metering.js";
import type { AudioBuffer } from "./types.js";

export interface SidechainEnvelopeOptions {
  readonly attackMs?: number;
  readonly releaseMs?: number;
  readonly windowMs?: number;
}

export interface SidechainCompressParams {
  readonly threshold?: number;
  readonly ratio?: number;
  readonly attackMs?: number;
  readonly releaseMs?: number;
  readonly kneeWidth?: number;
  readonly makeUpGain?: number;
}

export interface DuckingBand {
  readonly lowHz: number;
  readonly highHz: number;
}

export interface FrequencySelectiveDuckingOptions {
  readonly band?: DuckingBand;
  readonly thresholdDb?: number;
  readonly reductionDb?: number;
  readonly attackMs?: number;
  readonly holdMs?: number;
  readonly releaseMs?: number;
  readonly ratio?: number;
  readonly kneeDb?: number;
}

export const SPEECH_BAND: DuckingBand = { lowHz: 300, highHz: 3500 };

const SELECTIVE_DEFAULTS: Required<Omit<FrequencySelectiveDuckingOptions, "band">> = {
  thresholdDb: -28,
  reductionDb: -14,
  attackMs: 12,
  holdMs: 180,
  releaseMs: 320,
  ratio: 4,
  kneeDb: 4,
};

function coefficient(timeMs: number, sampleRate: number): number {
  return timeMs <= 0 ? 0 : Math.exp(-1 / ((timeMs / 1000) * sampleRate));
}

function smoothEnvelope(samples: Float32Array, attackMs: number, releaseMs: number, sampleRate: number, absValues: boolean): Float32Array {
  const attack = coefficient(attackMs, sampleRate);
  const release = coefficient(releaseMs, sampleRate);
  const envelope = new Float32Array(samples.length);
  let value = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const raw = samples[i] ?? 0;
    const target = Math.min(1, absValues ? Math.abs(raw) : raw);
    const coeff = target > value ? attack : release;
    value = coeff * value + (1 - coeff) * target;
    envelope[i] = value;
  }
  return envelope;
}

function slidingRms(signal: Float32Array, windowSamples: number): Float32Array {
  const window = Math.max(1, windowSamples);
  const envelope = new Float32Array(signal.length);
  let sum = 0;
  for (let i = 0; i < signal.length; i += 1) {
    const s = signal[i] ?? 0;
    sum += s * s;
    if (i >= window) {
      const prev = signal[i - window] ?? 0;
      sum -= prev * prev;
    }
    envelope[i] = Math.sqrt(Math.max(0, sum) / Math.min(i + 1, window));
  }
  return envelope;
}

export function computeSidechainEnvelope(signal: Float32Array, sampleRate: number, attackMs = 10, releaseMs = 100): Float32Array {
  return smoothEnvelope(signal, attackMs, releaseMs, sampleRate, true);
}

export function computeRmsEnvelope(signal: Float32Array, sampleRate: number, options: SidechainEnvelopeOptions = {}): Float32Array {
  const rms = slidingRms(signal, Math.round(((options.windowMs ?? 5) / 1000) * sampleRate));
  return smoothEnvelope(rms, options.attackMs ?? 10, options.releaseMs ?? 100, sampleRate, false);
}

export function computeTimelineEnvelope(
  controller: AudioBuffer,
  startSample: number,
  totalSamples: number,
  sampleRate: number,
  options: SidechainEnvelopeOptions = {},
): Float32Array {
  const source = new Float32Array(totalSamples);
  const copyLength = Math.min(controller.length, Math.max(0, totalSamples - startSample));
  for (let i = 0; i < copyLength; i += 1) {
    let peak = 0;
    for (let channel = 0; channel < controller.channels; channel += 1) {
      const value = Math.abs(controller.data[i * controller.channels + channel] ?? 0);
      if (value > peak) peak = value;
    }
    source[startSample + i] = peak;
  }
  return computeSidechainEnvelope(source, sampleRate, options.attackMs, options.releaseMs);
}

export function envelopeToDb(value: number): number {
  return value <= 0 ? -120 : 20 * Math.log10(value);
}

export function computeSidechainGain(envelopeValue: number, params: SidechainCompressParams = {}): number {
  const threshold = params.threshold ?? -20;
  const ratio = Math.max(1, params.ratio ?? 4);
  const knee = Math.max(0, params.kneeWidth ?? 0);
  const makeUp = params.makeUpGain ?? 0;
  const excess = envelopeToDb(envelopeValue) - threshold;
  let reductionDb = 0;
  if (excess > 0) {
    reductionDb = knee > 0 && excess < knee
      ? ((1 / ratio - 1) * excess * excess) / (2 * knee)
      : (1 / ratio - 1) * excess;
  }
  return Math.max(0, Math.min(4, Math.pow(10, (reductionDb + makeUp) / 20)));
}

export function sidechainCompress(
  input: Float32Array,
  sidechainEnvelope: Float32Array,
  params: SidechainCompressParams = {},
  channels = 1,
): Float32Array {
  const output = new Float32Array(input.length);
  for (let i = 0; i < input.length; i += 1) output[i] = (input[i] ?? 0) * computeSidechainGain(sidechainEnvelope[i] ?? 0, params);
  void channels;
  return output;
}

export function sidechainGainCurve(envelope: Float32Array, params: SidechainCompressParams = {}): Float32Array {
  const gains = new Float32Array(envelope.length);
  for (let i = 0; i < envelope.length; i += 1) gains[i] = computeSidechainGain(envelope[i] ?? 0, params);
  return gains;
}

export function bandLimitSignal(signal: Float32Array, sampleRate: number, band: DuckingBand = SPEECH_BAND): Float32Array {
  const hp = highPassCoefficients(band.lowHz, sampleRate, 0.707);
  const lp = lowPassCoefficients(band.highHz, sampleRate, 0.707);
  return applyBiquad(applyBiquad(applyBiquad(applyBiquad(signal, hp), hp), lp), lp);
}

export function computeBandEnvelope(
  signal: Float32Array,
  sampleRate: number,
  band: DuckingBand = SPEECH_BAND,
  windowMs = 10,
): Float32Array {
  return slidingRms(bandLimitSignal(signal, sampleRate, band), Math.round((windowMs / 1000) * sampleRate));
}

export function duckingGainCurve(
  controllerEnvelope: Float32Array,
  sampleRate: number,
  options: FrequencySelectiveDuckingOptions = {},
): Float32Array {
  const thresholdDb = options.thresholdDb ?? SELECTIVE_DEFAULTS.thresholdDb;
  const reductionDb = Math.min(0, options.reductionDb ?? SELECTIVE_DEFAULTS.reductionDb);
  const ratio = Math.max(1, options.ratio ?? SELECTIVE_DEFAULTS.ratio);
  const kneeDb = Math.max(0, options.kneeDb ?? SELECTIVE_DEFAULTS.kneeDb);
  const attack = coefficient(options.attackMs ?? SELECTIVE_DEFAULTS.attackMs, sampleRate);
  const release = coefficient(options.releaseMs ?? SELECTIVE_DEFAULTS.releaseMs, sampleRate);
  const holdSamples = Math.max(0, Math.round(((options.holdMs ?? SELECTIVE_DEFAULTS.holdMs) / 1000) * sampleRate));
  const maxReduction = 10 ** (reductionDb / 20);
  const gains = new Float32Array(controllerEnvelope.length);
  let gain = 1;
  let holdCounter = 0;

  for (let index = 0; index < controllerEnvelope.length; index += 1) {
    const levelDb = toDb(controllerEnvelope[index] ?? 0);
    let targetDb = 0;
    if (Number.isFinite(levelDb)) {
      const over = levelDb - thresholdDb;
      if (over > kneeDb / 2) targetDb = -(over - over / ratio);
      else if (over > -kneeDb / 2 && kneeDb > 0) {
        const kneePosition = over + kneeDb / 2;
        targetDb = -((1 - 1 / ratio) * (kneePosition * kneePosition)) / (2 * kneeDb);
      }
    }
    const targetGain = Math.max(maxReduction, 10 ** (targetDb / 20));
    if (targetGain < gain) {
      gain = attack * gain + (1 - attack) * targetGain;
      holdCounter = holdSamples;
    } else if (holdCounter > 0) {
      holdCounter -= 1;
    } else {
      gain = release * gain + (1 - release) * targetGain;
    }
    gains[index] = Math.max(maxReduction, Math.min(1, gain));
  }
  return gains;
}

export function bandDucking(
  controller: AudioBuffer,
  startSample: number,
  totalSamples: number,
  sampleRate: number,
  options: FrequencySelectiveDuckingOptions = {},
): Float32Array {
  const mono = new Float32Array(totalSamples);
  const copyLength = Math.min(controller.length, Math.max(0, totalSamples - startSample));
  for (let frame = 0; frame < copyLength; frame += 1) {
    let sum = 0;
    for (let channel = 0; channel < controller.channels; channel += 1) sum += controller.data[frame * controller.channels + channel] ?? 0;
    mono[startSample + frame] = sum / controller.channels;
  }
  return duckingGainCurve(computeBandEnvelope(mono, sampleRate, options.band ?? SPEECH_BAND), sampleRate, options);
}

export function applyDuckingCurve(
  target: AudioBuffer,
  gainCurve: Float32Array,
  startSample: number,
  totalSamples: number,
): AudioBuffer {
  const data = new Float32Array(totalSamples * target.channels);
  const copyLength = Math.min(target.length, Math.max(0, totalSamples - startSample));
  for (let frame = 0; frame < copyLength; frame += 1) {
    const gain = gainCurve[startSample + frame] ?? 1;
    for (let channel = 0; channel < target.channels; channel += 1) {
      data[(startSample + frame) * target.channels + channel] = (target.data[frame * target.channels + channel] ?? 0) * gain;
    }
  }
  return { sampleRate: target.sampleRate, channels: target.channels, length: totalSamples, data };
}

export function dbToGain(db: number): number {
  return fromDb(db);
}
