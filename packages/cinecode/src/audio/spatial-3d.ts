import { toMonoSignal } from "./fft.js";
import { directConvolve } from "./reverb.js";
import { applyDopplerShift, onePoleCoefficient } from "./spatial.js";
import type { AudioBuffer } from "./types.js";

export interface SphericalPosition {
  readonly azimuthDegrees: number;
  readonly elevationDegrees?: number;
  readonly distance?: number;
}

export interface FirstOrderAmbisonics {
  readonly sampleRate: number;
  readonly length: number;
  readonly w: Float32Array;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
}

export interface AmbisonicEncodeOptions {
  readonly gain?: number;
  readonly normalisation?: "sn3d" | "n3d";
}

export interface BinauralOptions {
  readonly headRadiusM?: number;
  readonly speedOfSound?: number;
  readonly listenerYawDegrees?: number;
  readonly airAbsorption?: boolean;
  readonly radialVelocity?: number;
  readonly impulseLength?: number;
  readonly sampleRate?: number;
}

export interface BinauralImpulseResponse {
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly itdSeconds: number;
  readonly ildDb: number;
}

const DEFAULT_HEAD_RADIUS_M = 0.0875;
const DEFAULT_SPEED_OF_SOUND = 343;
const DEFAULT_IMPULSE_LENGTH = 96;

function distanceGain(distance: number | undefined): number {
  return distance === undefined || distance <= 1 ? 1 : 1 / distance;
}

export function sphericalToUnitVector(position: SphericalPosition): readonly [number, number, number] {
  const azimuth = (position.azimuthDegrees * Math.PI) / 180;
  const elevation = ((position.elevationDegrees ?? 0) * Math.PI) / 180;
  const cosineElevation = Math.cos(elevation);
  return [cosineElevation * Math.cos(azimuth), cosineElevation * Math.sin(azimuth), Math.sin(elevation)];
}

export function encodeFoa(
  buffer: AudioBuffer,
  position: SphericalPosition,
  options: AmbisonicEncodeOptions = {},
): FirstOrderAmbisonics {
  const [forward, left, up] = sphericalToUnitVector(position);
  const wScale = (options.normalisation ?? "sn3d") === "n3d" ? 1 : Math.SQRT1_2;
  const gain = (options.gain ?? 1) * distanceGain(position.distance);
  const mono = toMonoSignal(buffer);
  const { sampleRate, length } = buffer;
  const w = new Float32Array(length);
  const x = new Float32Array(length);
  const y = new Float32Array(length);
  const z = new Float32Array(length);
  for (let frame = 0; frame < length; frame += 1) {
    const sample = (mono[frame] ?? 0) * gain;
    w[frame] = sample * wScale;
    x[frame] = sample * forward;
    y[frame] = sample * left;
    z[frame] = sample * up;
  }
  return { sampleRate, length, w, x, y, z };
}

export function rotateFirstOrder(foa: FirstOrderAmbisonics, yawDegrees: number, pitchDegrees = 0): FirstOrderAmbisonics {
  const yaw = (yawDegrees * Math.PI) / 180;
  const pitch = (pitchDegrees * Math.PI) / 180;
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  const { w, x, y, z } = foa;
  const rotatedX = new Float32Array(x.length);
  const rotatedY = new Float32Array(x.length);
  const rotatedZ = new Float32Array(x.length);
  for (let index = 0; index < x.length; index += 1) {
    const sx = x[index] ?? 0;
    const sy = y[index] ?? 0;
    const sz = z[index] ?? 0;
    const yawX = sx * cosYaw + sy * sinYaw;
    rotatedX[index] = yawX * cosPitch + sz * sinPitch;
    rotatedY[index] = -sx * sinYaw + sy * cosYaw;
    rotatedZ[index] = -yawX * sinPitch + sz * cosPitch;
  }
  return { sampleRate: foa.sampleRate, length: foa.length, w, x: rotatedX, y: rotatedY, z: rotatedZ };
}

export function foaToStereo(
  foa: FirstOrderAmbisonics,
  options: { readonly headYawDegrees?: number } = {},
): AudioBuffer {
  const rotated = options.headYawDegrees ? rotateFirstOrder(foa, options.headYawDegrees) : foa;
  const data = new Float32Array(rotated.length * 2);
  for (let index = 0; index < rotated.length; index += 1) {
    const w = rotated.w[index] ?? 0;
    const x = rotated.x[index] ?? 0;
    const y = rotated.y[index] ?? 0;
    const z = rotated.z[index] ?? 0;
    data[index * 2] = Math.SQRT1_2 * w + 0.5 * y + 0.25 * x + 0.25 * z;
    data[index * 2 + 1] = Math.SQRT1_2 * w - 0.5 * y + 0.25 * x + 0.25 * z;
  }
  return { sampleRate: rotated.sampleRate, channels: 2, length: rotated.length, data };
}

export function bFormatChannels(foa: FirstOrderAmbisonics): readonly Float32Array[] {
  return [foa.w, foa.x, foa.y, foa.z];
}

function woodworthDelay(azimuthRadians: number, headRadius: number, speedOfSound: number): number {
  const angle = Math.min(Math.PI / 2, Math.abs(azimuthRadians));
  return (headRadius / speedOfSound) * (angle + Math.sin(angle));
}

