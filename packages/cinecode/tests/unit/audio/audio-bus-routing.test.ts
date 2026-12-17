import assert from "node:assert/strict";
import test from "node:test";
import { compose, track, audio } from "../../../dist/esm/authoring/index.js";
import { audioTrack, composition, folderTrack, timeline } from "../../../dist/esm/core/index.js";
import { createConversion } from "../../../dist/esm/core/time/index.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";
import { resolveAudioTrackContext } from "../../../dist/esm/audio/bus-mixer.js";
import { mixTracks } from "../../../dist/esm/audio/mixer.js";
import { prepareTracks } from "../../../dist/esm/audio/prepare.js";
import type { AudioBuffer, AudioTrackState } from "../../../dist/esm/audio/types.js";

function constBuffer(valueL: number, valueR: number, sampleRate = 4800, seconds = 1): AudioBuffer {
  const length = Math.round(sampleRate * seconds);
  const data = new Float32Array(length * 2);
  for (let i = 0; i < length; i++) {
    data[i * 2] = valueL;
    data[i * 2 + 1] = valueR;
  }
  return { sampleRate, channels: 2, length, data };
}

function sineBuffer(freq: number, amp = 0.5, sampleRate = 4800, seconds = 1): AudioBuffer {
  const length = Math.round(sampleRate * seconds);
  const data = new Float32Array(length * 2);
  for (let i = 0; i < length; i++) {
    const s = Math.sin((2 * Math.PI * freq * i) / sampleRate) * amp;
    data[i * 2] = s;
    data[i * 2 + 1] = s;
  }
  return { sampleRate, channels: 2, length, data };
}

function makeTrack(id: string, buffer: AudioBuffer, extra: Partial<AudioTrackState> = {}): AudioTrackState {
  return {
    id,
    buffer,
    startSample: 0,
    endSample: buffer.length,
    volume: 1,
    pan: 0,
    muted: false,
    ...extra,
  };
}

test("hierarchical audio buses route bottom-up with gain, pan, solo/mute, and stateful EQ/compressor across block sizes", () => {
  const sr = 4800;
  const sfxTrack = makeTrack("sfx-1", constBuffer(0.4, 0.4, sr, 0.5), { busId: "sfx" });
  const bgmTrack = makeTrack("bgm-1", constBuffer(0.2, 0.2, sr, 0.5), { busId: "master" });

  // Hierarchy: sfx (gain 0.5, pan -1) -> stems (gain 0.5) -> master
  const routed = mixTracks([sfxTrack, bgmTrack], {
    sampleRate: sr,
    channels: 2,
    masterVolume: 1,
    duration: 0.5,
    buses: [
      { id: "stems", parentBusId: "master", gain: 0.5 },
      { id: "sfx", parentBusId: "stems", gain: 0.5, pan: -1 },
    ],
  });
  // Account for 1ms lookahead delay in createBlockLimiter (round(4800 * 0.001) = 5 frames)
  // and unity center pan (1) in mixTrackBlock for stereo tracks
  const delay = Math.round(sr * 0.001);
  const cPan = 1;
  // sfx L = (0.4 * cPan) * 0.5 (sfx) * 0.5 (stems) + (0.2 * cPan) = 0.30 * cPan; R = 0 (panned left) + 0.2 * cPan
  const idx = (delay + 10) * 2;
  assert.ok(Math.abs(routed.buffer.data[idx]! - 0.3 * cPan) < 1e-4, `expected L=${0.3 * cPan}, got ${routed.buffer.data[idx]}`);
  assert.ok(Math.abs(routed.buffer.data[idx + 1]! - 0.2 * cPan) < 1e-4, `expected R=${0.2 * cPan}, got ${routed.buffer.data[idx + 1]}`);

  // Unity center pan check: stereo track with pan=0 preserves L=0.5, R=0.5
  const unity = mixTracks([makeTrack("unity", constBuffer(0.5, 0.5, sr, 0.2), { pan: 0 })], {
    sampleRate: sr, channels: 2, masterVolume: 1, duration: 0.2,
  });
  assert.ok(Math.abs(unity.buffer.data[idx]! - 0.5) < 1e-4);
  assert.ok(Math.abs(unity.buffer.data[idx + 1]! - 0.5) < 1e-4);

  // Soloing bus "sfx" mutes unsoloed "bgm-1" on master
  const soloMix = mixTracks([sfxTrack, bgmTrack], {
    sampleRate: sr,
    channels: 2,
    masterVolume: 1,
    duration: 0.5,
    buses: [
      { id: "stems", parentBusId: "master", gain: 1 },
      { id: "sfx", parentBusId: "stems", gain: 0.5, solo: true },
    ],
  });
  assert.ok(Math.abs(soloMix.buffer.data[idx]! - 0.2 * cPan) < 1e-4, `expected solo L=${0.2 * cPan}, got ${soloMix.buffer.data[idx]}`);

  // Muting parent bus "stems" silences child bus "sfx"
  const mutedMix = mixTracks([sfxTrack, bgmTrack], {
    sampleRate: sr,
    channels: 2,
    masterVolume: 1,
    duration: 0.5,
    buses: [
      { id: "stems", parentBusId: "master", mute: true },
      { id: "sfx", parentBusId: "stems" },
    ],
  });
  assert.ok(Math.abs(mutedMix.buffer.data[idx]! - 0.2 * cPan) < 1e-4, `expected muted parent child silenced -> ${0.2 * cPan}, got ${mutedMix.buffer.data[idx]}`);

  // Stateful EQ + Compressor determinism across narrow vs wide blockSize
  const tone = makeTrack("tone", sineBuffer(200, 0.8, sr, 0.5), { busId: "fx" });
  const fxBuses = [
    {
      id: "fx",
      effects: [
        { type: "eq", bands: [{ type: "low-cut", frequency: 400, q: 0.7 }] },
        { type: "compressor", thresholdDb: -12, ratio: 4, attackTime: 0.01, releaseTime: 0.1 },
      ],
    },
  ];
  const narrow = mixTracks([tone], { sampleRate: sr, channels: 2, masterVolume: 1, duration: 0.5, blockSize: 64, buses: fxBuses });
  const wide = mixTracks([tone], { sampleRate: sr, channels: 2, masterVolume: 1, duration: 0.5, blockSize: 4096, buses: fxBuses });
  for (let i = 0; i < narrow.buffer.data.length; i++) {
    assert.ok(Math.abs(narrow.buffer.data[i]! - wide.buffer.data[i]!) < 1e-6, `blockSize mismatch at sample ${i}`);
  }
});

