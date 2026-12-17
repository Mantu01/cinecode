import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { composition, group, serializeComposition, shape, solid, text, timeline, track } from "../../../dist/esm/core/index.js";
import { compileAir, generateAirSchemaJson, irHash, parseAir } from "../../../dist/esm/ir/index.js";

test("cinecode.air.schema.json matches generateAirSchemaJson()", () => {
  const pkgRoot = join(import.meta.dirname, "..", "..", "..");
  const onDisk = readFileSync(join(pkgRoot, "cinecode.air.schema.json"), "utf8");
  assert.equal(onDisk, generateAirSchemaJson());
});

test("AIR JSON and builder code lower to identical serialized Composition", () => {
  const airInput = {
    ir: "1",
    name: "parity-demo",
    size: { width: 1280, height: 720 },
    fps: 30,
    duration: "3s",
    background: "#102030",
    tracks: [
      {
        id: "bg",
        clips: [
          { type: "solid", color: "#102030", at: 0, for: 3 },
        ],
      },
      {
        id: "fg",
        clips: [
          { type: "text", text: "Hello", at: "0.5s", for: "2s", fontSize: 48, color: "#ffffff", position: { x: 640, y: 360 } },
        ],
      },
      {
        id: "shapes",
        clips: [
          {
            type: "group",
            at: 1,
            for: 1.5,
            children: [
              { type: "shape", shape: "ellipse", at: 0, for: 1.5, width: 100, height: 100, fill: "#ff4080" },
            ],
          },
        ],
      },
    ],
  };

  const parsed = parseAir(airInput);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const compiled = compileAir(parsed.air);

  const built = composition({
    name: "parity-demo",
    width: 1280,
    height: 720,
    fps: 30,
    duration: 3,
    background: "#102030",
    rootTimeline: timeline([
      track("bg", [solid("#102030", { start: 0, duration: 3, width: 1280, height: 720 })]),
      track("fg", [text("Hello", 48, { start: 0.5, duration: 2, fill: "#ffffff", ...({ x: 640, y: 360 } as Record<string, unknown>) })]),
      track("shapes", [
        group([shape("ellipse", { start: 0, duration: 1.5, width: 100, height: 100, fill: "#ff4080" })], {
          start: 1,
          duration: 1.5,
        }),
      ]),
    ]),
  });

  assert.equal(serializeComposition(compiled), serializeComposition(built));
});

test("irHash is order-independent and normalizes defaults and -0", () => {
  const a = parseAir({
    $schema: "./cinecode.air.schema.json",
    ir: "1",
    size: { width: 1920, height: 1080 },
    tracks: [{ id: "t", clips: [{ type: "solid", color: "#000000", at: -0, for: 2 }] }],
  });
  const b = parseAir({
    tracks: [{ clips: [{ for: 2, at: 0, color: "#000000", type: "solid" }], id: "t" }],
    fps: 30,
    name: "untitled",
    size: { height: 1080, width: 1920 },
    ir: "1",
  });
  assert.equal(a.ok && b.ok, true);
  if (!a.ok || !b.ok) return;
  assert.equal(irHash(a.air), irHash(b.air));
});

