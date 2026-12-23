import { createRng } from "../core/random/index.js";
import type { AudioProcessorExtension } from "../extensions/registry.js";
import type { MediaCache } from "../media/cache.js";
import { clamp01 } from "../shared/math.js";
import { decodeAudio } from "./decode.js";
import { fft, fftComplex, nextPowerOfTwo, toMonoSignal, type ComplexArray } from "./fft.js";
import type { AudioBuffer } from "./types.js";

export { fft };

export type RoomType = "small" | "medium" | "large" | "hall" | "cathedral";

export interface ReverbSynthesisOptions {
  readonly duration?: number;
  readonly decayTime?: number;
  readonly damping?: number;
  readonly sampleRate?: number;
  readonly seed?: number;
}

export interface ReverbParams {
  readonly irPath?: string;
  readonly impulse?: Float32Array;
  readonly roomType?: RoomType;
  readonly decayTime?: number;
  readonly damping?: number;
  readonly seed?: number;
  readonly wetLevel?: number;
  readonly dryLevel?: number;
  readonly preDelay?: number;
}

export interface LoadImpulseOptions {
  readonly cache?: MediaCache;
  readonly sampleRate?: number;
}

const ROOM_DEFAULTS: Readonly<Record<RoomType, { duration: number; decay: number; reflections: number }>> = {
  small: { duration: 0.9, decay: 0.8, reflections: 6 },
  medium: { duration: 1.6, decay: 1.4, reflections: 9 },
  large: { duration: 2.6, decay: 2.2, reflections: 12 },
  hall: { duration: 3.4, decay: 3.0, reflections: 16 },
  cathedral: { duration: 5.0, decay: 4.2, reflections: 22 },
};

function highShelfDamping(ir: Float32Array, sampleRate: number, damping = 0.5): void {
  const cutoff = 12000 - clamp01(damping) * 10000;
  const coefficient = Math.exp((-2 * Math.PI * cutoff) / sampleRate);
  let state = 0;
  for (let i = 0; i < ir.length; i += 1) {
    state = coefficient * state + (1 - coefficient) * ir[i]!;
    ir[i] = state;
  }
}

function decayingNoiseIr(
  durationSec: number,
  sampleRate: number,
  decayRate: number,
  reflections: number,
  reflectionSpreadSec: number,
  amplitude: number,
): Float32Array {
  const length = Math.max(1, Math.floor(durationSec * sampleRate));
  const ir = new Float32Array(length);
  const random = createRng(1);
  for (let i = 0; i < length; i += 1) ir[i] = (random() * 2 - 1) * Math.exp(-decayRate * (i / sampleRate));
  for (let reflection = 0; reflection < reflections; reflection += 1) {
    const ratio = (reflection + 1) / (reflections + 1);
    const index = Math.min(length - 1, Math.floor(ratio * reflectionSpreadSec * sampleRate));
    ir[index] = (ir[index] ?? 0) + Math.exp(-ratio * 3.2) * amplitude;
  }
  return ir;
}

export function reverbIr(roomType: RoomType, options: ReverbSynthesisOptions = {}): Float32Array {
  const defaults = ROOM_DEFAULTS[roomType] ?? ROOM_DEFAULTS.medium;
  const sampleRate = options.sampleRate ?? 48000;
  const duration = Math.max(0.05, options.duration ?? defaults.duration);
  const decayTime = Math.max(0.05, options.decayTime ?? defaults.decay);
  const length = Math.max(1, Math.floor(duration * sampleRate));
  const ir = new Float32Array(length);
  const random = createRng(options.seed ?? 1);
  for (let i = 0; i < length; i += 1) ir[i] = (random() * 2 - 1) * Math.exp((-6.907 * (i / sampleRate)) / decayTime);
  for (let reflection = 0; reflection < defaults.reflections; reflection += 1) {
    const ratio = (reflection + 1) / (defaults.reflections + 1);
    const index = Math.min(length - 1, Math.floor((0.01 + ratio * ratio * Math.min(duration, decayTime) * 0.5) * sampleRate));
    ir[index] = (ir[index] ?? 0) + Math.exp(-ratio * 3.2) * 0.85;
  }
  highShelfDamping(ir, sampleRate, options.damping);
  return ir;
}

