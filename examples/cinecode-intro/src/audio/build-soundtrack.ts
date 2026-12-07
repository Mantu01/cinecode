import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  applyEq,
  applyTruePeakLimiter,
  compressAudio,
  convolveOverlapAdd,
  createBandPassFilter,
  createHighPassFilter,
  createLowPassFilter,
  encodeWavBuffer,
  extractBandsLogarithmic,
  fft,
  magnitude,
  measureLoudness,
  measureTruePeakDb,
  normalizeLoudness,
  noteToFrequency,
  synthesizeReverbIr,
  type AudioBuffer as CineAudioBuffer,
} from "cinecode/audio";
import { random } from "cinecode/random";

const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const DURATION = 60;
const TOTAL_FRAMES = SAMPLE_RATE * DURATION;
const BPM = 120;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;
const TWO_PI = Math.PI * 2;

function createStereoBuffer(): CineAudioBuffer {
  return {
    sampleRate: SAMPLE_RATE,
    channels: CHANNELS,
    length: TOTAL_FRAMES,
    data: new Float32Array(TOTAL_FRAMES * CHANNELS),
  };
}

function addStereoSample(buf: Float32Array, frame: number, left: number, right: number): void {
  if (frame < 0 || frame >= TOTAL_FRAMES) return;
  const idx = frame * 2;
  buf[idx] = (buf[idx] ?? 0) + left;
  buf[idx + 1] = (buf[idx + 1] ?? 0) + right;
}

function panGains(pan: number): [number, number] {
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
  const raw = 2 * phase - 1;
  return raw - polyBlep(phase, dt);
}

function warmTriangle(phase: number): number {
  return 1 - 4 * Math.abs(Math.round(phase - 0.25) - (phase - 0.25));
}

function addKick(buf: Float32Array, timeSec: number, gain: number, subTail = 0.28): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor((subTail + 0.08) * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const freq = 44 + 125 * Math.exp(-t / 0.024);
    phase += (TWO_PI * freq) / SAMPLE_RATE;
    const bodyEnv = Math.exp(-t / subTail) * (1 - Math.exp(-t / 0.002));
    const clickEnv = Math.exp(-t / 0.0045);
    const click = Math.sin(TWO_PI * 1650 * t) * clickEnv * 0.35;
    const body = Math.sin(phase) * bodyEnv;
    const sample = Math.tanh((body + click) * 1.45) * gain;
    addStereoSample(buf, start + i, sample, sample);
  }
}

function addSnare(buf: Float32Array, timeSec: number, gain: number, rng: ReturnType<typeof random>): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(0.24 * SAMPLE_RATE);
  const mono = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const f = 148 + 90 * Math.exp(-t / 0.014);
    phase += (TWO_PI * f) / SAMPLE_RATE;
    const tone = Math.sin(phase) * Math.exp(-t / 0.055) * 0.55;
    const noise = rng.range(-1, 1) * Math.exp(-t / 0.09) * (1 - Math.exp(-t / 0.0015));
    mono[i] = tone + noise * 0.85;
  }
  const bp = createBandPassFilter(2400, 0.9, SAMPLE_RATE);
  const filtered = new Float32Array(len);
  bp.process(mono, filtered, 0, len);
  const haas = Math.floor(0.0065 * SAMPLE_RATE);
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const body = mono[i]! * 0.45 * Math.exp(-t / 0.08);
    const l = (body + filtered[i]! * 0.9) * gain;
    const r = (body + (i >= haas ? filtered[i - haas]! : filtered[i]!) * 0.9) * gain;
    addStereoSample(buf, start + i, l, r);
  }
}

function addHat(
  buf: Float32Array,
  timeSec: number,
  gain: number,
  open: boolean,
  pan: number,
  rng: ReturnType<typeof random>,
): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const decay = open ? 0.14 : 0.032;
  const len = Math.floor((decay * 4.5) * SAMPLE_RATE);
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const env = Math.exp(-t / decay) * (1 - Math.exp(-t / 0.001));
    const metal =
      Math.sin(TWO_PI * 5320 * t) * 0.22 +
      Math.sin(TWO_PI * 7840 * t) * 0.22 +
      Math.sin(TWO_PI * 10430 * t) * 0.16;
    raw[i] = (rng.range(-1, 1) * 0.8 + metal * 0.4) * env;
  }
  const hp = createHighPassFilter(7200, 0.75, SAMPLE_RATE);
  const out = new Float32Array(len);
  hp.process(raw, out, 0, len);
  const [gL, gR] = panGains(pan);
  for (let i = 0; i < len; i += 1) {
    const s = out[i]! * gain;
    addStereoSample(buf, start + i, s * gL, s * gR);
  }
}

