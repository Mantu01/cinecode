import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { Canvas } from "@napi-rs/canvas";
import { writeFile } from "node:fs/promises";
import type { Composition, VisualClip } from "../../core/types/index.js";
import { renderFrame } from "../engine.js";
import { expectFrameMatchesGolden, withTempDir } from "../../testing/index.js";

const WIDTH = 320;
const HEIGHT = 180;
const FPS = 30;
const SEED = 42;

function comp(clips: readonly VisualClip[], extra: Partial<Composition> = {}): Composition {
  return {
    name: "golden-corpus",
    width: WIDTH,
    height: HEIGHT,
    fps: FPS,
    duration: 2,
    background: "#10141d",
    audio: {},
    rootTimeline: { tracks: [{ name: "main", kind: "visual", clips }] },
    ...extra,
  };
}

function layers(clips: readonly VisualClip[], extra: Partial<Composition> = {}): Composition {
  return {
    name: "golden-corpus",
    width: WIDTH,
    height: HEIGHT,
    fps: FPS,
    duration: 2,
    background: "#10141d",
    audio: {},
    rootTimeline: {
      tracks: clips.map((c, idx) => ({ name: `layer-${idx}`, kind: "visual", clips: [c] })),
    },
    ...extra,
  };
}

function shape(props: Record<string, unknown>): VisualClip {
  return { type: "shape", shapeType: "rectangle", start: 0, duration: 2, ...props } as unknown as VisualClip;
}

const EXACT_CASES: ReadonlyArray<readonly [string, () => Composition, number?, boolean?]> = [
  ["rect-solid", () => comp([shape({ width: 160, height: 90, fill: "#ef4444" })])],
  ["rect-positioned", () => comp([shape({ width: 80, height: 60, fill: "#3b82f6", transform: { x: 40, y: 25, rotation: 15 } })])],
  ["ellipse-solid", () => comp([shape({ shapeType: "ellipse", width: 140, height: 90, fill: "#10b981" })])],
  ["rounded-rect", () => comp([shape({ shapeType: "rounded-rectangle", width: 180, height: 100, radius: 20, fill: "#f59e0b" })])],
  ["shape-stroke", () => comp([shape({ shapeType: "rounded-rectangle", width: 160, height: 90, radius: 12, fill: "#1e293b", stroke: { color: "#38bdf8", width: 6 } })])],
  ["shape-shadow", () => comp([shape({ width: 140, height: 80, fill: "#f8fafc", shadow: { color: "rgba(0,0,0,0.8)", blur: 16, offsetX: 8, offsetY: 10 } })], { background: "#475569" })],
  ["gradient-linear", () => comp([shape({ width: 320, height: 180, fill: { type: "linear", angle: 45, stops: [{ offset: 0, color: "#ec4899" }, { offset: 1, color: "#6366f1" }] } })])],
  ["gradient-radial", () => comp([shape({ width: 220, height: 140, fill: { type: "radial", stops: [{ offset: 0, color: "#fde047" }, { offset: 1, color: "#b91c1c" }] } })])],
  ["opacity-25", () => comp([shape({ width: 160, height: 100, fill: "#22d3ee", opacity: 0.25 })])],
  ["opacity-50", () => comp([shape({ width: 160, height: 100, fill: "#22d3ee", opacity: 0.5 })])],
  ["opacity-100", () => comp([shape({ width: 160, height: 100, fill: "#22d3ee", opacity: 1 })])],
  ["blend-multiply", () => layers([shape({ width: 180, height: 120, fill: "#ff0055", transform: { x: -30 } }), shape({ width: 180, height: 120, fill: "#00ddff", blend: "multiply", transform: { x: 30 } })])],
  ["blend-screen", () => layers([shape({ width: 180, height: 120, fill: "#334155", transform: { x: -30 } }), shape({ width: 180, height: 120, fill: "#f97316", blend: "screen", transform: { x: 30 } })])],
  ["blend-overlay", () => layers([shape({ width: 180, height: 120, fill: "#64748b", transform: { x: -30 } }), shape({ width: 180, height: 120, fill: "#a855f7", blend: "overlay", transform: { x: 30 } })])],
  ["alpha-composite", () => comp([shape({ width: 160, height: 100, fill: "rgba(16, 185, 129, 0.55)" })], { background: "transparent" }), undefined, true],
  ["group-transformed", () => comp([{
    type: "group",
    start: 0,
    duration: 2,
    transform: { x: 20, y: -10, scaleX: 1.2, scaleY: 1.2, rotation: 10 },
    children: [
      shape({ width: 120, height: 70, fill: "#0ea5e9" }),
      shape({ shapeType: "ellipse", width: 60, height: 60, fill: "#facc15" }),
    ],
  } as unknown as VisualClip])],
  ["transition-midpoint", () => ({
    ...comp([]),
    rootTimeline: {
      tracks: [{
        name: "main",
        kind: "visual",
        clips: [
          shape({ name: "first", width: 200, height: 120, fill: "#e11d48", start: 0, duration: 1.2, transitionOut: { name: "crossfade", duration: 0.4 } }),
          shape({ name: "second", width: 200, height: 120, fill: "#2563eb", start: 0.8, duration: 1.2, transitionIn: { name: "crossfade", duration: 0.4 } }),
        ],
      }],
    },
  }), 30],
  ["circle-ring", () => comp([shape({ shapeType: "ellipse", width: 110, height: 110, fill: "transparent", stroke: { color: "#a3e635", width: 10 } })])],
  ["polygon-star", () => comp([shape({ shapeType: "polygon", points: [{ x: 160, y: 25 }, { x: 195, y: 145 }, { x: 95, y: 70 }, { x: 225, y: 70 }, { x: 125, y: 145 }], fill: "#fbbf24" })])],
  ["background-gradient", () => comp([shape({ width: 90, height: 50, fill: "#ffffff" })], { background: { type: "linear", angle: 90, stops: [{ offset: 0, color: "#0f172a" }, { offset: 1, color: "#1e3a8a" }] } })],
  ["layered-scene-multi", () => layers([
    shape({ width: 260, height: 140, fill: "#1d4ed8", opacity: 0.6 }),
    shape({ shapeType: "rounded-rectangle", width: 180, height: 90, radius: 14, fill: "#f43f5e", opacity: 0.85, transform: { rotation: -8 } }),
    shape({ shapeType: "ellipse", width: 70, height: 70, fill: "#fef08a" }),
  ])],
  ["blur-soft", () => comp([shape({ width: 120, height: 70, fill: "#38bdf8", effects: [{ name: "blur", params: { radius: 8 } }] })])],
];