export function roomDecaySeconds(roomType: RoomType): number {
  return ROOM_DEFAULTS[roomType]?.decay ?? ROOM_DEFAULTS.medium.decay;
}

export function roomSmall(durationSec: number, sampleRate: number, decayRate = 3.0): Float32Array {
  return decayingNoiseIr(durationSec, sampleRate, decayRate, 5, 0.02, 0.9);
}

export function hall(durationSec: number, sampleRate: number): Float32Array {
  return decayingNoiseIr(durationSec, sampleRate, 1.8, 14, 0.035, 0.8);
}

export function plate(durationSec: number, sampleRate: number, density = 0.9): Float32Array {
  const ir = decayingNoiseIr(durationSec, sampleRate, 2.6, 0, 0.01, 0.7);
  for (let i = 0; i < ir.length; i += 1) ir[i] = (ir[i] ?? 0) * density;
  return ir;
}

export function chamber(durationSec: number, sampleRate: number): Float32Array {
  const ir = decayingNoiseIr(durationSec, sampleRate, 2.2, 9, 0.012, 0.85);
  for (let i = 0; i < ir.length; i += 1) {
    const time = i / sampleRate;
    if (time < 0.05) ir[i] = (ir[i] ?? 0) + Math.exp(-time * 60) * 0.5;
  }
  return ir;
}

export function spring(durationSec: number, sampleRate: number): Float32Array {
  const ir = decayingNoiseIr(durationSec, sampleRate, 4.0, 3, 0.008, 1);
  const period = Math.floor(sampleRate / 180);
  for (let i = period; i < ir.length; i += period) ir[i] = (ir[i] ?? 0) + Math.exp((-i / sampleRate) * 8) * 0.35;
  return ir;
}

function inverseFft(spectrum: ComplexArray): Float32Array {
  const size = spectrum.real.length;
  const imag = new Float32Array(size);
  for (let i = 0; i < size; i += 1) imag[i] = -spectrum.imag[i]!;
  const transformed = fftComplex({ real: spectrum.real, imag });
  const output = new Float32Array(size);
  for (let i = 0; i < size; i += 1) output[i] = transformed.real[i]! / size;
  return output;
}

function pad(source: ArrayLike<number>, size: number): Float32Array {
  const output = new Float32Array(size);
  for (let i = 0; i < source.length && i < size; i += 1) output[i] = source[i] ?? 0;
  return output;
}

export function directConvolve(input: Float32Array, ir: Float32Array): Float32Array {
  const output = new Float32Array(input.length + ir.length - 1);
  for (let i = 0; i < input.length; i += 1) {
    const sample = input[i]!;
    if (sample === 0) continue;
    for (let j = 0; j < ir.length; j += 1) output[i + j] = (output[i + j] ?? 0) + sample * ir[j]!;
  }
  return output;
}

export function convolve(input: Float32Array, ir: Float32Array, blockSize = 1024): Float32Array {
  if (input.length === 0 || ir.length === 0) return new Float32Array(Math.max(0, input.length));
  if (ir.length < 1024) return directConvolve(input, ir).subarray(0, input.length).slice();

  const fftSize = nextPowerOfTwo(blockSize + ir.length - 1);
  const irSpectrum = fftComplex({ real: pad(ir, fftSize), imag: new Float32Array(fftSize) });
  const output = new Float32Array(input.length + ir.length - 1);

  for (let start = 0; start < input.length; start += blockSize) {
    const blockSpectrum = fftComplex({ real: pad(input.subarray(start, start + blockSize), fftSize), imag: new Float32Array(fftSize) });
    const product: ComplexArray = { real: new Float32Array(fftSize), imag: new Float32Array(fftSize) };
    for (let i = 0; i < fftSize; i += 1) {
      const ar = blockSpectrum.real[i]!;
      const ai = blockSpectrum.imag[i]!;
      const br = irSpectrum.real[i]!;
      const bi = irSpectrum.imag[i]!;
      product.real[i] = ar * br - ai * bi;
      product.imag[i] = ar * bi + ai * br;
    }
    const time = inverseFft(product);
    for (let i = 0; i < time.length && start + i < output.length; i += 1) output[start + i] = (output[start + i] ?? 0) + time[i]!;
  }
  return output.subarray(0, input.length).slice();
}