function addBassNote(
  buf: Float32Array,
  note: string,
  timeSec: number,
  durSec: number,
  gain: number,
  bright = 1,
): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor((durSec + 0.08) * SAMPLE_RATE);
  const freq = noteToFrequency(note);
  const dt = freq / SAMPLE_RATE;
  const dt2 = (freq * 1.003) / SAMPLE_RATE;
  const raw = new Float32Array(len);
  const filtered = new Float32Array(len);
  let p1 = 0;
  let p2 = 0.37;
  let subP = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const attack = 1 - Math.exp(-t / 0.006);
    const release = t > durSec ? Math.exp(-(t - durSec) / 0.03) : 1;
    const env = attack * release;
    p1 = (p1 + dt) % 1;
    p2 = (p2 + dt2) % 1;
    subP = (subP + dt) % 1;
    const sawMix = (softSaw(p1, dt) + softSaw(p2, dt2)) * 0.5;
    const sub = Math.sin(TWO_PI * subP) * 0.65;
    raw[i] = (sawMix * 0.6 * bright + sub) * env;
  }
  const lp1 = createLowPassFilter(520 * bright + 180, 1.15, SAMPLE_RATE);
  const lp2 = createLowPassFilter(720 * bright + 220, 0.9, SAMPLE_RATE);
  const tmp = new Float32Array(len);
  lp1.process(raw, tmp, 0, len);
  lp2.process(tmp, filtered, 0, len);
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const subOnly = Math.sin(TWO_PI * freq * t) * (1 - Math.exp(-t / 0.006)) * (t > durSec ? Math.exp(-(t - durSec) / 0.03) : 1);
    const s = Math.tanh((filtered[i]! * 0.85 + subOnly * 0.45) * 1.25) * gain;
    addStereoSample(buf, start + i, s, s);
  }
}

function addPadChord(
  buf: Float32Array,
  notes: readonly string[],
  timeSec: number,
  durSec: number,
  gain: number,
  cutoffStart: number,
  cutoffEnd: number,
): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const releaseTail = 0.9;
  const len = Math.floor((durSec + releaseTail) * SAMPLE_RATE);
  const leftRaw = new Float32Array(len);
  const rightRaw = new Float32Array(len);
  const detunes = [-9, -3, 3, 9];
  const pans = [-0.72, -0.25, 0.25, 0.72];

  for (let nIdx = 0; nIdx < notes.length; nIdx += 1) {
    const baseFreq = noteToFrequency(notes[nIdx]!);
    for (let v = 0; v < detunes.length; v += 1) {
      const freq = baseFreq * Math.pow(2, detunes[v]! / 1200);
      const dt = freq / SAMPLE_RATE;
      const [gL, gR] = panGains(pans[v]!);
      let phase = ((nIdx * 0.19 + v * 0.27) % 1);
      for (let i = 0; i < len; i += 1) {
        const t = i / SAMPLE_RATE;
        const att = Math.min(1, t / 0.35);
        const rel = t > durSec ? Math.exp(-(t - durSec) / 0.38) : 1;
        const env = att * att * rel;
        phase = (phase + dt) % 1;
        const wave = softSaw(phase, dt) * 0.7 + warmTriangle(phase) * 0.3;
        const val = wave * env * 0.22;
        leftRaw[i] = leftRaw[i]! + val * gL;
        rightRaw[i] = rightRaw[i]! + val * gR;
      }
    }
  }

  const lpL = createLowPassFilter(cutoffStart, 0.85, SAMPLE_RATE);
  const lpR = createLowPassFilter(cutoffStart, 0.85, SAMPLE_RATE);
  const block = 512;
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);
  for (let offset = 0; offset < len; offset += block) {
    const count = Math.min(block, len - offset);
    const prog = Math.min(1, offset / Math.max(1, durSec * SAMPLE_RATE));
    const cutoff = cutoffStart + (cutoffEnd - cutoffStart) * prog;
    lpL.setCutoff(cutoff);
    lpR.setCutoff(cutoff);
    lpL.process(leftRaw, outL, offset, count);
    lpR.process(rightRaw, outR, offset, count);
  }

  const norm = gain / Math.sqrt(notes.length);
  for (let i = 0; i < len; i += 1) {
    addStereoSample(buf, start + i, outL[i]! * norm, outR[i]! * norm);
  }
}

function addPluck(
  buf: Float32Array,
  note: string,
  timeSec: number,
  durSec: number,
  gain: number,
  pan: number,
  brightness = 1,
): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor((durSec + 0.35) * SAMPLE_RATE);
  const freq = noteToFrequency(note);
  const dt = freq / SAMPLE_RATE;
  const raw = new Float32Array(len);
  const out = new Float32Array(len);
  let p1 = 0;
  let p2 = 0.5;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const attack = 1 - Math.exp(-t / 0.0025);
    const decay = Math.exp(-t / Math.max(0.08, durSec * 0.85));
    const fm = Math.sin(TWO_PI * freq * 2 * t) * Math.exp(-t / 0.025) * 0.45 * brightness;
    p1 = (p1 + dt) % 1;
    p2 = (p2 + dt * 1.002) % 1;
    const tone = (softSaw(p1, dt) * 0.55 + warmTriangle(p2) * 0.45 + fm * 0.25) * attack * decay;
    raw[i] = tone;
  }
  const lp = createLowPassFilter(4200 * brightness, 0.9, SAMPLE_RATE);
  const block = 256;
  for (let offset = 0; offset < len; offset += block) {
    const count = Math.min(block, len - offset);
    const t = offset / SAMPLE_RATE;
    const cutoff = 520 + 4400 * brightness * Math.exp(-t / 0.09);
    lp.setCutoff(cutoff);
    lp.process(raw, out, offset, count);
  }
  const [gL, gR] = panGains(pan);
  for (let i = 0; i < len; i += 1) {
    const s = out[i]! * gain;
    addStereoSample(buf, start + i, s * gL, s * gR);
  }
}

