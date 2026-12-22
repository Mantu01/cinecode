import assert from "node:assert/strict";
import test from "node:test";
import {
  audioVariation,
  createLoopPoints,
  declick,
  findZeroCrossing,
  pitchShift,
  placeEvent,
  resampleSinc,
  scheduleEvents,
  timeStretch,
} from "../../../dist/esm/audio/dsp-utils.js";
import type { AudioBuffer } from "../../../dist/esm/audio/types.js";

function makeSine(freq: number, seconds: number, sampleRate = 8000): AudioBuffer {
  const length = Math.round(seconds * sampleRate);
  const data = new Float32Array(length);
  for (let i = 0; i < length; i += 1) data[i] = Math.sin((2 * Math.PI * freq * i) / sampleRate);
  return { sampleRate, channels: 1, length, data };
}

test("scheduleEvents and placeEvent land with 0-sample error and reject invalid times", () => {
  const sr = 48000;
  const scheduled = scheduleEvents([
    { id: "b", time: 0.5 },
    { id: "a", time: 0.125 },
  ], sr);
  assert.equal(scheduled[0]!.id, "a");
  assert.equal(scheduled[0]!.sample, 6000);
  assert.equal(scheduled[1]!.sample, 24000);
  assert.throws(
    () => scheduleEvents([{ id: "bad", time: -1 }], sr),
    (err: unknown) => (err as { code?: string }).code === "CC3106",
  );

  const target: AudioBuffer = { sampleRate: 1000, channels: 1, length: 500, data: new Float32Array(500) };
  const click: AudioBuffer = { sampleRate: 1000, channels: 1, length: 1, data: new Float32Array([0.8]) };
  const idx = placeEvent(target, click, 0.123, 0.5);
  assert.equal(idx, 123);
  assert.ok(Math.abs(target.data[123]! - 0.4) < 1e-6);
});

test("resampleSinc, timeStretch, and pitchShift are deterministic and preserve invariants", () => {
  const tone = makeSine(440, 0.25, 8000);
  const resampled = resampleSinc(tone, 16000);
  assert.equal(resampled.sampleRate, 16000);
  assert.equal(resampled.length, tone.length * 2);

  const stretched = timeStretch(tone, 0.5);
  assert.ok(Math.abs(stretched.length - tone.length * 2) <= 2);

  const shifted = pitchShift(tone, 12);
  assert.equal(shifted.length, tone.length);
  assert.deepEqual(shifted.data, pitchShift(tone, 12).data);
});

test("audioVariation, zero-crossing loop points, and declick", () => {
  const v1 = audioVariation(7, ["a", "b", "c"], { cents: 20, db: 3, ms: 10 });
  const v2 = audioVariation(7, ["a", "b", "c"], { cents: 20, db: 3, ms: 10 });
  assert.deepEqual(v1, v2);
  assert.ok(v1.cents >= -20 && v1.cents <= 20);
  assert.ok(v1.offsetSec >= -0.01 && v1.offsetSec <= 0.01);

  const tone = makeSine(200, 0.2, 8000);
  const zc = findZeroCrossing(tone, 120);
  assert.ok(tone.data[zc - 1]! <= 0 && tone.data[zc]! >= 0);
  const loop = createLoopPoints(tone, 0.02, 0.15, 200);
  assert.ok(loop.endSample > loop.startSample);
  assert.equal(loop.rootPitchHz, 200);

  const spiked: AudioBuffer = { sampleRate: 8000, channels: 1, length: 10, data: new Float32Array([0, 0, 0, 0.95, 0, 0, 0, 0, 0, 0]) };
  const clean = declick(spiked, 0.5);
  assert.ok(Math.abs(clean.data[3]!) < 1e-6);
});
