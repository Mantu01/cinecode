import {
  convolveOverlapAdd,
  createBandPassFilter,
  createHighPassFilter,
  createLowPassFilter,
  noteToFrequency,
  synthesizeReverbIr,
} from "cinecode/audio";
import { random } from "cinecode/random";

export const SAMPLE_RATE = 48000;
export const CHANNELS = 2;
export const DURATION = 20;
export const TOTAL_FRAMES = SAMPLE_RATE * DURATION;
export const TWO_PI = Math.PI * 2;

export function addStereoSample(buf: Float32Array, frame: number, left: number, right: number): void {
  if (frame < 0 || frame >= TOTAL_FRAMES) return;
  const idx = frame * 2;
  buf[idx] = (buf[idx] ?? 0) + left;
  buf[idx + 1] = (buf[idx + 1] ?? 0) + right;
}

export function panGains(pan: number): [number, number] {
  const clamped = Math.max(-1, Math.min(1, pan));
  const angle = ((clamped + 1) * Math.PI) / 4;
  return [Math.cos(angle), Math.sin(angle)];
}

function polyBlep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

function softSaw(phase: number, dt: number): number {
  return 2 * phase - 1 - polyBlep(phase, dt);
}

function warmTriangle(phase: number): number {
  return 1 - 4 * Math.abs(Math.round(phase - 0.25) - (phase - 0.25));
}

export function addKick(buf: Float32Array, timeSec: number, gain: number): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(0.28 * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const freq = 48 + 115 * Math.exp(-t / 0.022);
    phase += (TWO_PI * freq) / SAMPLE_RATE;
    const body = Math.sin(phase) * Math.exp(-t / 0.16) * (1 - Math.exp(-t / 0.003));
    const click = Math.sin(TWO_PI * 1400 * t) * Math.exp(-t / 0.004) * 0.22;
    const sample = Math.tanh((body + click) * 1.25) * gain;
    addStereoSample(buf, start + i, sample, sample);
  }
}

export function addSoftBrush(
  buf: Float32Array,
  timeSec: number,
  gain: number,
  rng: ReturnType<typeof random>,
): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(0.16 * SAMPLE_RATE);
  const mono = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    mono[i] = rng.range(-1, 1) * Math.exp(-t / 0.055) * (1 - Math.exp(-t / 0.002));
  }
  const bp = createBandPassFilter(3200, 0.85, SAMPLE_RATE);
  const out = new Float32Array(len);
  bp.process(mono, out, 0, len);
  for (let i = 0; i < len; i += 1) {
    const s = out[i]! * gain;
    addStereoSample(buf, start + i, s * 0.9, s * 1.05);
  }
}

export function addHat(
  buf: Float32Array,
  timeSec: number,
  gain: number,
  pan: number,
  rng: ReturnType<typeof random>,
): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(0.08 * SAMPLE_RATE);
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    raw[i] = rng.range(-1, 1) * Math.exp(-t / 0.024) * (1 - Math.exp(-t / 0.001));
  }
  const hp = createHighPassFilter(7800, 0.75, SAMPLE_RATE);
  const out = new Float32Array(len);
  hp.process(raw, out, 0, len);
  const [gL, gR] = panGains(pan);
  for (let i = 0; i < len; i += 1) {
    const s = out[i]! * gain;
    addStereoSample(buf, start + i, s * gL, s * gR);
  }
}

export function addWarmBass(
  buf: Float32Array,
  note: string,
  timeSec: number,
  durSec: number,
  gain: number,
): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor((durSec + 0.08) * SAMPLE_RATE);
  const freq = noteToFrequency(note);
  const dt = freq / SAMPLE_RATE;
  const raw = new Float32Array(len);
  const out = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const env = (1 - Math.exp(-t / 0.008)) * (t > durSec ? Math.exp(-(t - durSec) / 0.035) : 1);
    phase = (phase + dt) % 1;
    raw[i] = (warmTriangle(phase) * 0.65 + Math.sin(TWO_PI * phase) * 0.45) * env;
  }
  const lp = createLowPassFilter(520, 0.9, SAMPLE_RATE);
  lp.process(raw, out, 0, len);
  for (let i = 0; i < len; i += 1) {
    const s = out[i]! * gain;
    addStereoSample(buf, start + i, s, s);
  }
}

export function addPadChord(
  buf: Float32Array,
  notes: readonly string[],
  timeSec: number,
  durSec: number,
  gain: number,
): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor((durSec + 0.75) * SAMPLE_RATE);
  const rawL = new Float32Array(len);
  const rawR = new Float32Array(len);
  const detunes = [-7, 0, 7];
  const pans = [-0.55, 0, 0.55];
  for (let n = 0; n < notes.length; n += 1) {
    const base = noteToFrequency(notes[n]!);
    for (let v = 0; v < detunes.length; v += 1) {
      const freq = base * Math.pow(2, detunes[v]! / 1200);
      const dt = freq / SAMPLE_RATE;
      const [gL, gR] = panGains(pans[v]!);
      let phase = (n * 0.21 + v * 0.33) % 1;
      for (let i = 0; i < len; i += 1) {
        const t = i / SAMPLE_RATE;
        const env = Math.min(1, t / 0.32) * (t > durSec ? Math.exp(-(t - durSec) / 0.35) : 1);
        phase = (phase + dt) % 1;
        const wave = warmTriangle(phase) * 0.7 + softSaw(phase, dt) * 0.25;
        const val = wave * env * 0.22;
        rawL[i] = rawL[i]! + val * gL;
        rawR[i] = rawR[i]! + val * gR;
      }
    }
  }
  const lpL = createLowPassFilter(1450, 0.8, SAMPLE_RATE);
  const lpR = createLowPassFilter(1450, 0.8, SAMPLE_RATE);
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);
  lpL.process(rawL, outL, 0, len);
  lpR.process(rawR, outR, 0, len);
  const norm = gain / Math.sqrt(notes.length);
  for (let i = 0; i < len; i += 1) {
    addStereoSample(buf, start + i, outL[i]! * norm, outR[i]! * norm);
  }
}

