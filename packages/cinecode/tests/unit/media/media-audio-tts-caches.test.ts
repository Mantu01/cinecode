import assert from "node:assert/strict";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { MediaCache } from "../../../dist/esm/media/cache.js";
import { decodeAudioFile } from "../../../dist/esm/audio/decode.js";
import { encodeWavBuffer } from "../../../dist/esm/audio/muxer.js";
import { VoiceCache, createVoiceCache } from "../../../dist/esm/tts/voice-cache.js";

test("MediaCache keys frames by mtime/size/dimensions/pixFmt and persists O(1) LRU byte totals", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-p4-media-lru-"));
  try {
    const src = join(dir, "clip.bin");
    const cacheRoot = join(dir, "cache");
    await writeFile(src, Buffer.from("video-v1"));

    const cache1 = new MediaCache(cacheRoot, 64, 1024 * 1024);
    await cache1.initialize();
    await cache1.setFrame(src, 0, Buffer.alloc(128, 1), { width: 16, height: 16, pixFmt: "rgba" });
    await cache1.setFrame(src, 0, Buffer.alloc(64, 2), { width: 8, height: 8, pixFmt: "rgba" });
    assert.equal(cache1.getStats().frameCount, 2);
    assert.equal(cache1.getStats().frameBytes, 192);

    const hit16 = await cache1.getFrame(src, 0, { width: 16, height: 16, pixFmt: "rgba" });
    const hit8 = await cache1.getFrame(src, 0, { width: 8, height: 8, pixFmt: "rgba" });
    assert.equal(hit16?.length, 128);
    assert.equal(hit8?.length, 64);

    // Reloading Meta JSON preserves frameCount and frameBytes
    const cache2 = new MediaCache(cacheRoot, 64, 1024 * 1024);
    await cache2.initialize();
    assert.equal(cache2.getStats().frameCount, 2);
    assert.equal(cache2.getStats().frameBytes, 192);

    // Mutating source file invalidates variant key cleanly via mtime/size
    await new Promise((r) => setTimeout(r, 20));
    await writeFile(src, Buffer.from("video-v2-longer"));
    assert.equal(await cache2.getFrame(src, 0, { width: 16, height: 16, pixFmt: "rgba" }), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("audio decode cache achieves hits on real file stat and detects source updates", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-p4-audio-cache-"));
  try {
    const wavPath = join(dir, "tone.wav");
    const pcm = new Float32Array([0.25, -0.25, 0.5, -0.5]);
    const wavBuf = encodeWavBuffer(
      { sampleRate: 48000, channels: 2, length: 2, data: pcm },
      16,
    );
    await writeFile(wavPath, wavBuf);

    const cache = new MediaCache(join(dir, "cache"));
    await cache.initialize();

    const samples = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    await cache.setAudioBuffer(wavPath, 48000, 2, {
      buffer: samples,
      duration: 2 / 48000,
      originalSampleRate: 48000,
      originalChannels: 2,
    });

    const decoded = await decodeAudioFile(wavPath, {
      cache,
      targetSampleRate: 48000,
      targetChannels: 2,
    });
    assert.equal(decoded.buffer.sampleRate, 48000);
    assert.equal(decoded.buffer.channels, 2);
    assert.ok(Math.abs(decoded.buffer.data[0]! - 0.25) < 1e-6);
    assert.ok(cache.getStats().hitRate > 0, "warm audio decode must hit MediaCache");

    // Replacing WAV invalidates cached audio buffer automatically
    await new Promise((r) => setTimeout(r, 20));
    await writeFile(wavPath, Buffer.concat([wavBuf, Buffer.from([0, 0, 0, 0])]));
    assert.equal(await cache.getAudioBuffer(wavPath, 48000, 2), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("VoiceCache writes binary buffers under <cacheDir>/tts and sanitizes voiceId", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-p4-tts-"));
  try {
    const vc: VoiceCache = createVoiceCache(join(dir, "proj-cache"));
    const payload = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
    await vc.set("../unsafe/voice:id", payload, 5000);
    const loaded = await vc.get("../unsafe/voice:id");
    assert.ok(loaded);
    assert.equal(Buffer.compare(loaded, payload), 0);

    const st = await vc.status();
    assert.equal(st.count, 1);
    const ttsStats = await stat(join(dir, "proj-cache", "tts"));
    assert.equal(ttsStats.isDirectory(), true);

    await vc.purge();
    assert.equal((await vc.status()).count, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