function addLeadNote(
  buf: Float32Array,
  note: string,
  timeSec: number,
  durSec: number,
  gain: number,
  pan: number,
): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor((durSec + 0.45) * SAMPLE_RATE);
  const freq = noteToFrequency(note);
  const rawL = new Float32Array(len);
  const rawR = new Float32Array(len);
  let p1 = 0;
  let p2 = 0.23;
  let p3 = 0.61;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const vibDepth = Math.min(1, t / 0.18) * 0.0045;
    const vib = Math.sin(TWO_PI * 5.2 * t) * vibDepth;
    const att = 1 - Math.exp(-t / 0.022);
    const rel = t > durSec ? Math.exp(-(t - durSec) / 0.22) : 1;
    const env = att * rel;
    const d1 = (freq * (1 + vib)) / SAMPLE_RATE;
    const d2 = (freq * 1.004 * (1 + vib)) / SAMPLE_RATE;
    const d3 = (freq * 0.996 * (1 + vib)) / SAMPLE_RATE;
    p1 = (p1 + d1) % 1;
    p2 = (p2 + d2) % 1;
    p3 = (p3 + d3) % 1;
    const s1 = softSaw(p1, d1) * 0.5 + warmTriangle(p1) * 0.5;
    const s2 = softSaw(p2, d2);
    const s3 = softSaw(p3, d3);
    rawL[i] = (s1 * 0.5 + s2 * 0.35 + s3 * 0.15) * env;
    rawR[i] = (s1 * 0.5 + s3 * 0.35 + s2 * 0.15) * env;
  }
  const lpL = createLowPassFilter(3200, 1.0, SAMPLE_RATE);
  const lpR = createLowPassFilter(3200, 1.0, SAMPLE_RATE);
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);
  lpL.process(rawL, outL, 0, len);
  lpR.process(rawR, outR, 0, len);
  const [gL, gR] = panGains(pan);
  for (let i = 0; i < len; i += 1) {
    addStereoSample(buf, start + i, outL[i]! * gain * gL, outR[i]! * gain * gR);
  }
}

function addStereoDelay(buf: Float32Array, delayLSec: number, delayRSec: number, feedback: number, wet: number): void {
  const dL = Math.floor(delayLSec * SAMPLE_RATE);
  const dR = Math.floor(delayRSec * SAMPLE_RATE);
  const copy = new Float32Array(buf);
  const dampL = createLowPassFilter(2800, 0.707, SAMPLE_RATE);
  const dampR = createLowPassFilter(2800, 0.707, SAMPLE_RATE);
  const inL = new Float32Array(TOTAL_FRAMES);
  const inR = new Float32Array(TOTAL_FRAMES);
  for (let i = 0; i < TOTAL_FRAMES; i += 1) {
    inL[i] = copy[i * 2]!;
    inR[i] = copy[i * 2 + 1]!;
  }
  const dInL = new Float32Array(TOTAL_FRAMES);
  const dInR = new Float32Array(TOTAL_FRAMES);
  dampL.process(inL, dInL, 0, TOTAL_FRAMES);
  dampR.process(inR, dInR, 0, TOTAL_FRAMES);

  const wetL = new Float32Array(TOTAL_FRAMES);
  const wetR = new Float32Array(TOTAL_FRAMES);
  for (let i = 0; i < TOTAL_FRAMES; i += 1) {
    const srcL = i >= dL ? dInL[i - dL]! + wetR[i - dL]! * feedback : 0;
    const srcR = i >= dR ? dInR[i - dR]! + wetL[i - dR]! * feedback : 0;
    wetL[i] = srcL;
    wetR[i] = srcR;
    buf[i * 2] = buf[i * 2]! + srcL * wet;
    buf[i * 2 + 1] = buf[i * 2 + 1]! + srcR * wet;
  }
}

function applySidechainDuck(buf: Float32Array, kickTimes: readonly number[], depth = 0.56): void {
  const env = new Float32Array(TOTAL_FRAMES).fill(1);
  const attackSamp = Math.floor(0.006 * SAMPLE_RATE);
  const releaseSamp = Math.floor(0.24 * SAMPLE_RATE);
  for (const kt of kickTimes) {
    const start = Math.floor(kt * SAMPLE_RATE);
    for (let i = 0; i < attackSamp + releaseSamp; i += 1) {
      const idx = start + i;
      if (idx < 0 || idx >= TOTAL_FRAMES) continue;
      let gain: number;
      if (i < attackSamp) {
        const p = i / attackSamp;
        gain = 1 - depth * p;
      } else {
        const p = (i - attackSamp) / releaseSamp;
        gain = (1 - depth) + depth * (1 - Math.exp(-3.6 * p));
      }
      if (gain < env[idx]!) env[idx] = gain;
    }
  }
  for (let i = 0; i < TOTAL_FRAMES; i += 1) {
    const g = env[i]!;
    buf[i * 2] = buf[i * 2]! * g;
    buf[i * 2 + 1] = buf[i * 2 + 1]! * g;
  }
}

