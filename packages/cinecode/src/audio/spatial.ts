import { clamp01 } from "../shared/math.js";
import type { AudioBuffer } from "./types.js";

export interface SpatialPosition {
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  readonly maxDistance?: number;
  readonly rolloffFactor?: number;
}

export interface AttenuationResult {
  readonly gain: number;
  readonly distance: number;
  readonly lowPass: number;
}

export interface StereoGains {
  readonly left: number;
  readonly right: number;
  readonly gain: number;
}

export function sourceDistance(position: SpatialPosition): number {
  return Math.hypot(position.x ?? 0, position.y ?? 0, position.z ?? 0);
}

export function distanceAtten(
  distance: number,
  maxDistance = Number.POSITIVE_INFINITY,
  rolloffFactor = 1,
): number {
  if (!Number.isFinite(maxDistance) || maxDistance <= 0) {
    return 1 / (1 + Math.max(0, rolloffFactor) * Math.max(0, distance));
  }
  if (distance >= maxDistance) return 0;
  if (rolloffFactor <= 0) return 1;
  const clamped = Math.min(distance / maxDistance, 0.999);
  const inverse = 1 / (1 + rolloffFactor * distance);
  return clamp01(inverse * (1 - clamped * clamped) + (1 - clamped) * 0.15);
}

export function perceptualAttenuation(
  distance: number,
  maxDistance = Number.POSITIVE_INFINITY,
  rolloffFactor = 1,
): number {
  if (distance <= 1) return 1;
  if (distance >= maxDistance) return 0;
  const far = Math.max(0, 1 - Math.log(distance) / Math.log(Math.max(2, maxDistance)));
  return clamp01(far * Math.max(0.05, 1 - rolloffFactor * 0.1));
}

export function airAbsorption(distance: number, maxDistance = Number.POSITIVE_INFINITY): number {
  const normalized = Number.isFinite(maxDistance) ? Math.min(1, distance / Math.max(1, maxDistance)) : Math.min(1, distance / 30);
  return Math.max(0.15, 1 - normalized * 0.85);
}

export function spatialAttenuation(position: SpatialPosition): AttenuationResult {
  const distance = sourceDistance(position);
  const gain = distanceAtten(distance, position.maxDistance, position.rolloffFactor ?? 1);
  return { gain, distance, lowPass: airAbsorption(distance, position.maxDistance) };
}

export function onePoleCoefficient(cutoffHz: number, sampleRate: number): number {
  const clamped = Math.max(20, Math.min(sampleRate / 2 - 1, cutoffHz));
  return Math.exp((-2 * Math.PI * clamped) / sampleRate);
}

export function computeStereoSpan(position: SpatialPosition): StereoGains {
  const azimuth = Math.atan2(position.x ?? 0, (position.z ?? 0) === 0 ? 1 : (position.z ?? 0));
  const left = clamp01(Math.cos((azimuth + Math.PI / 2) / 2));
  const right = clamp01(Math.sin((azimuth + Math.PI / 2) / 2));
  const attenuation = spatialAttenuation(position);
  return { left: left * attenuation.gain, right: right * attenuation.gain, gain: attenuation.gain };
}

export function applySpatialPanning(source: AudioBuffer, position: SpatialPosition): AudioBuffer {
  const gains = computeStereoSpan(position);
  const data = new Float32Array(source.length * 2);
  const sourceChannels = source.channels;
  const attenuation = spatialAttenuation(position);
  const coefficient = onePoleCoefficient(2200 * attenuation.lowPass, source.sampleRate);
  let lowLeft = 0;
  let lowRight = 0;

  for (let i = 0; i < source.length; i += 1) {
    const leftSample = sourceChannels === 1 ? source.data[i]! : source.data[i * sourceChannels]!;
    const rightSample = sourceChannels === 1 ? source.data[i]! : source.data[i * sourceChannels + 1]!;
    lowLeft = coefficient * lowLeft + (1 - coefficient) * leftSample;
    lowRight = coefficient * lowRight + (1 - coefficient) * rightSample;
    data[i * 2] = lowLeft * gains.left;
    data[i * 2 + 1] = lowRight * gains.right;
  }
  return { sampleRate: source.sampleRate, channels: 2, length: source.length, data };
}

export function spatialPanBuffer(buffer: AudioBuffer, position: SpatialPosition, channelCount: 1 | 2 = 2): AudioBuffer {
  if (channelCount === 1) {
    const attenuation = spatialAttenuation(position);
    const data = new Float32Array(buffer.length);
    for (let i = 0; i < buffer.length; i += 1) data[i] = (buffer.data[i * buffer.channels] ?? 0) * attenuation.gain;
    return { sampleRate: buffer.sampleRate, channels: 1, length: buffer.length, data };
  }
  return applySpatialPanning(buffer, position);
}

export function applyDopplerShift(source: AudioBuffer, radialVelocity: number, speedOfSound = 343): AudioBuffer {
  if (Math.abs(radialVelocity) < 0.1) return source;
  const ratio = Math.max(0.5, Math.min(2, speedOfSound / (speedOfSound + radialVelocity)));
  const length = Math.max(1, Math.round(source.length / ratio));
  const data = new Float32Array(length * source.channels);
  for (let i = 0; i < length; i += 1) {
    const position = i * ratio;
    const index = Math.floor(position);
    const fraction = position - index;
    for (let channel = 0; channel < source.channels; channel += 1) {
      const current = source.data[index * source.channels + channel] ?? 0;
      const next = source.data[(index + 1) * source.channels + channel] ?? current;
      data[i * source.channels + channel] = current + (next - current) * fraction;
    }
  }
  return { sampleRate: source.sampleRate, channels: source.channels, length, data };
}
