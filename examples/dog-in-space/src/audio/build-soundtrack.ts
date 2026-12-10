import { defineAudio } from "cinecode";
import {
  applyEq,
  applyTruePeakLimiter,
  compressAudio,
  normalizeLoudness,
  type AudioBuffer as CineAudioBuffer,
} from "cinecode/audio";
import { random } from "cinecode/random";
import {
  CHANNELS,
  DURATION,
  SAMPLE_RATE,
  TOTAL_FRAMES,
  addBellPluck,
  addHat,
  addKick,
  addPadChord,
  addPuppyYip,
  addRocketWhoosh,
  addSoftBrush,
  addUfoBeamHum,
  addWarmBass,
  mixWetReverb,
} from "./synth-voices.ts";

function createStereoBuffer(): CineAudioBuffer {
  return {
    sampleRate: SAMPLE_RATE,
    channels: CHANNELS,
    length: TOTAL_FRAMES,
    data: new Float32Array(TOTAL_FRAMES * CHANNELS),
  };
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

function buildMusicBed(): CineAudioBuffer {
  const rng = random(202611);
  const padBus = createStereoBuffer();
  const bassBus = createStereoBuffer();
  const arpBus = createStereoBuffer();
  const leadBus = createStereoBuffer();
  const drumBus = createStereoBuffer();

  const chords: readonly (readonly string[])[] = [
    ["C3", "G3", "B3", "E4"],
    ["D3", "A3", "C4", "F#4"],
    ["E3", "B3", "D4", "G4"],
    ["G3", "B3", "D4", "A4"],
    ["F3", "C4", "E4", "A4"],
    ["D3", "A3", "C4", "F4"],
    ["G3", "B3", "D4", "F#4"],
    ["A3", "E4", "G4", "B4"],
    ["F3", "C4", "E4", "G4"],
    ["C3", "G3", "B3", "D4", "E4"],
  ];
  const bassNotes = ["C2", "D2", "E2", "G2", "F2", "D2", "G2", "A2", "F2", "C2"];
  const arpPatterns: readonly (readonly string[])[] = [
    ["C5", "E5", "G5", "B5", "G5", "E5", "C5", "D5"],
    ["D5", "F#5", "A5", "C6", "A5", "F#5", "D5", "E5"],
    ["E5", "G5", "B5", "D6", "B5", "G5", "E5", "G5"],
    ["G5", "B5", "D6", "A5", "G5", "D5", "B5", "D6"],
    ["F5", "A5", "C6", "E6", "C6", "A5", "F5", "A5"],
    ["D5", "F5", "A5", "C6", "A5", "F5", "D5", "A5"],
    ["G5", "B5", "D6", "F#6", "D6", "B5", "G5", "B5"],
    ["A5", "C6", "E6", "G6", "E6", "C6", "A5", "E5"],
    ["F5", "A5", "C6", "G6", "E6", "C6", "A5", "G5"],
    ["C5", "E5", "G5", "B5", "D6", "E6", "G6", "C6"],
  ];

  for (let bar = 0; bar < 10; bar += 1) {
    const barStart = bar * 2.0;
    addPadChord(padBus.data, chords[bar]!, barStart, 1.92, 0.34);

    if (bar < 9) {
      addWarmBass(bassBus.data, bassNotes[bar]!, barStart, 0.85, 0.34);
      addWarmBass(bassBus.data, bassNotes[bar]!, barStart + 1.0, 0.85, 0.3);
    } else {
      addWarmBass(bassBus.data, "C2", barStart, 1.5, 0.32);
    }

    const pat = arpPatterns[bar]!;
    for (let step = 0; step < 8; step += 1) {
      const at = barStart + step * 0.25;
      if (at > 18.9) break;
      const pan = ((step % 4) - 1.5) * 0.35;
      addBellPluck(arpBus.data, pat[step]!, at, 0.34, 0.16, pan);
    }

    if (bar >= 1 && bar <= 8) {
      addKick(drumBus.data, barStart, 0.42);
      addKick(drumBus.data, barStart + 1.0, 0.38);
      addSoftBrush(drumBus.data, barStart + 0.5, 0.24, rng);
      addSoftBrush(drumBus.data, barStart + 1.5, 0.24, rng);
      for (let h = 0; h < 8; h += 1) {
        addHat(drumBus.data, barStart + h * 0.25, h % 2 === 0 ? 0.08 : 0.12, (h % 2 === 0 ? -1 : 1) * 0.35, rng);
      }
    }
  }

  const melody: readonly (readonly [number, string, number])[] = [
    [0.5, "E5", 0.4], [1.0, "G5", 0.4], [1.5, "B5", 0.5], [2.25, "A5", 0.5], [3.0, "F#5", 0.7],
    [4.5, "G5", 0.4], [5.0, "B5", 0.45], [5.5, "D6", 0.55], [6.25, "B5", 0.45], [7.0, "A5", 0.7],
    [8.5, "A5", 0.4], [9.0, "C6", 0.45], [9.5, "E6", 0.55], [10.5, "D6", 0.5], [11.25, "C6", 0.6],
    [12.5, "B5", 0.4], [13.0, "D6", 0.45], [13.5, "F#6", 0.5], [14.5, "E6", 0.6], [15.5, "B5", 0.5],
    [16.25, "C6", 0.45], [16.75, "E6", 0.45], [17.25, "G6", 0.7], [18.0, "E6", 1.1],
  ];
  for (const [at, note, dur] of melody) {
    addBellPluck(leadBus.data, note, at, dur, 0.24, 0.08);
  }

  const wetPads = mixWetReverb(padBus.data, 0.38, 1.8);
  const melodicRaw = new Float32Array(TOTAL_FRAMES * 2);
  for (let i = 0; i < melodicRaw.length; i += 1) {
    melodicRaw[i] = arpBus.data[i]! + leadBus.data[i]!;
  }
  const wetMelodic = mixWetReverb(melodicRaw, 0.28, 1.5);

  const master = createStereoBuffer();
  for (let i = 0; i < TOTAL_FRAMES * 2; i += 1) {
    master.data[i] = wetPads[i]! + bassBus.data[i]! + wetMelodic[i]! + drumBus.data[i]!;
  }
  applyFade(master.data, 0.25, 18.6);

  const eqed = applyEq(master, [
    { type: "low-cut", frequency: 30, q: 0.707 },
    { type: "peaking", frequency: 260, gainDb: -1.8, q: 1.0 },
    { type: "high-shelf", frequency: 9500, gainDb: 1.4, slope: 1 },
  ]);
  const compressed = compressAudio(eqed, {
    thresholdDb: -16,
    ratio: 2.0,
    attackTime: 0.015,
    releaseTime: 0.18,
    makeupDb: 1.2,
    kneeDb: 8,
  });
  return normalizeLoudness(compressed.buffer, {
    targetLufs: -15.4,
    maxTruePeakDb: -2.0,
    limit: true,
  }).buffer;
}

function buildSfxLayer(): CineAudioBuffer {
  const rng = random(202688);
  const sfx = createStereoBuffer();

  addBellPluck(sfx.data, "G6", 0.45, 0.35, 0.16, 0.3);
  addRocketWhoosh(sfx.data, 1.55, 1.1, 0.32, 0.45, rng);
  addPuppyYip(sfx.data, 2.62, 0.34, -0.25, 1.05);
  addPuppyYip(sfx.data, 2.84, 0.3, -0.15, 1.18);

  addBellPluck(sfx.data, "E6", 5.2, 0.4, 0.18, 0.0);
  addBellPluck(sfx.data, "B6", 5.32, 0.45, 0.15, 0.2);
  addRocketWhoosh(sfx.data, 6.75, 0.85, 0.22, -0.35, rng);
  addBellPluck(sfx.data, "D6", 7.05, 0.4, 0.14, -0.4);

  addUfoBeamHum(sfx.data, 10.6, 3.1, 0.18);
  addPuppyYip(sfx.data, 11.45, 0.32, -0.2, 1.12);
  addRocketWhoosh(sfx.data, 13.1, 0.75, 0.2, 0.35, rng);
  addRocketWhoosh(sfx.data, 13.85, 1.25, 0.34, -0.2, rng);

  addPuppyYip(sfx.data, 16.35, 0.36, 0.2, 1.0);
  addPuppyYip(sfx.data, 16.56, 0.34, -0.2, 1.15);
  addBellPluck(sfx.data, "C6", 17.25, 0.55, 0.16, -0.3);
  addBellPluck(sfx.data, "E6", 17.32, 0.55, 0.16, 0.0);
  addBellPluck(sfx.data, "G6", 17.39, 0.6, 0.18, 0.3);

  const reverbed = mixWetReverb(sfx.data, 0.25, 1.3);
  applyFade(reverbed, 0.05, 18.8);
  const buf: CineAudioBuffer = {
    sampleRate: SAMPLE_RATE,
    channels: CHANNELS,
    length: TOTAL_FRAMES,
    data: reverbed,
  };
  return applyTruePeakLimiter(buf, { ceilingDb: -4.2 }).buffer;
}

export function buildCombinedSoundtrack(): CineAudioBuffer {
  const music = buildMusicBed();
  const sfx = buildSfxLayer();
  const combined = createStereoBuffer();
  for (let i = 0; i < TOTAL_FRAMES * 2; i += 1) {
    combined.data[i] = music.data[i]! + sfx.data[i]!;
  }
  return applyTruePeakLimiter(combined, { ceilingDb: -1.4 }).buffer;
}

export { buildMusicBed, buildSfxLayer };

export default defineAudio({
  duration: DURATION,
  sampleRate: SAMPLE_RATE,
  channels: CHANNELS,
  build: buildCombinedSoundtrack,
});