test("folder track mute/solo/busId propagate to audio tracks and timeRemap remaps audio deterministically", async () => {
  const comp = composition({
    name: "audio-folder-prop",
    width: 32,
    height: 32,
    fps: 10,
    duration: 1,
    rootTimeline: timeline([
      folderTrack("dialogue-folder", { muted: true, busId: "dx" }),
      audioTrack("dx-1", [], { parentTrackId: "dialogue-folder" }),
      audioTrack("dx-solo", [], { solo: true }),
    ]),
  });

  const resolvedChild = resolveAudioTrackContext(comp, comp.rootTimeline.tracks[1]!);
  assert.equal(resolvedChild.muted, true);
  assert.equal(resolvedChild.busId, "dx");
  const resolvedSolo = resolveAudioTrackContext(comp, comp.rootTimeline.tracks[2]!);
  assert.equal(resolvedSolo.solo, true);
  assert.equal(resolvedSolo.busId, "master");

  // Audio clip timeRemap test (ramp 0.8s -> 0.2s over 1s clip duration)
  const sr = 1000;
  const len = 1000;
  const rampData = new Float32Array(len);
  for (let i = 0; i < len; i++) rampData[i] = i / 1000;
  const rampBuf: AudioBuffer = { sampleRate: sr, channels: 1, length: len, data: rampData };

  const prepared = await prepareTracks(
    [{
      type: "audio",
      src: "memory",
      buffer: rampBuf,
      start: 0,
      duration: 1,
      timeRemap: [[0, 0.8], [1, 0.2]],
      busId: "vo",
    } as never],
    {
      cache: {} as never,
      sampleRate: sr,
      channels: 1,
      duration: 1,
      conversion: createConversion(30),
      trackNames: ["main"],
    },
  );
  assert.equal(prepared[0]?.busId, "vo");
  const mixed = mixTracks(prepared, {
    sampleRate: sr,
    channels: 1,
    masterVolume: 1,
    duration: 1,
    buses: [{ id: "vo", gain: 0.5 }],
  });
  // At t=0s (accounting for 1-sample lookahead at sr=1000) -> source=0.8s -> ~0.4; at t=0.5s -> source=0.5s -> 0.25
  const d = Math.round(sr * 0.001);
  assert.ok(Math.abs(mixed.buffer.data[d]! - 0.4) < 0.02, `expected t=0 remapped ~0.4, got ${mixed.buffer.data[d]}`);
  assert.ok(Math.abs(mixed.buffer.data[500 + d]! - 0.25) < 0.02, `expected t=0.5s remapped ~0.25, got ${mixed.buffer.data[500 + d]}`);

  // AIR lowering preserves audio buses & busId
  const air = compose(
    {
      name: "air-bus",
      size: [32, 32],
      fps: 30,
      duration: 1,
      audio: { buses: [{ id: "bgm", gain: 0.7 }] },
    },
    [
      track("bgm", [audio("memory.wav", { busId: "bgm" }).for(1)], { kind: "audio", busId: "bgm" }),
    ],
  );
  const compiled = compileAir(air);
  assert.equal(compiled.audio.buses?.[0]?.id, "bgm");
  assert.equal((compiled.rootTimeline.tracks[0] as { busId?: string }).busId, "bgm");
});