export function interauralTimeDifference(
  azimuthDegrees: number,
  options: Pick<BinauralOptions, "headRadiusM" | "speedOfSound"> = {},
): { readonly leftSeconds: number; readonly rightSeconds: number; readonly differenceSeconds: number } {
  const azimuth = (Math.max(-180, Math.min(180, azimuthDegrees)) * Math.PI) / 180;
  const magnitude = woodworthDelay(azimuth, options.headRadiusM ?? DEFAULT_HEAD_RADIUS_M, options.speedOfSound ?? DEFAULT_SPEED_OF_SOUND);
  const side = Math.sign(azimuth);
  return {
    leftSeconds: side >= 0 ? magnitude : 0,
    rightSeconds: side >= 0 ? 0 : magnitude,
    differenceSeconds: magnitude * side,
  };
}

export function interauralLevelDifference(azimuthDegrees: number): number {
  return -6 * Math.sin((Math.max(-90, Math.min(90, azimuthDegrees)) * Math.PI) / 180);
}

function applyAirAbsorption(buffer: AudioBuffer, distance: number): AudioBuffer {
  if (distance <= 1) return buffer;
  const cutoff = Math.max(1200, 20000 * Math.exp(-Math.max(0, distance) * 0.015));
  const coefficient = onePoleCoefficient(cutoff, buffer.sampleRate);
  const gain = 1 / (1 + distance * 0.15);
  const data = new Float32Array(buffer.data.length);
  const states = new Float64Array(buffer.channels);
  for (let frame = 0; frame < buffer.length; frame += 1) {
    for (let channel = 0; channel < buffer.channels; channel += 1) {
      const index = frame * buffer.channels + channel;
      const filtered = (states[channel] ?? 0) * coefficient + (buffer.data[index] ?? 0) * (1 - coefficient);
      states[channel] = filtered;
      data[index] = filtered * gain;
    }
  }
  return { ...buffer, data };
}

export function binauralIr(position: SphericalPosition, options: BinauralOptions = {}): BinauralImpulseResponse {
  const sampleRate = options.sampleRate ?? 48000;
  const azimuth = position.azimuthDegrees - (options.listenerYawDegrees ?? 0);
  const itd = interauralTimeDifference(azimuth, options);
  const ild = interauralLevelDifference(azimuth);
  const length = Math.max(16, options.impulseLength ?? DEFAULT_IMPULSE_LENGTH);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const notchDelay = Math.max(1, Math.round(sampleRate / Math.max(2000, 6000 + Math.max(-90, Math.min(90, position.elevationDegrees ?? 0)) * 35)));
  const shadow = Math.min(0.95, Math.max(0.2, 0.75 - Math.abs(ild) / 24));

  const buildEar = (delaySeconds: number, gainDb: number, ear: Float32Array): void => {
    const delaySamples = Math.min(length - 2, Math.max(0, delaySeconds * sampleRate));
    const delayInteger = Math.floor(delaySamples);
    const fraction = delaySamples - delayInteger;
    const gain = 10 ** (gainDb / 20);
    ear[delayInteger] = (ear[delayInteger] ?? 0) + (1 - fraction) * gain;
    ear[delayInteger + 1] = (ear[delayInteger + 1] ?? 0) + fraction * gain;
    let state = 0;
    for (let index = 0; index < length; index += 1) {
      state = shadow * state + (ear[index] ?? 0) * (1 - shadow);
      ear[index] = state;
    }
    const notchIndex = delayInteger + notchDelay;
    if (notchIndex < length) ear[notchIndex] = (ear[notchIndex] ?? 0) - gain * 0.3;
    let energy = 0;
    for (let index = 0; index < length; index += 1) energy += (ear[index] ?? 0) ** 2;
    const normalisation = energy > 0 ? 1 / Math.sqrt(energy) : 1;
    for (let index = 0; index < length; index += 1) ear[index] = (ear[index] ?? 0) * normalisation;
  };

  buildEar(itd.leftSeconds, ild / 2, left);
  buildEar(itd.rightSeconds, -ild / 2, right);
  return { left, right, itdSeconds: itd.differenceSeconds, ildDb: ild };
}

export function binauralRender(buffer: AudioBuffer, position: SphericalPosition, options: BinauralOptions = {}): AudioBuffer {
  const source = options.radialVelocity ? applyDopplerShift(buffer, options.radialVelocity) : buffer;
  const prepared = options.airAbsorption === false ? source : applyAirAbsorption(source, position.distance ?? 0);
  const response = binauralIr(position, { ...options, sampleRate: prepared.sampleRate });
  const mono = toMonoSignal(prepared);
  const left = directConvolve(mono, response.left);
  const right = directConvolve(mono, response.right);
  const data = new Float32Array(prepared.length * 2);
  for (let frame = 0; frame < prepared.length; frame += 1) {
    data[frame * 2] = Math.tanh(left[frame] ?? 0);
    data[frame * 2 + 1] = Math.tanh(right[frame] ?? 0);
  }
  return { sampleRate: prepared.sampleRate, channels: 2, length: prepared.length, data };
}
