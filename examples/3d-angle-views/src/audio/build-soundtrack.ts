import { defineAudio } from "cinecode";
import {
  applyEq,
  bandPass,
  compress,
  convolve,
  lowPass,
  noteFreq,
  normalizeAudio,
  peakLimiter,
  reverbIr,
  type AudioBuffer as CineAudioBuffer,
} from "cinecode/audio";
import { random } from "cinecode/core";

const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const DURATION = 10;
const TOTAL_FRAMES = SAMPLE_RATE * DURATION;
const TAU = Math.PI * 2;

function createBuffer(): CineAudioBuffer {
  return {
    sampleRate: SAMPLE_RATE,
    channels: CHANNELS,
    length: TOTAL_FRAMES,
    data: new Float32Array(TOTAL_FRAMES * CHANNELS),
  };
}

function addSample(buf: Float32Array, frame: number, left: number, right: number): void {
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

function warmTriangle(phase: number): number {
  return 1 - 4 * Math.abs(Math.round(phase - 0.25) - (phase - 0.25));
}

function addPadChord(buf: Float32Array, notes: readonly string[], timeSec: number, durSec: number, gain: number): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor((durSec + 0.65) * SAMPLE_RATE);
  const rawL = new Float32Array(len);
  const rawR = new Float32Array(len);
  const detunes = [-6, 0, 7];
  const pans = [-0.5, 0, 0.5];
  for (let n = 0; n < notes.length; n += 1) {
    const base = noteFreq(notes[n]!);
    for (let v = 0; v < detunes.length; v += 1) {
      const freq = base * Math.pow(2, detunes[v]! / 1200);
      const dt = freq / SAMPLE_RATE;
      const [gL, gR] = panGains(pans[v]!);
      let phase = (n * 0.21 + v * 0.33) % 1;
      for (let i = 0; i < len; i += 1) {
        const t = i / SAMPLE_RATE;
        const env = Math.min(1, t / 0.45) * (t > durSec ? Math.exp(-(t - durSec) / 0.3) : 1);
        phase = (phase + dt) % 1;
        const wave = warmTriangle(phase) * 0.74 + Math.sin(TAU * phase) * 0.3;
        const val = wave * env * 0.2;
        rawL[i] = rawL[i]! + val * gL;
        rawR[i] = rawR[i]! + val * gR;
      }
    }
  }
  const lpL = lowPass(1350, 0.7, SAMPLE_RATE);
  const lpR = lowPass(1350, 0.7, SAMPLE_RATE);
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);
  lpL.process(rawL, outL, 0, len);
  lpR.process(rawR, outR, 0, len);
  const norm = gain / Math.sqrt(notes.length);
  for (let i = 0; i < len; i += 1) {
    addSample(buf, start + i, outL[i]! * norm, outR[i]! * norm);
  }
}

function addBass(buf: Float32Array, note: string, timeSec: number, durSec: number, gain: number): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor((durSec + 0.14) * SAMPLE_RATE);
  const freq = noteFreq(note);
  const dt = freq / SAMPLE_RATE;
  const raw = new Float32Array(len);
  const out = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const env = (1 - Math.exp(-t / 0.02)) * (t > durSec ? Math.exp(-(t - durSec) / 0.09) : 1);
    phase = (phase + dt) % 1;
    raw[i] = (Math.sin(TAU * phase) * 0.68 + warmTriangle(phase) * 0.38 + Math.sin(TAU * phase * 2) * 0.12) * env;
  }
  const lp = lowPass(360, 0.8, SAMPLE_RATE);
  lp.process(raw, out, 0, len);
  for (let i = 0; i < len; i += 1) {
    const s = out[i]! * gain;
    addSample(buf, start + i, s, s);
  }
}

function addPluck(buf: Float32Array, note: string, timeSec: number, durSec: number, gain: number, pan: number): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor((durSec + 0.35) * SAMPLE_RATE);
  const freq = noteFreq(note);
  const [gL, gR] = panGains(pan);
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const env = (1 - Math.exp(-t / 0.004)) * Math.exp(-t / Math.max(0.12, durSec * 0.62));
    const fm = Math.sin(TAU * freq * 2 * t) * Math.exp(-t / 0.05) * 0.28;
    const sig =
      (Math.sin(TAU * freq * t + fm) * 0.78 + Math.sin(TAU * freq * 2 * t) * 0.12 + Math.sin(TAU * freq * 3 * t) * 0.04) *
      env *
      gain;
    addSample(buf, start + i, sig * gL, sig * gR);
  }
}