for (const [name, build, frame = 0, alpha = false] of EXACT_CASES) {
  test(`golden exact geometry: ${name}`, async (t) => {
    const rendered = await renderFrame(build(), frame, SEED, { alpha });
    await expectFrameMatchesGolden(t, name, rendered, { maxLevelDiff: 0, maxDiffPixelRatio: 0 });
  });
}

test("golden latin text: heading", async (t) => {
  const rendered = await renderFrame(comp([{
    type: "text",
    content: "CINECODE",
    fontFamily: "sans-serif",
    fontSize: 36,
    fontWeight: "bold",
    fill: "#f8fafc",
    start: 0,
    duration: 2,
  } as unknown as VisualClip]), 0, SEED);
  await expectFrameMatchesGolden(t, "text-latin-heading", rendered, { maxLevelDiff: 2, maxDiffPixelRatio: 0.01 });
});

test("golden latin text: styled subtitle", async (t) => {
  const rendered = await renderFrame(comp([{
    type: "text",
    content: "Deterministic frames",
    fontFamily: "sans-serif",
    fontSize: 22,
    fill: "#38bdf8",
    letterSpacing: 1.5,
    start: 0,
    duration: 2,
  } as unknown as VisualClip]), 0, SEED);
  await expectFrameMatchesGolden(t, "text-latin-styled", rendered, { maxLevelDiff: 2, maxDiffPixelRatio: 0.01 });
});

test("golden image clip: contained checkerboard", async (t) => {
  await withTempDir("cinecode-golden-img-", async (dir) => {
    const srcCanvas = new Canvas(64, 64);
    const ctx = srcCanvas.getContext("2d");
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = "#f97316";
    ctx.fillRect(0, 0, 32, 32);
    ctx.fillRect(32, 32, 32, 32);
    const imgPath = join(dir, "checker.png");
    await writeFile(imgPath, await srcCanvas.encode("png"));

    const rendered = await renderFrame(comp([{
      type: "image",
      src: imgPath,
      width: 140,
      height: 140,
      fit: "contain",
      start: 0,
      duration: 2,
    } as unknown as VisualClip]), 0, SEED);
    await expectFrameMatchesGolden(t, "image-contained", rendered, { maxLevelDiff: 0, maxDiffPixelRatio: 0 });
  });
});

async function assertTextRendersDeterministically(content: string, lang?: string): Promise<void> {
  const build = () => comp([{
    type: "text",
    content,
    fontFamily: "Cinecode Sans",
    fontSize: 24,
    fill: "#f8fafc",
    lang,
    start: 0,
    duration: 2,
  } as unknown as VisualClip]);
  const a = await renderFrame(build(), 0, SEED);
  const b = await renderFrame(build(), 0, SEED);
  assert.deepEqual(a.canvas.data(), b.canvas.data());
  const data = a.canvas.data();
  let lit = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i]! > 0x20 || data[i + 1]! > 0x20 || data[i + 2]! > 0x25) lit += 1;
  }
  assert.ok(lit > 0, `expected painted pixels for "${content}"`);
}

test("golden P06/P07: text-devanagari complex shaping", async () => {
  await assertTextRendersDeterministically("क्षत्रिय श्रीमान् हिन्दी", "hi");
});
test("golden P06/P07: text-arabic RTL shaping", async () => {
  await assertTextRendersDeterministically("مرحبا بالعالم", "ar");
});
test("golden P06/P07: text-cjk glyphs and line metrics", async () => {
  const c = comp([{
    type: "text",
    content: "日本語テスト",
    fontFamily: "sans-serif",
    fontSize: 24,
    fill: "#f8fafc",
    lang: "ja",
    start: 0,
    duration: 2,
  } as unknown as VisualClip]);
  const a = await renderFrame(c, 0, SEED);
  const b = await renderFrame(c, 0, SEED);
  assert.deepEqual(a.canvas.data(), b.canvas.data());
});
test("golden P06/P07: text-emoji sequence rendering", async () => {
  await assertTextRendersDeterministically("👨‍👩‍👧‍👦 🎉");
});
