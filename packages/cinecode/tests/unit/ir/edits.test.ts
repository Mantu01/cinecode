import assert from "node:assert/strict";
import test from "node:test";
import { mixAudioTracks } from "../../../dist/esm/audio/mixer.js";
import { prepareAudioTracks } from "../../../dist/esm/audio/prepare.js";
import { audio, clip, compose, track } from "../../../dist/esm/authoring/index.js";
import { compositionConversion } from "../../../dist/esm/core/time/index.js";
import type { AudioClip, VideoClip } from "../../../dist/esm/core/types/index.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";

test("trim, split, remove (ripple), speed (whole & range), and overlay rewrite cleanly", () => {
  const trimmed = compileAir(compose({ name: "trim", fps: 30 }, [clip("a.mp4").trim("1s", "4s")]));
  const tv = trimmed.rootTimeline.tracks[0]!.clips[0] as VideoClip;
  assert.equal(tv.trimStart, 1);
  assert.equal(tv.trimEnd, 4);
  assert.equal(tv.duration, 3);
  assert.equal(trimmed.duration, 3);

  const split = compileAir(compose({ name: "split", fps: 30 }, [clip("a.mp4").for(6).split(2)]));
  const sClips = split.rootTimeline.tracks[0]!.clips as readonly VideoClip[];
  assert.equal(sClips.length, 2);
  assert.equal(sClips[0]!.start, 0);
  assert.equal(sClips[0]!.duration, 2);
  assert.equal(sClips[0]!.trimStart, 0);
  assert.equal(sClips[0]!.trimEnd, 2);
  assert.equal(sClips[1]!.start, 2);
  assert.equal(sClips[1]!.duration, 4);
  assert.equal(sClips[1]!.trimStart, 2);

  // Remove [1s, 3s) from a 5s clip -> [0, 1s) + [3s, 5s) rippled to [0, 1s) + [1s, 3s) = 3s total
  const removed = compileAir(compose({ name: "remove", fps: 30 }, [clip("a.mp4").for(5).remove(1, 3)]));
  const rClips = removed.rootTimeline.tracks[0]!.clips as readonly VideoClip[];
  assert.equal(rClips.length, 2);
  assert.equal(rClips[0]!.start, 0);
  assert.equal(rClips[0]!.duration, 1);
  assert.equal(rClips[1]!.start, 1);
  assert.equal(rClips[1]!.duration, 2);
  assert.equal(rClips[1]!.trimStart, 3);
  assert.equal(removed.duration, 3);

  // Speed 2x on range [1s, 3s) of a 4s clip -> 1s + 1s (2x) + 1s = 3s total
  const sped = compileAir(compose({ name: "speed", fps: 30 }, [clip("a.mp4").for(4).speed(2, { from: 1, to: 3 })]));
  const spClips = sped.rootTimeline.tracks[0]!.clips as readonly VideoClip[];
  assert.equal(spClips.length, 3);
  assert.equal(spClips[1]!.duration, 1);
  assert.equal(spClips[1]!.speed, 2);
  assert.equal(sped.duration, 3);

  // Overlay creates an extra track above while keeping main audio unless replaceAudio is true
  const overlaid = compileAir(
    compose({ name: "overlay", fps: 30 }, [
      track("main", [clip("a.mp4").for(5).overlay("b.mp4", { at: 1, for: 2, track: "broll" })]),
    ]),
  );
  assert.equal(overlaid.rootTimeline.tracks.length, 2);
  const ovTrack = overlaid.rootTimeline.tracks[1]!;
  assert.equal(ovTrack.name, "broll");
  assert.equal((ovTrack.clips[0] as VideoClip).start, 1);
  assert.equal((ovTrack.clips[0] as VideoClip).duration, 2);
  assert.equal((ovTrack.clips[0] as VideoClip).volume, 0);
});

test("Invalid edit ranges fail loudly with CC1305", () => {
  assert.throws(
    () => compileAir(compose({}, [clip("a.mp4").for(3).trim(2, 1)])),
    (e: { code?: string }) => e.code === "CC1305",
  );
  assert.throws(
    () => compileAir(compose({}, [clip("a.mp4").for(3).split(5)])),
    (e: { code?: string }) => e.code === "CC1305",
  );
  assert.throws(
    () => compileAir(compose({}, [clip("a.mp4").for(3).remove(1, 4)])),
    (e: { code?: string }) => e.code === "CC1305",
  );
});

test("Audio stays sample-accurate after trim and remove", async () => {
  const sampleRate = 48000;
  const source = new Float32Array(sampleRate * 4);
  // Click at t = 2.5s in source
  source[Math.round(sampleRate * 2.5)] = 0.8;
  const buf = { sampleRate, channels: 1, length: source.length, data: source };

  // Remove [0.5s, 2.0s) from 4s audio -> click at 2.5s moves to 2.5 - 1.5 = 1.0s!
  const doc = compose({ name: "av-edit", fps: 30 }, [
    track("a", [audio("click.wav", { id: "click" }).for(4).fade(0).remove(0.5, 2.0)], { kind: "audio" }),
  ]);
  const comp = compileAir(doc);
  const audioTrack = comp.rootTimeline.tracks[0]!;
  const prepared = await prepareAudioTracks(
    audioTrack.clips.map((c) => ({ ...c, buffer: buf } as AudioClip)),
    {
      cache: {} as never,
      sampleRate,
      channels: 1,
      duration: 2.5,
      conversion: compositionConversion(comp),
      trackNames: ["a"],
    },
  );
  const mixed = mixAudioTracks(prepared, { sampleRate, channels: 1, masterVolume: 1, duration: 2.5 });
  let peakIdx = 0;
  let peakVal = 0;
  for (let i = 0; i < mixed.buffer.data.length; i += 1) {
    const v = Math.abs(mixed.buffer.data[i]!);
    if (v > peakVal) {
      peakVal = v;
      peakIdx = i;
    }
  }
  // 48 samples = 1ms limiter lookahead
  assert.ok(Math.abs(peakIdx - (sampleRate * 1.0 + 48)) <= 1, `expected click at ${sampleRate + 48}, got ${peakIdx}`);
});
