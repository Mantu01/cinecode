import type { AudioBuffer } from "../types.js";
import { fromDb } from "../metering.js";
import { applyFade, applyPan } from "../processing.js";
import { reverbEffect } from "../reverb.js";

export function createGainEffect(gainDb: number): (buffer: AudioBuffer) => AudioBuffer {
  const gain = fromDb(gainDb);
  return (buffer: AudioBuffer): AudioBuffer => {
    const output = new Float32Array(buffer.data.length);
    for (let i = 0; i < buffer.data.length; i += 1) output[i] = buffer.data[i]! * gain;
    return { ...buffer, data: output };
  };
}

export function createPanEffect(pan: number): (buffer: AudioBuffer) => AudioBuffer {
  return (buffer: AudioBuffer): AudioBuffer => applyPan(buffer, pan);
}

export function createDelayEffect(
  delayTime: number,
  feedback: number,
  wetDryMix: number,
  sampleRate: number,
): (buffer: AudioBuffer) => AudioBuffer {
  const delaySamples = Math.max(0, Math.floor(delayTime * sampleRate));
  if (delaySamples === 0) return (b) => b;
  const wet = Math.max(0, Math.min(1, wetDryMix));
  const dry = 1 - wet;
  return (buffer: AudioBuffer): AudioBuffer => {
    const data = buffer.data;
    const output = new Float32Array(data.length);
    const delayBuffer = new Float32Array(delaySamples * buffer.channels);
    let delayIndex = 0;
    for (let i = 0; i < buffer.length; i += 1) {
      for (let c = 0; c < buffer.channels; c += 1) {
        const idx = i * buffer.channels + c;
        const dIdx = delayIndex * buffer.channels + c;
        const input = data[idx]!;
        const delayed = delayBuffer[dIdx]!;
        output[idx] = input * dry + delayed * wet;
        delayBuffer[dIdx] = input + delayed * feedback;
      }
      delayIndex = (delayIndex + 1) % delaySamples;
    }
    return { ...buffer, data: output };
  };
}

export function createReverbEffect(
  roomSize: number,
  damping: number,
  wetDryMix: number,
  sampleRate: number,
  seed = 42,
): (buffer: AudioBuffer) => AudioBuffer {
  const decayTime = Math.max(0.1, Math.min(8, roomSize * 2));
  return (buffer: AudioBuffer): AudioBuffer =>
    reverbEffect(
      sampleRate > 0 && buffer.sampleRate !== sampleRate ? { ...buffer, sampleRate } : buffer,
      { decayTime, damping, seed, wetLevel: wetDryMix, dryLevel: 1 - wetDryMix },
    );
}

export function createFadeEffect(fadeIn: number, fadeOut: number, _sampleRate: number): (buffer: AudioBuffer) => AudioBuffer {
  return (buffer: AudioBuffer): AudioBuffer => applyFade(buffer, fadeIn, fadeOut);
}

export function createSaturationEffect(drive: number): (buffer: AudioBuffer) => AudioBuffer {
  const norm = drive === 0 ? 1 : Math.tanh(drive);
  return (buffer: AudioBuffer): AudioBuffer => {
    if (drive === 0) return buffer;
    const output = new Float32Array(buffer.data.length);
    for (let i = 0; i < buffer.data.length; i += 1) output[i] = Math.tanh(buffer.data[i]! * drive) / norm;
    return { ...buffer, data: output };
  };
}