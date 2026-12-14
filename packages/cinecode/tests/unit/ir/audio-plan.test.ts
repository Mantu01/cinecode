import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LIMITER_LOOKAHEAD_SECONDS } from "../../../dist/esm/audio/mixer-limiter.js";
import { mixAudioTracks } from "../../../dist/esm/audio/mixer.js";
import { prepareAudioTracks } from "../../../dist/esm/audio/prepare.js";
import { compositionConversion } from "../../../dist/esm/core/time/index.js";
import type { AudioClip } from "../../../dist/esm/core/types/index.js";
import { createMediaCache } from "../../../dist/esm/media/cache.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";
import { compileAir, DEFAULT_DECLICK_FADE_SEC, parseAir } from "../../../dist/esm/ir/index.js";

function writeMonoWav(filePath: string, sampleRate: number, samples: Float32Array): void {
  const dataSize = samples.length * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  writeFileSync(filePath, buf);
}

function rmsWindow(data: Float32Array, channels: number, startFrame: number, endFrame: number): number {
  let sum = 0;
  let count = 0;
  for (let f = startFrame; f < endFrame; f += 1) {
    const v = data[f * channels]!;
    sum += v * v;
    count += 1;
  }
  return Math.sqrt(sum / Math.max(1, count));
}

test("Audio clips work on any track, apply offset/trim/declick-fade and auto-trim to container", () => {
  const parsed = parseAir({
    ir: "1",
    size: { width: 320, height: 180 },
    fps: 30,
    duration: "2s",
    tracks: [
      {
        id: "mixed",
        clips: [
          { type: "solid", color: "#111111", at: 0, for: 2 },
          { type: "audio", id: "bgm", src: "bgm.wav", at: "0.5s", for: "5s", offset: "1s", volume: 0.8 },
        ],
      },
    ],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const comp = compileAir(parsed.air);
  const audioTrack = comp.rootTimeline.tracks.find((t) => t.kind === "audio");
  assert.ok(audioTrack, "audio track should be created even when track.kind is omitted");
  const clip = audioTrack.clips[0] as AudioClip;
  assert.equal(clip.start, 0.5);
  assert.equal(clip.duration, 1.5);
  assert.equal(clip.trimStart, 1);
  assert.equal(clip.fadeIn, DEFAULT_DECLICK_FADE_SEC);
  assert.equal(clip.fadeOut, DEFAULT_DECLICK_FADE_SEC);
});

test("Audio planning: offset, trim, fade, and measured ducking under speech", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-audio-plan-"));
  try {
    const sampleRate = 48000;
    const totalSamples = sampleRate * 3;
    const bedSamples = new Float32Array(totalSamples);
    const speechSamples = new Float32Array(totalSamples);
    for (let i = 0; i < totalSamples; i += 1) {
      bedSamples[i] = 0.2 * Math.sin((2 * Math.PI * 220 * i) / sampleRate);
      if (i >= sampleRate * 1.0 && i < sampleRate * 2.0) {
        speechSamples[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
      }
    }
    const bedPath = join(dir, "bed.wav");
    const speechPath = join(dir, "speech.wav");
    writeMonoWav(bedPath, sampleRate, bedSamples);
    writeMonoWav(speechPath, sampleRate, speechSamples);

    const parsed = parseAir({
      ir: "1",
      size: { width: 320, height: 180 },
      fps: 30,
      duration: "3s",
      tracks: [
        { id: "v", clips: [{ type: "solid", color: "#000", at: 0, for: 3 }] },
        { id: "speech", kind: "audio", clips: [{ type: "audio", id: "speech", src: speechPath, at: 0, for: 3, fade: 0 }] },
        {
          id: "bed",
          kind: "audio",
          clips: [{ type: "audio", id: "bed", src: bedPath, at: 0, for: 3, offset: 0.25, fade: 0.02, duck: { source: "speech", by: 12 } }],
        },
      ],
    });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const comp = compileAir(parsed.air);
    const cache = createMediaCache(join(dir, "cache"));
    const conversion = compositionConversion(comp);

    const bedBuf = { sampleRate, channels: 1, length: totalSamples, data: bedSamples };
    const speechBuf = { sampleRate, channels: 1, length: totalSamples, data: speechSamples };
    const bufBySrc = new Map([
      [bedPath, bedBuf],
      [speechPath, speechBuf],
    ]);

    const audioTracks = [];
    for (const tr of comp.rootTimeline.tracks) {
      if (tr.kind !== "audio") continue;
      const clipsWithBuffers = tr.clips.map((c) =>
        c.type === "audio" && bufBySrc.has(c.src) ? ({ ...c, buffer: bufBySrc.get(c.src) } as AudioClip) : c,
      );
      const prepared = await prepareAudioTracks(clipsWithBuffers, {
        cache,
        sampleRate,
        channels: 1,
        duration: 3,
        conversion,
        trackNames: ["speech", "bed"],
      });
      audioTracks.push(...prepared);
    }

    const bedOnly = audioTracks.filter((t) => t.name === "bed");
    const speechOnly = audioTracks.filter((t) => t.name === "speech");
    assert.equal(bedOnly[0]!.startSample, 0);

    const duckedMix = mixAudioTracks([...bedOnly, ...speechOnly], {
      sampleRate,
      channels: 1,
      masterVolume: 1,
      duration: 3,
      sidechains: comp.audio.sidechains,
    });
    const speechMix = mixAudioTracks(speechOnly, { sampleRate, channels: 1, masterVolume: 1, duration: 3 });

    // Subtract speech from duckedMix in [1.2s, 1.8s) to measure ducked bed RMS vs unducked [0.2s, 0.8s)
    const bedResidual = new Float32Array(duckedMix.buffer.data.length);
    for (let i = 0; i < bedResidual.length; i += 1) {
      bedResidual[i] = duckedMix.buffer.data[i]! - speechMix.buffer.data[i]!;
    }
    const rmsUnducked = rmsWindow(bedResidual, 1, Math.round(0.2 * sampleRate), Math.round(0.8 * sampleRate));
    const rmsDucked = rmsWindow(bedResidual, 1, Math.round(1.2 * sampleRate), Math.round(1.8 * sampleRate));
    const reductionDb = 20 * Math.log10(rmsUnducked / Math.max(1e-6, rmsDucked));
    assert.ok(reductionDb > 6, `expected ducking reduction > 6 dB, got ${reductionDb.toFixed(2)} dB`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("A/V sync: click track aligns sample-accurately with video flash", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-av-sync-"));
  try {
    const sampleRate = 48000;
    const clickSamples = new Float32Array(sampleRate);
    clickSamples[0] = 0.9;
    const clickPath = join(dir, "click.wav");
    writeMonoWav(clickPath, sampleRate, clickSamples);

    const parsed = parseAir({
      ir: "1",
      size: { width: 32, height: 32 },
      fps: 30,
      duration: "2s",
      background: "#000000",
      tracks: [
        { id: "flash", clips: [{ type: "solid", color: "#ffffff", at: "1s", for: "0.2s" }] },
        { id: "click", kind: "audio", clips: [{ type: "audio", id: "click", src: clickPath, at: "1s", for: "0.5s", fade: 0 }] },
      ],
    });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const comp = compileAir(parsed.air);

    const beforeFlash = await renderFrame(comp, 29, 0.5);
    const beforeR = beforeFlash.canvas.getContext("2d").getImageData(16, 16, 1, 1).data[0];
    const atFlash = await renderFrame(comp, 30, 0.5);
    const atR = atFlash.canvas.getContext("2d").getImageData(16, 16, 1, 1).data[0];
    assert.equal(beforeR, 0);
    assert.equal(atR, 255);

    const cache = createMediaCache(join(dir, "cache"));
    const conversion = compositionConversion(comp);
    const audioTrack = comp.rootTimeline.tracks.find((t) => t.kind === "audio")!;
    const clickBuf = { sampleRate, channels: 1, length: clickSamples.length, data: clickSamples };
    const prepared = await prepareAudioTracks(
      audioTrack.clips.map((c) => ({ ...c, buffer: clickBuf } as AudioClip)),
      {
        cache,
        sampleRate,
        channels: 1,
        duration: 2,
        conversion,
        trackNames: ["click"],
      },
    );
    assert.equal(prepared[0]!.startSample, sampleRate);
    const mixed = mixAudioTracks(prepared, { sampleRate, channels: 1, masterVolume: 1, duration: 2 });
    let peakIdx = 0;
    let peakVal = 0;
    for (let i = 0; i < mixed.buffer.data.length; i += 1) {
      const v = Math.abs(mixed.buffer.data[i]!);
      if (v > peakVal) {
        peakVal = v;
        peakIdx = i;
      }
    }
    const lookaheadSamples = Math.round(sampleRate * LIMITER_LOOKAHEAD_SECONDS);
    assert.ok(
      Math.abs(peakIdx - (sampleRate + lookaheadSamples)) <= 1,
      `expected click peak at sample ${sampleRate + lookaheadSamples}, got ${peakIdx}`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
