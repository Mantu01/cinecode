import assert from "node:assert/strict";
import test from "node:test";
import { computeReadingTimeSeconds, countReadableWords, parseAir, resolveTimePass } from "../../../dist/esm/ir/index.js";

test("Sequence boundary rounding has zero drift over 10,000 children at 29.97 and 30 fps", () => {
  for (const fps of [30, 29.97]) {
    const children = Array.from({ length: 10000 }, (_, i) => ({
      type: "solid" as const,
      id: `c-${i}`,
      color: "#000000",
      for: 0.1,
    }));
    const parsed = parseAir({
      ir: "1",
      size: "720p",
      fps,
      tracks: [{ id: "seq-track", clips: [{ type: "sequence", children }] }],
    });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const resolved = resolveTimePass(parsed.air);
    const seq = resolved.tracks[0]!.clips[0]!;
    if (!("children" in seq)) throw new Error("expected container");
    const last = seq.children[seq.children.length - 1]!;
    if (last.type === "transition") throw new Error("unexpected transition");
    const endSec = (last.at as number) + (last.for as number);
    assert.ok(Math.abs(endSec - 1000) < 0.05, `fps ${fps}: endSec ${endSec} drifted from 1000s`);
  }
});

test("Parallel, stagger, markers, after, during, and cycle/missing errors", () => {
  const parsed = parseAir({
    ir: "1",
    size: "720p",
    fps: 30,
    markers: { introEnd: "2s" },
    tracks: [
      {
        id: "t1",
        clips: [
          {
            type: "parallel",
            stagger: "0.5s",
            children: [
              { type: "solid", id: "a", color: "#111", for: 1 },
              { type: "solid", id: "b", color: "#222", for: 2 },
            ],
          },
          { type: "solid", id: "c", color: "#333", after: "introEnd", for: 1.5 },
          { type: "solid", id: "d", color: "#444", during: ["a", "b"] },
        ],
      },
    ],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const res = resolveTimePass(parsed.air);
  const c = res.tracks[0]!.clips[1]!;
  const d = res.tracks[0]!.clips[2]!;
  if (c.type === "transition" || d.type === "transition") throw new Error("unexpected transition");
  assert.equal(c.at, 2);
  assert.equal(c.for, 1.5);
  assert.equal(d.at, 0);
  assert.equal(d.for, 2.5);

  const cycle = parseAir({
    ir: "1",
    size: "720p",
    tracks: [
      {
        id: "t1",
        clips: [
          { type: "solid", id: "x", color: "#000", after: "y", for: 1 },
          { type: "solid", id: "y", color: "#000", after: "x", for: 1 },
        ],
      },
    ],
  });
  assert.equal(cycle.ok, true);
  if (cycle.ok) {
    assert.throws(() => resolveTimePass(cycle.air), (e: { code?: string }) => e.code === "CC1305");
  }

  const missing = parseAir({
    ir: "1",
    size: "720p",
    tracks: [{ id: "t1", clips: [{ type: "solid", color: "#000", after: "nope", for: 1 }] }],
  });
  assert.equal(missing.ok, true);
  if (missing.ok) {
    assert.throws(() => resolveTimePass(missing.air), (e: { code?: string }) => e.code === "CC1305");
  }
});

test("Media duration checks: trim allowed, overflow errors unless loop or hold", () => {
  const base = parseAir({
    ir: "1",
    size: "720p",
    tracks: [{ id: "t1", clips: [{ type: "video", src: "clip.mp4", for: 10 }] }],
  });
  assert.equal(base.ok, true);
  if (!base.ok) return;

  assert.throws(
    () => resolveTimePass(base.air, { mediaDuration: () => 5 }),
    (e: { code?: string; fixHint?: string }) => e.code === "CC1305" && /loop: true/.test(e.fixHint ?? ""),
  );

  const withLoop = parseAir({
    ir: "1",
    size: "720p",
    tracks: [{ id: "t1", clips: [{ type: "video", src: "clip.mp4", for: 10, loop: true }] }],
  });
  assert.equal(withLoop.ok, true);
  if (withLoop.ok) {
    const out = resolveTimePass(withLoop.air, { mediaDuration: () => 5 });
    assert.equal(out.tracks[0]!.clips[0]!.for, 10);
  }
});

test("Reading time uses Intl.Segmenter word counts across Latin, Devanagari, Arabic, CJK", () => {
  const samples = [
    { text: "Hello world from Cinecode time resolver", lang: "en", minWords: 6 },
    { text: "नमस्ते दुनिया यह एक परीक्षण वाक्य है", lang: "hi", minWords: 5 },
    { text: "مرحبا بالعالم هذا اختبار للغة العربية", lang: "ar", minWords: 5 },
    { text: "你好世界这是一个测试句子", lang: "zh", minWords: 4 },
  ];
  for (const s of samples) {
    const words = countReadableWords(s.text, s.lang);
    assert.ok(words >= s.minWords, `${s.lang} words=${words} < ${s.minWords}`);
    const sec = computeReadingTimeSeconds(s.text, { lang: s.lang, readingWpm: 180, minTextDuration: 1.5 });
    assert.ok(sec >= 1.5);
  }
});
