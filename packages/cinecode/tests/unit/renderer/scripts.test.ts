import assert from "node:assert/strict";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { resolveRenderParameters } from "../../../dist/esm/cli/resolve/precedence.js";
import type { Composition, TextClip, VisualClip } from "../../../dist/esm/core/types/index.js";
import { drawKinetic } from "../../../dist/esm/effects/typography/kinetic.js";
import { drawLetterScatter, layoutLetters } from "../../../dist/esm/effects/typography/letter-scatter.js";
import { drawTypewriter, evaluateTypewriter } from "../../../dist/esm/effects/typography/typewriter.js";
import { pendingDegradations, resetDiagnostics } from "../../../dist/esm/errors/degradations.js";
import { extrudeVectorText } from "../../../dist/esm/text-3d/extruder.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";
import { BUNDLED_FONT_FAMILIES, getBundledFontPath, registerBundledFonts } from "../../../dist/esm/renderer/text/bundled-fonts.js";
import { FontFallbackResolver } from "../../../dist/esm/renderer/text/font-fallback.js";
import { preflightText } from "../../../dist/esm/renderer/text/preflight.js";
import { graphemes, words } from "../../../dist/esm/renderer/text/segment.js";

const WIDTH = 640;
const HEIGHT = 360;

interface ScriptCase {
  readonly id: string;
  readonly text: string;
  readonly lang?: string;
  readonly cursive?: boolean;
  readonly bundledFont?: string;
}

const SCRIPT_CASES: readonly ScriptCase[] = [
  { id: "latin", text: "Hello World", lang: "en", bundledFont: "Cinecode Sans" },
  { id: "devanagari-conjuncts", text: "क्षत्रिय श्रीमान् हिन्दी", lang: "hi", bundledFont: "Cinecode Sans Devanagari" },
  { id: "arabic-rtl", text: "مرحبا بالعالم", lang: "ar", cursive: true, bundledFont: "Cinecode Sans Arabic" },
  { id: "cjk", text: "日本語テスト", lang: "ja" },
  { id: "emoji-zwj", text: "👨‍👩‍👧‍👦🎉", bundledFont: "Cinecode Emoji" },
  { id: "mixed-bidi", text: "Hello مرحبا हिन्दी 2026" },
];

function countLitPixels(data: Uint8Array | Uint8ClampedArray): number {
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i]! > 0x20 || data[i + 1]! > 0x20 || data[i + 2]! > 0x25) count += 1;
  }
  return count;
}

function makeComp(content: string, lang?: string): Composition {
  const clip: TextClip = {
    type: "text",
    name: "script-text",
    content,
    fontFamily: "Cinecode Sans",
    fontSize: 32,
    fill: "#f8fafc",
    lang,
    start: 0,
    duration: 2,
  };
  return {
    name: "scripts-matrix",
    width: WIDTH,
    height: HEIGHT,
    fps: 30,
    duration: 2,
    background: "#0f172a",
    audio: {},
    rootTimeline: { tracks: [{ name: "main", kind: "visual", clips: [clip as unknown as VisualClip] }] },
  };
}

test("bundled fonts register in process and fallback resolves per cluster and script", () => {
  const bundled = registerBundledFonts();
  assert.ok(bundled.length >= 4, "expected at least 4 bundled fonts");
  for (const family of BUNDLED_FONT_FAMILIES) {
    assert.ok(bundled.some((b) => b.family === family), `missing bundled family ${family}`);
  }

  const isolated = new FontFallbackResolver({ useSystemFonts: false });
  assert.equal(isolated.isAvailable("Cinecode Sans"), true);
  assert.equal(isolated.isAvailable("Cinecode Mono"), true);
  const latinFallback = isolated.segment("Hello", { fontFamily: "UnregisteredFamily", fontWeight: "normal", fontStyle: "normal", fontSize: 32 });
  assert.equal(latinFallback[0]?.fontFamily, "Cinecode Sans");

  const withSys = new FontFallbackResolver({ useSystemFonts: true });
  const emojiRuns = withSys.segment("👨‍👩‍👧‍👦", { fontFamily: "Cinecode Sans", fontWeight: "normal", fontStyle: "normal", fontSize: 32 });
  assert.equal(emojiRuns.length, 1, "ZWJ emoji sequence must stay in one font run");
  assert.ok(emojiRuns[0]?.fontFamily && emojiRuns[0].fontFamily.length > 0);

  const hiRuns = withSys.segment("क्षत्रिय", { fontFamily: "Cinecode Sans", fontWeight: "normal", fontStyle: "normal", fontSize: 32, lang: "hi" });
  assert.equal(hiRuns.length, 1);
  assert.ok(hiRuns[0]?.fontFamily && hiRuns[0].fontFamily.length > 0);

  const arRuns = withSys.segment("مرحبا", { fontFamily: "Cinecode Sans", fontWeight: "normal", fontStyle: "normal", fontSize: 32, lang: "ar" });
  assert.equal(arRuns.length, 1);
  assert.ok(arRuns[0]?.fontFamily && arRuns[0].fontFamily.length > 0);
});

test("segmentation helper keeps grapheme clusters and CJK words intact", () => {
  const zwj = graphemes("👨‍👩‍👧‍👦");
  assert.equal(zwj.length, 1);
  const deva = graphemes("हिन्दी", "hi");
  assert.ok(deva.length < "हिन्दी".length, "Devanagari clusters must be fewer than UTF-16 code units");
  const jaWords = words("こんにちは世界", "ja");
  assert.ok(jaWords.length >= 2);
});