function addBrush(buf: Float32Array, timeSec: number, gain: number, pan: number, rng: ReturnType<typeof random>): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(0.14 * SAMPLE_RATE);
  const mono = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    mono[i] = rng.range(-1, 1) * Math.exp(-t / 0.05) * (1 - Math.exp(-t / 0.004));
  }
  const bp = bandPass(3800, 0.7, SAMPLE_RATE);
  const out = new Float32Array(len);
  bp.process(mono, out, 0, len);
  const [gL, gR] = panGains(pan);
  for (let i = 0; i < len; i += 1) {
    const s = out[i]! * gain;
    addSample(buf, start + i, s * gL, s * gR);
  }
}

function addFootstep(buf: Float32Array, timeSec: number, gain: number, pan: number, rng: ReturnType<typeof random>): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(0.17 * SAMPLE_RATE);
  const raw = new Float32Array(len);
  const thud = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    raw[i] = rng.range(-1, 1) * Math.exp(-t / 0.032) * (1 - Math.exp(-t / 0.0025));
    thud[i] = Math.sin(TAU * (82 - 20 * Math.min(1, t / 0.06)) * t) * Math.exp(-t / 0.04) * 0.5;
  }
  const bp = bandPass(1050, 0.7, SAMPLE_RATE);
  const out = new Float32Array(len);
  bp.process(raw, out, 0, len);
  const [gL, gR] = panGains(pan);
  for (let i = 0; i < len; i += 1) {
    const s = (out[i]! * 0.85 + thud[i]!) * gain;
    addSample(buf, start + i, s * gL, s * gR);
  }
}

function addCarWhoosh(
  buf: Float32Array,
  timeSec: number,
  durSec: number,
  gain: number,
  panStart: number,
  panEnd: number,
  rng: ReturnType<typeof random>,
): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const u = i / len;
    raw[i] = rng.range(-1, 1) * Math.pow(Math.sin(Math.PI * u), 1.5) * (0.75 + 0.25 * Math.sin(Math.PI * 3 * u));
  }
  const lp = lowPass(300, 0.8, SAMPLE_RATE);
  const out = new Float32Array(len);
  const block = 256;
  for (let off = 0; off < len; off += block) {
    const count = Math.min(block, len - off);
    const u = off / len;
    lp.setCutoff(260 + 1100 * Math.pow(Math.sin(Math.PI * u), 1.4));
    lp.process(raw, out, off, count);
  }
  for (let i = 0; i < len; i += 1) {
    const u = i / len;
    const pan = panStart + (panEnd - panStart) * (u * u * (3 - 2 * u));
    const [gL, gR] = panGains(pan);
    const s = out[i]! * gain;
    addSample(buf, start + i, s * gL, s * gR);
  }
}

function addFlutter(buf: Float32Array, timeSec: number, durSec: number, gain: number, pan: number, rng: ReturnType<typeof random>): void {
  const start = Math.floor(timeSec * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const t = i / SAMPLE_RATE;
    const u = t / durSec;
    const env = Math.min(1, t / 0.03) * Math.pow(1 - u, 0.8);
    raw[i] = rng.range(-1, 1) * env * (0.3 + 0.7 * Math.max(0, Math.sin(TAU * 12.5 * t)));
  }
  const bp = bandPass(1500, 0.8, SAMPLE_RATE);
  const out = new Float32Array(len);
  bp.process(raw, out, 0, len);
  const [gL, gR] = panGains(pan);
  for (let i = 0; i < len; i += 1) {
    const s = out[i]! * gain;
    addSample(buf, start + i, s * gL, s * gR);
  }
}