function addSubImpact(buf: Float32Array, timeSec: number, gain: number): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(2.2 * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const freq = 34 + 76 * Math.exp(-t / 0.14);
    phase += (TWO_PI * freq) / SAMPLE_RATE;
    const env = (1 - Math.exp(-t / 0.004)) * Math.exp(-t / 0.85);
    const sample = Math.tanh(Math.sin(phase) * 1.4) * env * gain;
    addStereoSample(buf, start + i, sample, sample);
  }
}

function addNoiseRiser(
  buf: Float32Array,
  startSec: number,
  durSec: number,
  gain: number,
  rng: ReturnType<typeof random>,
): void {
  const start = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  const rawL = new Float32Array(len);
  const rawR = new Float32Array(len);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < len; i += 1) {
    const p = i / len;
    const whiteL = rng.range(-1, 1);
    const whiteR = rng.range(-1, 1);
    b0 = 0.997 * b0 + whiteL * 0.099;
    b1 = 0.963 * b1 + whiteR * 0.296;
    b2 = 0.57 * b2 + (whiteL + whiteR) * 0.52;
    const env = Math.pow(p, 2.2) * (p > 0.985 ? (1 - p) / 0.015 : 1);
    rawL[i] = (b0 + b2 * 0.4 + whiteL * 0.35) * env;
    rawR[i] = (b1 + b2 * 0.4 + whiteR * 0.35) * env;
  }
  const bpL = createBandPassFilter(300, 1.8, SAMPLE_RATE);
  const bpR = createBandPassFilter(300, 1.8, SAMPLE_RATE);
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);
  const block = 512;
  for (let offset = 0; offset < len; offset += block) {
    const count = Math.min(block, len - offset);
    const p = offset / len;
    const freq = 240 * Math.pow(22, p);
    bpL.setCutoff(freq);
    bpR.setCutoff(freq * 1.03);
    bpL.process(rawL, outL, offset, count);
    bpR.process(rawR, outR, offset, count);
  }
  for (let i = 0; i < len; i += 1) {
    addStereoSample(buf, start + i, outL[i]! * gain, outR[i]! * gain);
  }
}

function addWhoosh(
  buf: Float32Array,
  centerSec: number,
  durSec: number,
  gain: number,
  panDir: number,
  rng: ReturnType<typeof random>,
): void {
  const start = Math.floor((centerSec - durSec * 0.5) * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const p = i / len;
    const env = Math.sin(Math.PI * p) ** 1.8;
    raw[i] = rng.range(-1, 1) * env;
  }
  const bp = createBandPassFilter(600, 1.1, SAMPLE_RATE);
  const out = new Float32Array(len);
  const block = 256;
  for (let offset = 0; offset < len; offset += block) {
    const count = Math.min(block, len - offset);
    const p = offset / len;
    bp.setCutoff(350 + 2600 * Math.sin(Math.PI * p));
    bp.process(raw, out, offset, count);
  }
  for (let i = 0; i < len; i += 1) {
    const p = i / len;
    const pan = (p * 2 - 1) * panDir * 0.65;
    const [gL, gR] = panGains(pan);
    const s = out[i]! * gain;
    addStereoSample(buf, start + i, s * gL, s * gR);
  }
}

function addKeystroke(buf: Float32Array, timeSec: number, gain: number, pitchJitter: number, pan: number): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(0.025 * SAMPLE_RATE);
  const [gL, gR] = panGains(pan);
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const env = Math.exp(-t / 0.004) * (1 - Math.exp(-t / 0.0004));
    const f1 = 1950 * pitchJitter;
    const f2 = 3680 * pitchJitter;
    const s = (Math.sin(TWO_PI * f1 * t) * 0.6 + Math.sin(TWO_PI * f2 * t) * 0.4) * env * gain;
    addStereoSample(buf, start + i, s * gL, s * gR);
  }
}

function addGlassChime(buf: Float32Array, note: string, timeSec: number, gain: number, pan: number): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(1.4 * SAMPLE_RATE);
  const freq = noteToFrequency(note);
  const [gL, gR] = panGains(pan);
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const env = (1 - Math.exp(-t / 0.004)) * Math.exp(-t / 0.42);
    const h1 = Math.sin(TWO_PI * freq * t);
    const h2 = Math.sin(TWO_PI * freq * 2.0 * t) * 0.35 * Math.exp(-t / 0.22);
    const h3 = Math.sin(TWO_PI * freq * 3.0 * t) * 0.15 * Math.exp(-t / 0.14);
    const s = (h1 + h2 + h3) * env * gain;
    addStereoSample(buf, start + i, s * gL, s * gR);
  }
}

function mixWetReverb(dryBuf: Float32Array, wetAmount: number, irDuration = 2.0, decayTime = 1.7): Float32Array {
  const left = new Float32Array(TOTAL_FRAMES);
  const right = new Float32Array(TOTAL_FRAMES);
  for (let i = 0; i < TOTAL_FRAMES; i += 1) {
    left[i] = dryBuf[i * 2]!;
    right[i] = dryBuf[i * 2 + 1]!;
  }
  const ir = synthesizeReverbIr("hall", {
    duration: irDuration,
    decayTime,
    sampleRate: SAMPLE_RATE,
    seed: 77,
  });
  const wetLeft = convolveOverlapAdd(left, ir, 65536);
  const wetRight = convolveOverlapAdd(right, ir, 65536);
  const out = new Float32Array(TOTAL_FRAMES * 2);
  for (let i = 0; i < TOTAL_FRAMES; i += 1) {
    out[i * 2] = left[i]! + wetLeft[i]! * wetAmount;
    out[i * 2 + 1] = right[i]! + wetRight[i]! * wetAmount;
  }
  return out;
}