export function addBellPluck(
  buf: Float32Array,
  note: string,
  timeSec: number,
  durSec: number,
  gain: number,
  pan: number,
): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor((durSec + 0.3) * SAMPLE_RATE);
  const freq = noteToFrequency(note);
  const [gL, gR] = panGains(pan);
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const env = (1 - Math.exp(-t / 0.003)) * Math.exp(-t / Math.max(0.09, durSec * 0.75));
    const fm = Math.sin(TWO_PI * freq * 2 * t) * Math.exp(-t / 0.04) * 0.35;
    const sig = (Math.sin(TWO_PI * freq * t + fm) * 0.75 + Math.sin(TWO_PI * freq * 2 * t) * 0.14) * env * gain;
    addStereoSample(buf, start + i, sig * gL, sig * gR);
  }
}

export function addPuppyYip(
  buf: Float32Array,
  timeSec: number,
  gain: number,
  pan: number,
  pitchScale = 1,
): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(0.16 * SAMPLE_RATE);
  const raw = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const u = Math.min(1, t / 0.125);
    const freq = (480 + 420 * Math.sin(Math.PI * Math.pow(u, 0.75))) * pitchScale;
    phase += (TWO_PI * freq) / SAMPLE_RATE;
    const env = (1 - Math.exp(-t / 0.008)) * Math.exp(-Math.max(0, t - 0.045) / 0.032);
    const harm = Math.sin(phase) * 0.65 + Math.sin(phase * 2) * 0.25 + Math.sin(phase * 3) * 0.1;
    raw[i] = harm * env;
  }
  const bp = createBandPassFilter(1150 * pitchScale, 1.3, SAMPLE_RATE);
  const out = new Float32Array(len);
  bp.process(raw, out, 0, len);
  const [gL, gR] = panGains(pan);
  for (let i = 0; i < len; i += 1) {
    const s = (out[i]! * 0.75 + raw[i]! * 0.35) * gain;
    addStereoSample(buf, start + i, s * gL, s * gR);
  }
}

export function addRocketWhoosh(
  buf: Float32Array,
  timeSec: number,
  durSec: number,
  gain: number,
  pan: number,
  rng: ReturnType<typeof random>,
): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const u = i / len;
    const env = Math.sin(Math.PI * u) * Math.pow(1 - u * 0.35, 0.6);
    raw[i] = rng.range(-1, 1) * env;
  }
  const bp = createBandPassFilter(420, 1.1, SAMPLE_RATE);
  const out = new Float32Array(len);
  const block = 256;
  for (let off = 0; off < len; off += block) {
    const count = Math.min(block, len - off);
    const u = off / len;
    bp.setCutoff(240 + 1800 * Math.sin(Math.PI * u));
    bp.process(raw, out, off, count);
  }
  const [gL, gR] = panGains(pan);
  for (let i = 0; i < len; i += 1) {
    const s = out[i]! * gain;
    addStereoSample(buf, start + i, s * gL, s * gR);
  }
}

export function addUfoBeamHum(buf: Float32Array, timeSec: number, durSec: number, gain: number): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const u = i / len;
    const env = Math.min(1, t / 0.35) * Math.min(1, (durSec - t) / 0.45);
    const lfo = Math.sin(TWO_PI * 5.6 * t);
    const freq = 340 + 45 * Math.sin(Math.PI * u) + lfo * 18;
    phase += (TWO_PI * freq) / SAMPLE_RATE;
    const s = (Math.sin(phase) * 0.72 + Math.sin(phase * 2) * 0.18) * env * gain;
    addStereoSample(buf, start + i, s * (0.85 + 0.15 * lfo), s * (0.85 - 0.15 * lfo));
  }
}

export function mixWetReverb(buf: Float32Array, wet: number, decaySec: number): Float32Array {
  const irL = synthesizeReverbIr("hall", {
    duration: decaySec,
    decayTime: decaySec * 0.85,
    sampleRate: SAMPLE_RATE,
    seed: 202607,
  });
  const irR = synthesizeReverbIr("hall", {
    duration: decaySec,
    decayTime: decaySec * 0.85,
    sampleRate: SAMPLE_RATE,
    seed: 202609,
  });
  const wetL = convolveOverlapAdd(extractChannel(buf, 0), irL, 65536);
  const wetR = convolveOverlapAdd(extractChannel(buf, 1), irR, 65536);
  const out = new Float32Array(buf.length);
  for (let i = 0; i < TOTAL_FRAMES; i += 1) {
    out[i * 2] = buf[i * 2]! * (1 - wet * 0.25) + (wetL[i] ?? 0) * wet;
    out[i * 2 + 1] = buf[i * 2 + 1]! * (1 - wet * 0.25) + (wetR[i] ?? 0) * wet;
  }
  return out;
}

function extractChannel(buf: Float32Array, ch: 0 | 1): Float32Array {
  const out = new Float32Array(TOTAL_FRAMES);
  for (let i = 0; i < TOTAL_FRAMES; i += 1) {
    out[i] = buf[i * 2 + ch]!;
  }
  return out;
}
