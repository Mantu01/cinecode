import assert from "node:assert/strict";
import test from "node:test";
import type { AudioBuffer } from "../../../dist/esm/audio/types.js";
import type { TtsEngine } from "../../../dist/esm/tts/engine.js";
import {
  alignBoundariesWithAudioEnvelope,
  analyzeAudioEnvelope,
  buildPhonemeBoundaries,
  buildWordBoundaries,
  sampleLipSyncCurve,
  synthesizeSsml,
  tokenizeGraphemes,
  visemeForWord,
  visemeIndex,
  VISEME_CODES,
} from "../../../dist/esm/tts/index.js";

function makeSpeechLikeBuffer(
  segments: ReadonlyArray<{ readonly durationSeconds: number; readonly amplitude: number; readonly freqHz?: number }>,
  sampleRate = 24000,
): AudioBuffer {
  const counts = segments.map((s) => Math.max(1, Math.round(s.durationSeconds * sampleRate)));
  const total = counts.reduce((a, b) => a + b, 0);
  const data = new Float32Array(total);
  let offset = 0;
  for (let s = 0; s < segments.length; s++) {
    const seg = segments[s]!;
    const count = counts[s]!;
    const freq = seg.freqHz ?? 220;
    for (let i = 0; i < count; i++) {
      data[offset + i] = seg.amplitude * Math.sin((2 * Math.PI * freq * i) / sampleRate);
    }
    offset += count;
  }
  return { sampleRate, channels: 1, length: total, data };
}

test("G2P tokenizes multi-phoneme phrases into Preston Blair visemes without single-letter glitches", () => {
  const tokens = tokenizeGraphemes("Philosophy");
  assert.equal(tokens[0]?.viseme, "FV");
  assert.ok(tokens.some((t) => t.viseme === "O"), "captures vowel O in Philosophy");

  assert.equal(visemeForWord("Whoa"), "O");
  assert.equal(visemeForWord("that"), "AI");
  assert.equal(tokenizeGraphemes("that")[0]?.viseme, "TH");
  assert.ok(VISEME_CODES.includes(visemeForWord("Philosophy") as (typeof VISEME_CODES)[number]));

  const phrase1 = buildPhonemeBoundaries("Philosophy beats pressure!", 0, 2.4, { fps: 24, minDwellFrames: 2 });
  const phrase2 = buildPhonemeBoundaries("Whoa, look at that!", 0, 2.0, { fps: 24, minDwellFrames: 2 });

  assert.ok(phrase1.length >= 4, "multi-phoneme track generated for spoken phrase");
  assert.ok(phrase2.some((c) => c.viseme === "O"));
  assert.ok(phrase2.some((c) => c.viseme === "rest"), "punctuation comma/period yields rest hold");

  const minDwell = 2 / 24 - 1e-6;
  for (const cue of [...phrase1, ...phrase2]) {
    assert.ok(cue.endSeconds - cue.startSeconds >= minDwell, `cue ${cue.text} duration below 2 frames @ 24fps`);
  }
});

test("buildWordBoundaries delegates to G2P multi-phoneme timing", () => {
  const boundaries = buildWordBoundaries("Boom! Look out.", 0.5, 1.5);
  assert.ok(boundaries.length >= 3);
  assert.equal(boundaries[0]?.viseme, "MBP");
  assert.ok(boundaries.some((b) => b.viseme === "rest"));
});

test("audio envelope analyzer locks silence to rest and opens voiced peaks in sync", () => {
  const buf = makeSpeechLikeBuffer([
    { durationSeconds: 0.4, amplitude: 0 },
    { durationSeconds: 0.6, amplitude: 0.5, freqHz: 180 },
    { durationSeconds: 0.4, amplitude: 0 },
  ]);
  const windows = analyzeAudioEnvelope(buf, { fps: 24 });
  assert.ok(windows.length > 10);
  assert.equal(windows[1]?.isSilent, true);
  assert.equal(windows[Math.floor(windows.length / 2)]?.isSilent, false);

  const rawCues = buildPhonemeBoundaries("Ah", 0, 1.4, { fps: 24, minDwellFrames: 2 });
  const explicitCues = [
    { ...rawCues[0]!, text: "a", startSeconds: 0, endSeconds: 0.4, viseme: "AI" as const },
    { ...rawCues[0]!, text: "h", startSeconds: 0.4, endSeconds: 1.0, viseme: "E" as const },
    { ...rawCues[0]!, text: ".", startSeconds: 1.0, endSeconds: 1.4, viseme: "AI" as const },
  ];
  const aligned = alignBoundariesWithAudioEnvelope(explicitCues, buf, { fps: 24, minDwellFrames: 2 });

  assert.equal(sampleLipSyncCurve(aligned, 0.15).viseme, "rest");
  const voiced = sampleLipSyncCurve(aligned, 0.65);
  assert.ok(voiced.openAmount > 0.3);
  assert.equal(voiced.viseme, "AI");
  assert.equal(voiced.index, visemeIndex(voiced.viseme));
  assert.equal(sampleLipSyncCurve(aligned, 1.2).viseme, "rest");
});

test("synthesizeSsml integrates G2P cues, SSML break pauses, and waveform RMS gating", async () => {
  const stubEngine: TtsEngine = {
    name: "stub",
    available: true,
    synthesize: async (text) => {
      const freq = text.includes("Open") ? 190 : 240;
      return makeSpeechLikeBuffer([{ durationSeconds: 0.4, amplitude: 0.45, freqHz: freq }], 24000);
    },
    getVoices: async () => [],
  };

  const result = await synthesizeSsml('<speak>Open<break time="250ms"/>wide</speak>', stubEngine, {
    sampleRate: 24000,
    fps: 24,
  });

  assert.ok(result.boundaries.some((b) => b.viseme === "rest"), "break pause emits rest boundary");
  assert.ok(result.boundaries.some((b) => b.viseme !== "rest"));
  assert.equal(sampleLipSyncCurve(result, 0.5).viseme, "rest");
  assert.ok(sampleLipSyncCurve(result, 0.1).openAmount > 0);
});