function applyFadeOut(buf: Float32Array, startSec: number, endSec: number): void {
  const sFrame = Math.floor(startSec * SAMPLE_RATE);
  const eFrame = Math.min(TOTAL_FRAMES, Math.floor(endSec * SAMPLE_RATE));
  const span = Math.max(1, eFrame - sFrame);
  for (let i = sFrame; i < TOTAL_FRAMES; i += 1) {
    const p = i >= eFrame ? 1 : (i - sFrame) / span;
    const g = Math.cos(p * Math.PI * 0.5);
    buf[i * 2] = buf[i * 2]! * g;
    buf[i * 2 + 1] = buf[i * 2 + 1]! * g;
  }
}

function buildMusicBed(): CineAudioBuffer {
  const rng = random(202601);
  const drumBus = createStereoBuffer();
  const bassBus = createStereoBuffer();
  const padBus = createStereoBuffer();
  const arpBus = createStereoBuffer();
  const leadBus = createStereoBuffer();

  const chords: readonly (readonly [string, readonly string[]])[] = [
    ["D2", ["D3", "F3", "A3", "C4", "E4"]],
    ["Bb1", ["Bb2", "D3", "F3", "A3", "C4"]],
    ["F2", ["F3", "A3", "C4", "E4", "G4"]],
    ["C2", ["C3", "G3", "A3", "D4", "E4"]],
  ];

  const arpNotes: readonly (readonly string[])[] = [
    ["D4", "A4", "C5", "E5", "F5", "E5", "C5", "A4"],
    ["Bb3", "F4", "A4", "C5", "D5", "C5", "A4", "F4"],
    ["F4", "C5", "E5", "G5", "A5", "G5", "E5", "C5"],
    ["C4", "G4", "A4", "D5", "E5", "D5", "A4", "G4"],
  ];

  const leadPhrase: readonly (readonly [number, string, number])[] = [
    [0.0, "A4", 1.5],
    [1.5, "C5", 0.5],
    [2.0, "D5", 1.5],
    [3.5, "F5", 0.5],
    [4.0, "E5", 1.5],
    [5.5, "C5", 0.5],
    [6.0, "A4", 1.5],
    [7.5, "G4", 0.5],
  ];

  const kickTimes: number[] = [];

  addPadChord(padBus.data, ["D3", "A3", "E4"], 0.0, 4.0, 0.24, 240, 720);
  addBassNote(bassBus.data, "D2", 0.0, 3.8, 0.22, 0.25);
  addPluck(arpBus.data, "A4", 1.0, 0.7, 0.14, -0.3, 0.6);
  addPluck(arpBus.data, "E5", 2.0, 0.8, 0.16, 0.3, 0.7);
  addPluck(arpBus.data, "D5", 3.0, 0.7, 0.15, -0.25, 0.7);

  addPadChord(padBus.data, ["D3", "F3", "A3", "C4", "E4"], 4.0, 4.0, 0.34, 420, 1950);
  addBassNote(bassBus.data, "D2", 4.0, 0.9, 0.34, 0.45);
  addBassNote(bassBus.data, "F2", 5.0, 0.45, 0.36, 0.55);
  addBassNote(bassBus.data, "A2", 5.5, 1.4, 0.38, 0.75);
  addKick(drumBus.data, 4.0, 0.52, 0.3);
  addKick(drumBus.data, 5.0, 0.55, 0.3);
  addKick(drumBus.data, 5.5, 0.58, 0.3);
  for (let i = 0; i < 16; i += 1) {
    const t = 6.0 + i * 0.125;
    addSnare(drumBus.data, t, 0.14 + (i / 16) * 0.32, rng);
  }

  for (let bar = 4; bar < 29; bar += 1) {
    const barStart = bar * BAR;
    const cIdx = (bar - 4) % 4;
    const [root, chord] = chords[cIdx]!;
    const arp = arpNotes[cIdx]!;
    const isDrop1 = bar >= 4 && bar < 8;
    const isCode = bar >= 8 && bar < 13;
    const isShowcase = bar >= 13 && bar < 19;
    const isBreakdown = bar >= 19 && bar < 21;
    const isPeak = bar >= 21 && bar < 24;
    const isTerminal = bar >= 24 && bar < 27;
    const isFinale = bar >= 27;

    if (isBreakdown) {
      addPadChord(padBus.data, chord, barStart, BAR, 0.32, 650, 1450);
      addBassNote(bassBus.data, root, barStart, 1.85, 0.28, 0.4);
      for (let i = 0; i < 8; i += 1) {
        addPluck(arpBus.data, arp[i]!, barStart + i * 0.25, 0.35, 0.16, (i % 2 === 0 ? -0.45 : 0.45), 0.75);
      }
      continue;
    }

    const padCutoffA = isCode ? 580 : isShowcase || isPeak || isFinale ? 1100 : 880;
    const padCutoffB = isCode ? 1050 : isShowcase || isPeak || isFinale ? 2200 : 1650;
    const padGain = isCode ? 0.25 : isFinale ? 0.38 : 0.32;
    addPadChord(padBus.data, chord, barStart, BAR, padGain, padCutoffA, padCutoffB);

    const bassPattern = isCode ? [0, 0.5, 0.75, 1.0, 1.5, 1.75] : [0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75];
    for (let b = 0; b < bassPattern.length; b += 1) {
      const offset = bassPattern[b]!;
      const note = b % 2 === 1 && !isCode ? root.replace("1", "2").replace("2", "3") : root;
      const bright = isCode ? 0.55 : isDrop1 || isShowcase || isPeak || isFinale ? 0.95 : 0.75;
      addBassNote(bassBus.data, note, barStart + offset, isCode ? 0.22 : 0.19, isCode ? 0.3 : 0.36, bright);
    }

    const hasFullDrums = isDrop1 || isShowcase || isPeak || isTerminal || isFinale;
    for (let beat = 0; beat < 4; beat += 1) {
      const bt = barStart + beat * BEAT;
      if (hasFullDrums || (isCode && (beat === 0 || beat === 2))) {
        addKick(drumBus.data, bt, isFinale ? 0.68 : 0.62, 0.26);
        kickTimes.push(bt);
      }
      if (hasFullDrums && (beat === 1 || beat === 3)) {
        addSnare(drumBus.data, bt, isFinale ? 0.46 : 0.4, rng);
      }
      if (isCode && beat === 2) {
        addSnare(drumBus.data, bt, 0.22, rng);
      }
    }

    const hatSteps = isCode ? 8 : 16;
    const hatStepDur = BAR / hatSteps;
    for (let s = 0; s < hatSteps; s += 1) {
      const ht = barStart + s * hatStepDur;
      const open = hatSteps === 16 && s % 4 === 2 && (isShowcase || isPeak || isFinale);
      const vel = s % 4 === 2 ? 0.24 : s % 2 === 0 ? 0.16 : 0.11;
      const pan = s % 2 === 0 ? -0.26 : 0.26;
      addHat(drumBus.data, ht, vel * (isCode ? 0.65 : 1), open, pan, rng);
    }

    if (bar === 26) {
      for (let i = 0; i < 16; i += 1) {
        const t = barStart + 1.0 + i * 0.0625;
        addSnare(drumBus.data, t, 0.14 + (i / 16) * 0.34, rng);
      }
    }

    const arpSteps = isCode || isTerminal ? 8 : 8;
    for (let i = 0; i < arpSteps; i += 1) {
      const at = barStart + i * 0.25;
      const note = arp[i % arp.length]!;
      const pan = ((i % 4) - 1.5) * 0.35;
      const g = isCode ? 0.17 : isShowcase || isPeak || isFinale ? 0.19 : 0.15;
      addPluck(arpBus.data, note, at, 0.24, g, pan, isCode ? 0.8 : 1.05);
    }

    if ((isDrop1 || isShowcase || isPeak || isFinale) && (bar - 4) % 4 === 0) {
      const phraseStart = barStart;
      for (const [relSec, lNote, lDur] of leadPhrase) {
        if (phraseStart + relSec + lDur <= 58.2) {
          addLeadNote(leadBus.data, lNote, phraseStart + relSec, lDur * 0.92, isFinale ? 0.24 : 0.2, 0.12);
        }
      }
    }
  }

  addPadChord(padBus.data, ["D3", "F3", "A3", "C4", "E4"], 58.0, 1.2, 0.3, 1400, 420);
  addBassNote(bassBus.data, "D2", 58.0, 1.4, 0.3, 0.35);
  addKick(drumBus.data, 58.0, 0.55, 0.32);

  applySidechainDuck(padBus.data, kickTimes, 0.5);
  applySidechainDuck(bassBus.data, kickTimes, 0.35);
  addStereoDelay(arpBus.data, 0.375, 0.25, 0.34, 0.38);
  addStereoDelay(leadBus.data, 0.375, 0.5, 0.36, 0.42);

  const wetPads = mixWetReverb(padBus.data, 0.42, 2.2, 1.9);
  const wetArpLead = new Float32Array(TOTAL_FRAMES * 2);
  for (let i = 0; i < TOTAL_FRAMES * 2; i += 1) {
    wetArpLead[i] = arpBus.data[i]! + leadBus.data[i]!;
  }
  const reverbedMelodic = mixWetReverb(wetArpLead, 0.28, 1.8, 1.5);
  const wetDrums = mixWetReverb(drumBus.data, 0.11, 1.1, 0.9);

  const master = createStereoBuffer();
  for (let i = 0; i < TOTAL_FRAMES * 2; i += 1) {
    master.data[i] = wetDrums[i]! + bassBus.data[i]! + wetPads[i]! + reverbedMelodic[i]!;
  }

  applyFadeOut(master.data, 58.4, 59.95);

  const eqed = applyEq(master, [
    { type: "low-cut", frequency: 28, q: 0.707 },
    { type: "peaking", frequency: 240, gainDb: -2.0, q: 1.1 },
    { type: "peaking", frequency: 3200, gainDb: 1.8, q: 0.9 },
    { type: "high-shelf", frequency: 10500, gainDb: 1.6, slope: 1 },
  ]);

  const compressed = compressAudio(eqed, {
    thresholdDb: -16,
    ratio: 2.2,
    attackTime: 0.014,
    releaseTime: 0.18,
    makeupDb: 1.5,
    kneeDb: 8,
  });

  const normalized = normalizeLoudness(compressed.buffer, {
    targetLufs: -15.2,
    maxTruePeakDb: -2.0,
    limit: true,
  });

  return normalized.buffer;
}