export function convolveStereo(left: Float32Array, right: Float32Array, ir: Float32Array): { left: Float32Array; right: Float32Array } {
  return { left: convolve(left, ir), right: convolve(right, ir) };
}

const irCache = new Map<string, Float32Array>();
const impulseCache = new Map<string, Float32Array>();

function resolveIr(buffer: AudioBuffer, params: ReverbParams): Float32Array {
  if (params.impulse) return params.impulse;
  const roomType = params.roomType ?? "medium";
  const decay = params.decayTime ?? roomDecaySeconds(roomType);
  const damping = params.damping ?? 0.5;
  const seed = params.seed ?? 1;
  const key = `${roomType}:${decay}:${damping}:${seed}:${buffer.sampleRate}`;
  const cached = irCache.get(key);
  if (cached) return cached;
  const ir = reverbIr(roomType, { decayTime: decay, damping, seed, sampleRate: buffer.sampleRate });
  if (irCache.size > 32) irCache.clear();
  irCache.set(key, ir);
  return ir;
}

export function reverbEffect(buffer: AudioBuffer, params: ReverbParams = {}): AudioBuffer {
  const wetLevel = clamp01(params.wetLevel ?? 0.3);
  const dryLevel = clamp01(params.dryLevel ?? 1);
  if (wetLevel === 0) return buffer;
  const ir = resolveIr(buffer, params);
  const { channels, length } = buffer;
  const data = new Float32Array(length * channels);
  const preDelaySamples = Math.max(0, Math.round(((params.preDelay ?? 0) / 1000) * buffer.sampleRate));
  const wet = new Float32Array(length * channels);

  for (let channel = 0; channel < channels; channel += 1) {
    const input = new Float32Array(length);
    for (let i = 0; i < length; i += 1) input[i] = buffer.data[i * channels + channel] ?? 0;
    const convolved = convolve(input, ir);
    for (let i = 0; i < length; i += 1) {
      const sourceIndex = i - preDelaySamples;
      wet[i * channels + channel] = sourceIndex >= 0 ? (convolved[sourceIndex] ?? 0) : 0;
    }
  }
  for (let i = 0; i < length * channels; i += 1) data[i] = (buffer.data[i] ?? 0) * dryLevel + (wet[i] ?? 0) * wetLevel;
  return { sampleRate: buffer.sampleRate, channels, length, data };
}

export async function loadImpulseResponse(path: string, options: LoadImpulseOptions = {}): Promise<Float32Array> {
  const key = `${path}@${options.sampleRate ?? 48000}`;
  const cached = impulseCache.get(key);
  if (cached) return cached;
  const decoded = await decodeAudio(path, {
    cache: options.cache,
    targetSampleRate: options.sampleRate ?? 48000,
    targetChannels: 1,
  });
  const samples = Float32Array.from(toMonoSignal(decoded.buffer));
  impulseCache.set(key, samples);
  return samples;
}

export function clearImpulseCache(): void {
  impulseCache.clear();
}

export const PRESET_IRS: Readonly<Record<string, () => Float32Array>> = {
  "room-small": () => roomSmall(0.8, 48000),
  hall: () => hall(2.5, 48000),
  plate: () => plate(1.8, 48000),
  chamber: () => chamber(2.2, 48000),
  spring: () => spring(1.2, 48000),
};

export function processReverb(buffer: AudioBuffer, params: Readonly<Record<string, unknown>>): AudioBuffer {
  return reverbEffect(buffer, params as ReverbParams);
}

export const reverbProcessor: AudioProcessorExtension = {
  name: "reverb",
  process: (buffer, params) => processReverb(buffer, params),
};