for (const sc of SCRIPT_CASES) {
  test(`script matrix 640x360: ${sc.id} plain text, typewriter, kinetic, scatter`, async () => {
    resetDiagnostics();
    const comp = makeComp(sc.text, sc.lang);
    const a = await renderFrame(comp, 0, 1);
    const b = await renderFrame(comp, 0, 1);
    assert.deepEqual(a.canvas.data(), b.canvas.data());
    if (sc.id !== "cjk") {
      assert.ok(countLitPixels(a.canvas.data()) > 0, `expected painted pixels for ${sc.id}`);
    }

    const canvas = createCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext("2d");

    for (const progress of [0.2, 0.6, 1.0]) {
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      const state = drawTypewriter(ctx, sc.text, progress * 2, { x: 40, y: 180, speed: 6, lang: sc.lang, font: `32px "${sc.bundledFont ?? "Cinecode Sans"}"` });
      assert.ok(state.visibleText.length > 0 || progress < 0.2);
      const tw = evaluateTypewriter(sc.text, progress * 2, { speed: 6, lang: sc.lang });
      assert.equal(tw.visibleText, state.visibleText);
    }

    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    const kineticStates = drawKinetic(ctx, sc.text, 0.5, { x: 40, y: 180, fontFamily: sc.bundledFont ?? "Cinecode Sans" });
    assert.ok(kineticStates.length >= 1);

    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    const layout = layoutLetters(ctx, sc.text, { font: `32px "${sc.bundledFont ?? "Cinecode Sans"}"`, lang: sc.lang });
    assert.ok(layout.length >= 1);
    drawLetterScatter(ctx, layout, 0.5, { x: 40, y: 180, font: `32px "${sc.bundledFont ?? "Cinecode Sans"}"` });

    if (sc.cursive) {
      const degradations = pendingDegradations().filter((d) => d.what.includes("cursive"));
      assert.ok(degradations.length >= 1, "cursive script must record word-level fallback degradation");
    }
  });
}

test("3D text produces shaped vector outlines (> 8 vertices) for bundled fonts and fails loudly", async () => {
  for (const [text, fontFamily] of [
    ["Cinecode", "Cinecode Sans"],
    ["Mono", "Cinecode Mono"],
    ["Grotesk", "Space Grotesk"],
    ["JetBrains", "JetBrains Mono"],
  ] as const) {
    const mesh = await extrudeVectorText(text, { fontFamily, fontSize: 64 });
    const vertexCount = mesh.positions.length / 3;
    assert.ok(vertexCount > 24, `expected >24 vertices for "${text}", got ${vertexCount}`);
  }
  for (const [text, fontFamily] of [
    ["क्षत्रिय", "Cinecode Sans Devanagari"],
    ["مرحبا", "Cinecode Sans Arabic"],
    ["👨‍👩‍👧‍👦", "Cinecode Emoji"],
  ] as const) {
    if (getBundledFontPath(fontFamily)) {
      const mesh = await extrudeVectorText(text, { fontFamily, fontSize: 64 });
      assert.ok(mesh.positions.length / 3 > 24);
    } else {
      await assert.rejects(
        () => extrudeVectorText(text, { fontFamily, fontSize: 64 }),
        (err: Error & { code?: string }) => err.code === "CC3011",
      );
    }
  }

  await assert.rejects(
    () => extrudeVectorText("Hello", { fontPath: "/nonexistent/font.ttf" }),
    (err: Error & { code?: string }) => err.code === "CC2001",
  );

  const placeholder = await extrudeVectorText("Hello", { fontPath: "/nonexistent/font.ttf", placeholder: true });
  assert.equal(placeholder.positions.length / 3, 8);
});

test("strict font rule resolves auto by quality and throws CC3011 on unregistered family", () => {
  const project = { root: ".", config: { render: { fonts: "auto" } } as never };
  const finalResolved = resolveRenderParameters({ flags: { quality: "final" }, project });
  assert.equal(finalResolved.parameters.strictFonts.value, true);

  const losslessResolved = resolveRenderParameters({ flags: { quality: "lossless" }, project });
  assert.equal(losslessResolved.parameters.strictFonts.value, true);

  const draftResolved = resolveRenderParameters({ flags: { quality: "draft" }, project });
  assert.equal(draftResolved.parameters.strictFonts.value, false);

  const previewResolved = resolveRenderParameters({ flags: { quality: "preview" }, project });
  assert.equal(previewResolved.parameters.strictFonts.value, false);

  // Bundled font passes strict preflight without throwing
  const okReport = preflightText(makeComp("Hello"), { strictFonts: true });
  assert.equal(okReport.hasProblems, false);

  // Unregistered family throws CC3011 listing available and bundled families
  const badComp = makeComp("Hello");
  (badComp.rootTimeline.tracks[0]!.clips[0] as unknown as { fontFamily: string }).fontFamily = "NoSuchFamilyXYZ";
  assert.throws(
    () => preflightText(badComp, { strictFonts: true }),
    (err: Error & { code?: string }) => err.code === "CC3011" && /Cinecode Sans/.test(err.message),
  );
});