function buildSfxLayer(): CineAudioBuffer {
  const rng = random(202699);
  const sfx = createStereoBuffer();

  addGlassChime(sfx.data, "A5", 0.5, 0.18, -0.25);
  addGlassChime(sfx.data, "E6", 1.5, 0.16, 0.25);
  addWhoosh(sfx.data, 2.0, 0.7, 0.22, 1, rng);

  addSubImpact(sfx.data, 4.0, 0.48);
  addSubImpact(sfx.data, 5.0, 0.52);
  addSubImpact(sfx.data, 5.5, 0.58);
  addNoiseRiser(sfx.data, 6.0, 2.0, 0.36, rng);

  addSubImpact(sfx.data, 8.0, 0.68);
  addGlassChime(sfx.data, "D5", 8.0, 0.24, -0.35);
  addGlassChime(sfx.data, "A5", 8.05, 0.22, 0.35);

  addWhoosh(sfx.data, 16.0, 0.65, 0.26, -1, rng);
  for (let k = 0; k < 56; k += 1) {
    const t = 16.6 + k * 0.135 + (k % 5 === 0 ? 0.04 : 0);
    if (t < 24.8) {
      const jitter = 0.92 + rng.next() * 0.18;
      const pan = -0.35 + (k % 7) * 0.08;
      addKeystroke(sfx.data, t, 0.11, jitter, pan);
    }
  }

  addWhoosh(sfx.data, 26.0, 0.7, 0.28, 1, rng);
  addSubImpact(sfx.data, 26.0, 0.44);
  addWhoosh(sfx.data, 30.0, 0.55, 0.24, -1, rng);
  addSubImpact(sfx.data, 30.0, 0.42);
  addWhoosh(sfx.data, 34.0, 0.55, 0.24, 1, rng);
  addSubImpact(sfx.data, 34.0, 0.42);
  addWhoosh(sfx.data, 38.0, 0.75, 0.28, -1, rng);

  addNoiseRiser(sfx.data, 40.5, 1.5, 0.28, rng);
  addSubImpact(sfx.data, 42.0, 0.52);

  addWhoosh(sfx.data, 48.0, 0.65, 0.26, 1, rng);
  for (let k = 0; k < 22; k += 1) {
    const t = 48.5 + k * 0.095;
    addKeystroke(sfx.data, t, 0.12, 0.95 + rng.next() * 0.14, -0.2);
  }
  addGlassChime(sfx.data, "C5", 50.6, 0.18, -0.3);
  addGlassChime(sfx.data, "G5", 50.7, 0.18, 0.3);

  addNoiseRiser(sfx.data, 52.0, 2.0, 0.4, rng);
  addSubImpact(sfx.data, 54.0, 0.72);
  addGlassChime(sfx.data, "D5", 54.0, 0.26, -0.4);
  addGlassChime(sfx.data, "A5", 54.04, 0.24, 0.4);
  addGlassChime(sfx.data, "F6", 54.08, 0.2, 0.0);

  const reverbed = mixWetReverb(sfx.data, 0.24, 1.5, 1.2);
  for (let i = 0; i < reverbed.length; i += 1) {
    reverbed[i] = reverbed[i]! * 0.72;
  }
  applyFadeOut(reverbed, 58.0, 59.9);
  const sfxBuffer: CineAudioBuffer = {
    sampleRate: SAMPLE_RATE,
    channels: CHANNELS,
    length: TOTAL_FRAMES,
    data: reverbed,
  };
  const limited = applyTruePeakLimiter(sfxBuffer, { ceilingDb: -4.5 });
  return limited.buffer;
}

