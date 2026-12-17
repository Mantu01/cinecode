import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createConversion } from "../../../dist/esm/core/time/index.js";
import { mixTracks } from "../../../dist/esm/audio/mixer.js";
import { prepareTracks } from "../../../dist/esm/audio/prepare.js";
import type { AudioBuffer } from "../../../dist/esm/audio/types.js";
import { resolveSystemTtsCommand } from "../../../dist/esm/tts/system.js";
import { synthesizeTts } from "../../../dist/esm/tts/engine.js";
import { createVoiceCache } from "../../../dist/esm/tts/voice-cache.js";

function tone(seconds: number, sampleRate = 1000, amp = 0.5): AudioBuffer {
  const length = Math.round(seconds * sampleRate);
  const data = new Float32Array(length);
  for (let i = 0; i < length; i += 1) data[i] = Math.sin((2 * Math.PI * 10 * i) / sampleRate) * amp;
  return { sampleRate, channels: 1, length, data };
}

test("streaming prepareAudioTracks + 4096-sample mixer match materialized samples for 60s loops", async () => {
  const tracks = await prepareTracks(
    [
      {
        type: "sound",
        name: "bed",
        buffer: tone(1, 48000, 0.5),
        duration: 60,
        loop: true,
        reverse: true,
        speed: 1.5,
        fadeIn: 0.25,
        fadeOut: 0.25,
      } as never,
      {
        type: "sound",
        name: "spatial",
        buffer: tone(1, 48000, 0.4),
        duration: 2,
        position3d: { x: 1.5, y: 0, z: 2.0 },
      } as never,
    ],
    {
      cache: {} as never,
      sampleRate: 48000,
      channels: 2,
      duration: 60,
      conversion: createConversion(30),
      trackNames: ["bed", "spatial"],
    },
  );

  assert.ok(tracks[0]!.blockSource, "prepared track must attach streaming blockSource");
  assert.ok(tracks[1]!.blockSource);
  assert.equal(tracks[0]!.blockSource!.hasSignal(), true);
  assert.equal(tracks[0]!.blockSource!.hasFiniteSamples(), true);

  // Verify blockSource streaming evaluation matches lazy materialized buffer sample-for-sample
  const scratch = new Float32Array(4096);
  tracks[0]!.blockSource!.readBlock(0, 4096, scratch);
  const full = tracks[0]!.buffer;
  assert.equal(full.length, 60 * 48000);
  for (let i = 0; i < 4096; i += 1) {
    assert.ok(Math.abs(scratch[i]! - full.data[i]!) < 1e-6);
  }

  const mix = mixTracks(tracks, {
    sampleRate: 48000,
    channels: 2,
    masterVolume: 1,
    duration: 60,
    blockSize: 4096,
  });
  assert.ok(mix.report.allocation.scratchBytes < mix.report.allocation.outputBytes / 100);
  assert.equal(mix.report.silent, false);

  // Late-starting >30s streaming track (silent in block 0, audible at t=40s) uses blockSource.hasSignal()
  const lateTracks = await prepareTracks(
    [{ type: "sound", name: "late", buffer: tone(1, 48000, 0.5), start: 40, duration: 2 } as never],
    { cache: {} as never, sampleRate: 48000, channels: 2, duration: 60, conversion: createConversion(30), trackNames: ["late"] },
  );
  const lateMix = mixTracks(lateTracks, { sampleRate: 48000, channels: 2, masterVolume: 1, duration: 60, blockSize: 4096 });
  assert.equal(lateMix.report.silent, false, "late >30s track with signal must not be reported silent");
  assert.ok(lateMix.peakLevel > 0);
});

test("Windows TTS encodes arbitrary quotes, newlines, variables and unicode cleanly", () => {
  const spec = resolveSystemTtsCommand("win32");
  assert.ok(spec);
  assert.equal(spec.command, "powershell");
  const args = spec.buildArgs("Hello 'world' \"$PATH\";\nनमस्ते", "C:\\tmp\\out file's.wav", { speed: 1.2 });
  assert.equal(args.includes("-EncodedCommand"), true);
  const decoded = Buffer.from(args[args.indexOf("-EncodedCommand") + 1]!, "base64").toString("utf16le");
  assert.ok(decoded.includes("FromBase64String"));
  assert.equal(decoded.includes("Hello 'world'"), false);
});

test("synthesizeTts reads cached binary floats from <cacheDir>/tts", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-tts-cache-"));
  try {
    const cacheDir = join(dir, "cache");
    const vc = createVoiceCache(cacheDir);
    const key = "system||1|0|en-US|cached phrase";
    const f32 = Float32Array.from([0.1, -0.2, 0.3, -0.4]);
    await vc.set(key, Buffer.from(f32.buffer));
    const buf = await synthesizeTts({ type: "tts", text: "cached phrase", start: 0, duration: 1 } as never, { cacheDir });
    assert.equal(buf.length, 4);
    assert.ok(Math.abs(buf.data[1]! - -0.2) < 1e-6);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
