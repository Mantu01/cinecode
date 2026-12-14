import assert from "node:assert/strict";
import test from "node:test";
import { encodeWavBuffer } from "../../../dist/esm/audio/muxer.js";
import { applyLoudnessSetting } from "../../../dist/esm/audio/loudness-normalize.js";
import { measureIntegratedLoudness } from "../../../dist/esm/audio/loudness.js";
import { mixAudioTracks } from "../../../dist/esm/audio/mixer.js";
import { LIMITER_CEILING } from "../../../dist/esm/audio/mixer-limiter.js";
import type { AudioBuffer } from "../../../dist/esm/audio/types.js";
import { createSystemTtsEngine, resolveSystemTtsCommand } from "../../../dist/esm/tts/system.js";

function sineBuffer(seconds: number, amplitude: number, sampleRate = 48000): AudioBuffer {
  const length = Math.round(seconds * sampleRate);
  const data = new Float32Array(length * 2);
  for (let i = 0; i < length; i += 1) {
    const v = Math.sin((2 * Math.PI * 1000 * i) / sampleRate) * amplitude;
    data[i * 2] = v;
    data[i * 2 + 1] = v;
  }
  return { sampleRate, channels: 2, length, data };
}

test("16-bit PCM applies deterministic TPDF dither while 24-bit and 32-bit remain untouched", () => {
  const buf = sineBuffer(0.25, 0.0005);
  const wav16a = encodeWavBuffer(buf, 16, { dither: true, ditherSeed: 7 });
  const wav16b = encodeWavBuffer(buf, 16, { dither: true, ditherSeed: 7 });
  const wav16NoDither = encodeWavBuffer(buf, 16, { dither: false });

  assert.equal(Buffer.compare(wav16a, wav16b), 0);
  assert.notEqual(Buffer.compare(wav16a, wav16NoDither), 0);

  // Measure noise floor difference on near-silent signal: dithered 16-bit stays around -90 dBFS
  let diffSq = 0;
  const samples = (wav16a.length - 44) / 2;
  for (let i = 0; i < samples; i += 1) {
    const sDither = wav16a.readInt16LE(44 + i * 2) / 32768;
    const sRaw = wav16NoDither.readInt16LE(44 + i * 2) / 32768;
    const d = sDither - sRaw;
    diffSq += d * d;
  }
  const rmsDb = 10 * Math.log10(diffSq / samples + 1e-18);
  assert.ok(rmsDb < -80 && rmsDb > -105, `expected 16-bit TPDF noise floor ~-90 dBFS, got ${rmsDb.toFixed(1)} dBFS`);

  // 24-bit and 32-bit are identical with dither on vs off
  assert.equal(
    Buffer.compare(encodeWavBuffer(buf, 24, { dither: true }), encodeWavBuffer(buf, 24, { dither: false })),
    0,
  );
  assert.equal(
    Buffer.compare(encodeWavBuffer(buf, 32, { dither: true }), encodeWavBuffer(buf, 32, { dither: false })),
    0,
  );
});

test("loudness presets hit targets within 0.5 LU and off leaves signal unchanged", () => {
  const buf = sineBuffer(1, 0.25);
  assert.equal(applyLoudnessSetting(buf, "off"), null);

  const web = applyLoudnessSetting(buf, "web");
  assert.ok(web);
  const webLufs = measureIntegratedLoudness(web.buffer);
  assert.ok(Math.abs(webLufs - (-14)) <= 0.5, `web preset expected ~-14 LUFS, got ${webLufs}`);

  const broadcast = applyLoudnessSetting(buf, "broadcast");
  assert.ok(broadcast);
  const bcLufs = measureIntegratedLoudness(broadcast.buffer);
  assert.ok(Math.abs(bcLufs - (-23)) <= 0.5, `broadcast preset expected ~-23 LUFS, got ${bcLufs}`);

  const custom = applyLoudnessSetting(buf, { targetLufs: -18, maxTruePeakDb: -1 });
  assert.ok(custom);
  const customLufs = measureIntegratedLoudness(custom.buffer);
  assert.ok(Math.abs(customLufs - (-18)) <= 0.5, `custom preset expected ~-18 LUFS, got ${customLufs}`);
});

test("true-peak limiter caps deliberately hot content at LIMITER_CEILING", () => {
  const hot = sineBuffer(0.5, 2.5);
  const res = mixAudioTracks(
    [{ id: "hot", name: "hot", buffer: hot, startSample: 0, endSample: hot.length, volume: 1, pan: 0, muted: false }],
    { sampleRate: 48000, channels: 2, masterVolume: 1, duration: 0.5 },
  );
  assert.ok(res.report.peakBeforeLimit > 1.5);
  assert.ok(res.report.peakAfterLimit <= LIMITER_CEILING + 1e-6);
});

test("system TTS resolves per-OS commands and fails with CC5401 + fixHint when unavailable", async () => {
  assert.equal(resolveSystemTtsCommand("win32")?.command, "powershell");
  assert.equal(resolveSystemTtsCommand("darwin")?.command, "say");
  assert.equal(resolveSystemTtsCommand("linux")?.command, "espeak");
  assert.equal(resolveSystemTtsCommand("freebsd" as never), null);

  const missingEngine = createSystemTtsEngine("freebsd" as never);
  assert.equal(missingEngine.available, false);
  let caught: { code?: string; fixHint?: string } | null = null;
  try {
    await missingEngine.synthesize("Hello", {});
  } catch (err) {
    caught = err as { code?: string; fixHint?: string };
  }
  assert.equal(caught?.code, "CC5401");
  assert.ok(typeof caught?.fixHint === "string" && caught.fixHint.length > 0);
});