function balanceAndLimitPair(music: CineAudioBuffer, sfx: CineAudioBuffer): CineAudioBuffer {
  const preSum = createStereoBuffer();
  for (let i = 0; i < preSum.data.length; i += 1) {
    preSum.data[i] = music.data[i]! + sfx.data[i]!;
  }
  const preStats = measureLoudness(preSum);
  const targetLufs = -14.0;
  const gainScale = Math.min(1.15, Math.pow(10, (targetLufs - preStats.integratedLufs) / 20));
  for (let i = 0; i < preSum.data.length; i += 1) {
    music.data[i] = music.data[i]! * gainScale;
    sfx.data[i] = sfx.data[i]! * gainScale;
  }

  const ceiling = Math.pow(10, -1.4 / 20);
  const env = new Float32Array(TOTAL_FRAMES).fill(1);
  for (let f = 0; f < TOTAL_FRAMES; f += 1) {
    const sumL = Math.abs(music.data[f * 2]! + sfx.data[f * 2]!);
    const sumR = Math.abs(music.data[f * 2 + 1]! + sfx.data[f * 2 + 1]!);
    const peak = Math.max(sumL, sumR);
    if (peak > ceiling) {
      env[f] = ceiling / peak;
    }
  }

  const lookahead = 96;
  const smoothed = new Float32Array(TOTAL_FRAMES).fill(1);
  for (let f = 0; f < TOTAL_FRAMES; f += 1) {
    let minG = 1;
    const end = Math.min(TOTAL_FRAMES - 1, f + lookahead);
    for (let k = f; k <= end; k += 1) {
      if (env[k]! < minG) minG = env[k]!;
    }
    smoothed[f] = minG;
  }

  const attackCoef = Math.exp(-1 / (0.002 * SAMPLE_RATE));
  const releaseCoef = Math.exp(-1 / (0.085 * SAMPLE_RATE));
  let cur = 1;
  for (let f = 0; f < TOTAL_FRAMES; f += 1) {
    const target = smoothed[f]!;
    if (target < cur) {
      cur = attackCoef * cur + (1 - attackCoef) * target;
      if (target < cur) cur = target;
    } else {
      cur = releaseCoef * cur + (1 - releaseCoef) * target;
    }
    music.data[f * 2] = music.data[f * 2]! * cur;
    music.data[f * 2 + 1] = music.data[f * 2 + 1]! * cur;
    sfx.data[f * 2] = sfx.data[f * 2]! * cur;
    sfx.data[f * 2 + 1] = sfx.data[f * 2 + 1]! * cur;
  }

  const combined = createStereoBuffer();
  for (let i = 0; i < combined.data.length; i += 1) {
    combined.data[i] = music.data[i]! + sfx.data[i]!;
  }
  return combined;
}