function addAmbience(buf: Float32Array, rng: ReturnType<typeof random>): void {
  const noiseL = new Float32Array(TOTAL_FRAMES);
  const noiseR = new Float32Array(TOTAL_FRAMES);
  const airL = new Float32Array(TOTAL_FRAMES);
  const airR = new Float32Array(TOTAL_FRAMES);
  for (let i = 0; i < TOTAL_FRAMES; i += 1) {
    const t = i / SAMPLE_RATE;
    noiseL[i] = rng.range(-1, 1) * (0.82 + 0.18 * Math.sin(TAU * 0.13 * t + 0.4));
    noiseR[i] = rng.range(-1, 1) * (0.82 + 0.18 * Math.sin(TAU * 0.11 * t + 1.9));
    airL[i] = rng.range(-1, 1) * (0.6 + 0.4 * Math.sin(TAU * 0.07 * t + 0.8));
    airR[i] = rng.range(-1, 1) * (0.6 + 0.4 * Math.sin(TAU * 0.09 * t + 2.3));
  }
  const humL = new Float32Array(TOTAL_FRAMES);
  const humR = new Float32Array(TOTAL_FRAMES);
  const airOutL = new Float32Array(TOTAL_FRAMES);
  const airOutR = new Float32Array(TOTAL_FRAMES);
  lowPass(420, 0.7, SAMPLE_RATE).process(noiseL, humL, 0, TOTAL_FRAMES);
  lowPass(420, 0.7, SAMPLE_RATE).process(noiseR, humR, 0, TOTAL_FRAMES);
  bandPass(2600, 0.5, SAMPLE_RATE).process(airL, airOutL, 0, TOTAL_FRAMES);
  bandPass(2600, 0.5, SAMPLE_RATE).process(airR, airOutR, 0, TOTAL_FRAMES);
  for (let i = 0; i < TOTAL_FRAMES; i += 1) {
    addSample(buf, i, humL[i]! * 0.07 + airOutL[i]! * 0.02, humR[i]! * 0.07 + airOutR[i]! * 0.02);
  }
}

function extractChannel(buf: Float32Array, ch: 0 | 1): Float32Array {
  const out = new Float32Array(TOTAL_FRAMES);
  for (let i = 0; i < TOTAL_FRAMES; i += 1) {
    out[i] = buf[i * 2 + ch]!;
  }
  return out;
}

function mixWetReverb(buf: Float32Array, wet: number, decaySec: number): Float32Array {
  const irL = reverbIr("hall", {
    duration: decaySec,
    decayTime: decaySec * 0.85,
    sampleRate: SAMPLE_RATE,
    seed: 202631,
  });
  const irR = reverbIr("hall", {
    duration: decaySec,
    decayTime: decaySec * 0.85,
    sampleRate: SAMPLE_RATE,
    seed: 202633,
  });
  const wetL = convolve(extractChannel(buf, 0), irL, 65536);
  const wetR = convolve(extractChannel(buf, 1), irR, 65536);
  const out = new Float32Array(buf.length);
  for (let i = 0; i < TOTAL_FRAMES; i += 1) {
    out[i * 2] = buf[i * 2]! * (1 - wet * 0.25) + (wetL[i] ?? 0) * wet;
    out[i * 2 + 1] = buf[i * 2 + 1]! * (1 - wet * 0.25) + (wetR[i] ?? 0) * wet;
  }
  return out;
}

function applyFade(buf: Float32Array, fadeInEnd: number, fadeOutStart: number): void {
  for (let f = 0; f < TOTAL_FRAMES; f += 1) {
    const t = f / SAMPLE_RATE;
    let g = 1;
    if (t < fadeInEnd) g *= t / fadeInEnd;
    if (t > fadeOutStart) {
      g *= Math.max(0, 1 - (t - fadeOutStart) / (DURATION - fadeOutStart));
    }
    buf[f * 2] = buf[f * 2]! * g;
    buf[f * 2 + 1] = buf[f * 2 + 1]! * g;
  }
}