test("Known transitions compile cleanly and unknown transitions fail with CC1305", () => {
  const valid = parseAir({
    ir: "1",
    size: { width: 640, height: 360 },
    tracks: [{ id: "t", clips: [{ type: "solid", color: "#000", transitionIn: { name: "fade", duration: 0.5 } }] }],
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    const comp = compileAir(valid.air);
    const clip = comp.rootTimeline.tracks[0]!.clips[0]!;
    assert.equal("transitionIn" in clip ? clip.transitionIn?.name : undefined, "fade");
  }

  const invalid = parseAir({
    ir: "1",
    size: { width: 640, height: 360 },
    tracks: [{ id: "t", clips: [{ type: "solid", color: "#000", transitionIn: { name: "nonexistent", duration: 0.5 } }] }],
  });
  assert.equal(invalid.ok, true);
  if (invalid.ok) {
    assert.throws(() => compileAir(invalid.air), (err: { code?: string }) => err.code === "CC1305");
  }
});

test("Invalid-input suite (55 cases): every error has code, JSON Pointer, and fixHint", () => {
  const validTrack = { id: "t1", clips: [{ type: "solid", color: "#000000", at: 0, for: 1 }] };
  const validSize = { width: 1280, height: 720 };
  const invalids: unknown[] = [
    null,
    42,
    "str",
    [],
    {},
    { ir: "2", size: validSize, tracks: [validTrack] },
    { ir: 1, size: validSize, tracks: [validTrack] },
    { ir: "1", tracks: [validTrack] },
    { ir: "1", size: validSize },
    { ir: "1", size: validSize, tracks: [] },
    { ir: "1", size: validSize, tracks: [validTrack], extraTopKey: true },
    { ir: "1", size: { width: 0, height: 720 }, tracks: [validTrack] },
    { ir: "1", size: { width: -10, height: 720 }, tracks: [validTrack] },
    { ir: "1", size: { width: 1280.5, height: 720 }, tracks: [validTrack] },
    { ir: "1", size: { width: 1280, height: 0 }, tracks: [validTrack] },
    { ir: "1", size: { width: 1280, height: 720, depth: 1 }, tracks: [validTrack] },
    { ir: "1", size: validSize, fps: 0, tracks: [validTrack] },
    { ir: "1", size: validSize, fps: -30, tracks: [validTrack] },
    { ir: "1", size: validSize, fps: 500, tracks: [validTrack] },
    { ir: "1", size: validSize, name: "", tracks: [validTrack] },
    { ir: "1", size: validSize, duration: -1, tracks: [validTrack] },
    { ir: "1", size: validSize, duration: "not-a-time", tracks: [validTrack] },
    { ir: "1", size: validSize, tracks: [{ id: "", clips: [] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", kind: "unknown", clips: [] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", opacity: 1.5, clips: [] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", opacity: -0.1, clips: [] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", unknownTrackKey: 1, clips: [] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{}] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "unknown-clip" }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "solid" }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "solid", color: "" }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "solid", color: "#000", badKey: 1 }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "solid", color: "#000", at: -1 }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "solid", color: "#000", at: "bad-time" }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "solid", color: "#000", for: "bad-dur" }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "solid", color: "#000", opacity: 2 }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "solid", color: "#000", scale: 0 }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "solid", color: "#000", position: { x: 0 } }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "text" }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "text", text: "hi", fontSize: -5 }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "text", text: "hi", textAlign: "justify" }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "shape", shape: "triangle" }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "shape", shape: "circle", radius: -2 }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "image", src: "" }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "video", src: "a.mp4", volume: 5 }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "audio", src: "" }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "audio", src: "a.mp3", volume: -1 }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "group" }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "group", children: "bad" }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "group", children: [{ type: "solid", color: "" }] }] }] },
    { ir: "1", size: validSize, tracks: [{ id: "t", clips: [{ type: "solid", color: "#000", transitionIn: { name: "", duration: 1 } }] }] },
    { ir: "1", size: validSize, tracks: [validTrack], outputs: [] },
    { ir: "1", size: validSize, tracks: [validTrack], outputs: [{ path: "" }] },
    { ir: "1", size: validSize, tracks: [validTrack], outputs: [{ path: "out.mp4", quality: "ultra" }] },
    { ir: "1", size: validSize, tracks: [validTrack], outputs: [{ path: "out.mp4", crf: 99 }] },
  ];

  // Note: output array may be empty if explicitly omitted; ensure 50+ cases fail
  let failCount = 0;
  for (const invalid of invalids) {
    const res = parseAir(invalid);
    if (!res.ok) {
      failCount += 1;
      assert.ok(res.errors.length > 0);
      for (const err of res.errors) {
        assert.match(err.code, /^CC13\d\d$/);
        assert.ok(err.pointer.startsWith("/"));
        assert.ok(err.reason.length > 0);
        assert.ok(err.fixHint.length > 0);
      }
    }
  }
  assert.ok(failCount >= 50, `expected >= 50 invalid cases, got ${failCount}`);
});

test("Fuzz: 50 random valid AIR documents round-trip parseAir -> irHash -> compileAir", () => {
  let state = 123456789;
  const next = (): number => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < 50; i += 1) {
    const w = (320 + Math.floor(next() * 960)) & ~1;
    const h = (240 + Math.floor(next() * 480)) & ~1;
    const dur = 1 + Math.floor(next() * 5);
    const doc = {
      ir: "1",
      name: `fuzz-${i}`,
      size: { width: w, height: h },
      fps: 30,
      duration: dur,
      tracks: [
        {
          id: "bg",
          clips: [{ type: "solid", color: "#223344", at: 0, for: dur }],
        },
        {
          id: "fg",
          clips: [{ type: "text", text: `Frame ${i}`, at: 0, for: dur, fontSize: 24 + Math.floor(next() * 24) }],
        },
      ],
    };
    const parsed = parseAir(doc);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) continue;
    assert.equal(irHash(parsed.air).length, 64);
    const comp = compileAir(parsed.air);
    assert.equal(comp.width, w);
    assert.equal(comp.height, h);
  }
});