const mediaDir = resolve(process.cwd(), "media");
mkdirSync(mediaDir, { recursive: true });

const music = buildMusicBed();
const sfx = buildSfxLayer();
const combined = balanceAndLimitPair(music, sfx);
const combinedData = combined.data;

const musicStats = measureLoudness(music);
const combinedStats = measureLoudness(combined);
const combinedPeak = measureTruePeakDb(combined);

writeFileSync(resolve(mediaDir, "music-bed.wav"), encodeWavBuffer(music, 24));
writeFileSync(resolve(mediaDir, "sfx-hits.wav"), encodeWavBuffer(sfx, 24));
writeFileSync(resolve(mediaDir, "soundtrack.wav"), encodeWavBuffer(combined, 24));

const fps = 60;
const frameCount = DURATION * fps;
const bandCount = 32;
const fftSize = 2048;
const hann = new Float32Array(fftSize);
for (let i = 0; i < fftSize; i += 1) {
  hann[i] = 0.5 * (1 - Math.cos((TWO_PI * i) / (fftSize - 1)));
}
const windowSamples = new Float32Array(fftSize);
const prevBands = new Float32Array(bandCount);
const framesData: number[][] = [];
const rmsData: number[] = [];

for (let f = 0; f < frameCount; f += 1) {
  const center = Math.floor((f / fps) * SAMPLE_RATE);
  const start = center - fftSize / 2;
  let energy = 0;
  for (let i = 0; i < fftSize; i += 1) {
    const idx = start + i;
    const mono =
      idx >= 0 && idx < TOTAL_FRAMES
        ? (combinedData[idx * 2]! + combinedData[idx * 2 + 1]!) * 0.5
        : 0;
    windowSamples[i] = mono * hann[i]!;
    energy += mono * mono;
  }
  const rms = Math.min(1, Math.sqrt(energy / fftSize) * 2.4);
  rmsData.push(Math.round(rms * 1000) / 1000);
  const mags = magnitude(fft(windowSamples));
  const rawBands = extractBandsLogarithmic(mags, bandCount, SAMPLE_RATE);
  const quantized: number[] = [];
  for (let b = 0; b < bandCount; b += 1) {
    const dbNorm = Math.min(1, Math.max(0, Math.log10(1 + rawBands[b]! * 0.14) / 2.35));
    const smoothed = prevBands[b]! * 0.45 + dbNorm * 0.55;
    prevBands[b] = smoothed;
    quantized.push(Math.round(smoothed * 255));
  }
  framesData.push(quantized);
}

const spectrumModule = [
  `export const SPECTRUM_BANDS = ${bandCount};`,
  `export const SPECTRUM_FPS = ${fps};`,
  `export const AUDIO_RMS: readonly number[] = ${JSON.stringify(rmsData)};`,
  `export const AUDIO_SPECTRUM: readonly (readonly number[])[] = ${JSON.stringify(framesData)};`,
  "",
].join("\n");

writeFileSync(resolve(process.cwd(), "src/audio/spectrum-data.ts"), spectrumModule, "utf8");

console.log(
  JSON.stringify({
    durationSec: DURATION,
    sampleRate: SAMPLE_RATE,
    musicLufs: Number(musicStats.integratedLufs.toFixed(2)),
    combinedLufs: Number(combinedStats.integratedLufs.toFixed(2)),
    combinedTruePeakDb: Number(combinedPeak.toFixed(2)),
    spectrumFrames: framesData.length,
  }),
);