export function buildSoundtrack(): CineAudioBuffer {
  const rng = random(20261218);

  const padBus = createBuffer();
  const chords: readonly { readonly at: number; readonly dur: number; readonly notes: readonly string[] }[] = [
    { at: 0, dur: 2.5, notes: ["F3", "A3", "C4", "E4", "G4"] },
    { at: 2.5, dur: 2.5, notes: ["E3", "G3", "C4", "D4", "G4"] },
    { at: 5.0, dur: 2.5, notes: ["D3", "F3", "A3", "C4", "E4"] },
    { at: 7.5, dur: 2.55, notes: ["Bb2", "F3", "A3", "D4", "F4"] },
  ];
  for (const chord of chords) {
    addPadChord(padBus.data, chord.notes, chord.at, chord.dur, 0.42);
  }
  const wetPad = mixWetReverb(padBus.data, 0.36, 1.8);

  const bassBus = createBuffer();
  addBass(bassBus.data, "F2", 0, 2.2, 0.3);
  addBass(bassBus.data, "C2", 2.5, 2.2, 0.32);
  addBass(bassBus.data, "D2", 5.0, 2.2, 0.3);
  addBass(bassBus.data, "Bb1", 7.5, 2.2, 0.3);

  const arpBus = createBuffer();
  const arps: readonly (readonly string[])[] = [
    ["F4", "C5", "A4", "G4", "E5", "C5", "A4", "C5"],
    ["E4", "C5", "G4", "D5", "G4", "E5", "D5", "G4"],
    ["D4", "A4", "F4", "C5", "E5", "A4", "F4", "C5"],
    ["D4", "A4", "F4", "Bb4", "D5", "A4", "F4", "C5"],
  ];
  const beat = 0.625;
  const eighth = 0.3125;
  for (let bar = 0; bar < 4; bar += 1) {
    const pat = arps[bar]!;
    for (let step = 0; step < 8; step += 1) {
      const at = bar * 2.5 + step * eighth;
      if (at > 9.45) continue;
      const accent = step === 0 || step === 4 ? 0.11 : 0.08;
      const pan = (step % 2 === 0 ? -1 : 1) * (0.18 + 0.07 * ((step * 3 + bar) % 3));
      addPluck(arpBus.data, pat[step]!, at, 0.55, accent, pan);
    }
  }
  const wetArp = mixWetReverb(arpBus.data, 0.3, 1.5);

  const percBus = createBuffer();
  for (let bar = 0; bar < 4; bar += 1) {
    const barStart = bar * 2.5;
    addBrush(percBus.data, barStart + beat, 0.07, -0.25, rng);
    addBrush(percBus.data, barStart + beat * 3, 0.055, 0.25, rng);
    addBrush(percBus.data, barStart + eighth, 0.022, 0.35, rng);
  }

  const music = createBuffer();
  for (let i = 0; i < TOTAL_FRAMES * 2; i += 1) {
    music.data[i] = wetPad[i]! + bassBus.data[i]! + wetArp[i]! + percBus.data[i]!;
  }

  const sfxBus = createBuffer();
  addAmbience(sfxBus.data, rng);
  let stepIndex = 0;
  for (let t = 0; t < 9.3; t += 0.48) {
    if (t > 0.3) {
      const pan = stepIndex % 2 === 0 ? -0.16 : 0.16;
      addFootstep(sfxBus.data, t, 0.14 + (stepIndex % 3) * 0.008, pan, rng);
    }
    stepIndex += 1;
  }
  addCarWhoosh(sfxBus.data, 0.55, 1.5, 0.075, 0.5, -0.4, rng);
  addCarWhoosh(sfxBus.data, 1.95, 1.4, 0.085, -0.45, 0.45, rng);
  addCarWhoosh(sfxBus.data, 3.95, 1.4, 0.075, 0.4, -0.4, rng);
  addCarWhoosh(sfxBus.data, 5.9, 1.5, 0.08, -0.4, 0.45, rng);
  addCarWhoosh(sfxBus.data, 8.1, 1.4, 0.07, 0.45, -0.35, rng);
  for (let i = 0; i < 4; i += 1) {
    addFlutter(sfxBus.data, 3.18 + i * 0.05, 0.5, 0.045, 0.3 - i * 0.08, rng);
  }
  const wetSfx = mixWetReverb(sfxBus.data, 0.1, 1.0);

  const master = createBuffer();
  for (let i = 0; i < TOTAL_FRAMES * 2; i += 1) {
    master.data[i] = music.data[i]! + wetSfx[i]!;
  }
  applyFade(master.data, 0.35, 9.25);

  const eqed = applyEq(master, [
    { type: "low-cut", frequency: 28, q: 0.707 },
    { type: "peaking", frequency: 300, gainDb: -1.5, q: 1.0 },
    { type: "high-shelf", frequency: 9000, gainDb: 1.6, slope: 1 },
  ]);
  const compressed = compress(eqed, {
    thresholdDb: -17,
    ratio: 1.9,
    attackTime: 0.015,
    releaseTime: 0.2,
    makeupDb: 1.5,
    kneeDb: 8,
  });
  const normalized = normalizeAudio(compressed.buffer, {
    targetLufs: -16,
    maxTruePeakDb: -1.5,
    limit: true,
  });
  return peakLimiter(normalized.buffer, { ceilingDb: -1.2 }).buffer;
}

export default defineAudio({
  duration: DURATION,
  sampleRate: SAMPLE_RATE,
  channels: CHANNELS,
  build: buildSoundtrack,
});
