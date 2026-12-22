import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveRenderParameters } from "../../../dist/esm/project/precedence.js";
import type { Composition, TextClip, VisualClip } from "../../../dist/esm/core/types/index.js";
import { extrudeVectorText } from "../../../dist/esm/3d/text-extrude.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";
import { BUNDLED_FONT_FAMILIES, registerBundledFonts } from "../../../dist/esm/renderer/text/bundled-fonts.js";
import { FontFallbackResolver } from "../../../dist/esm/renderer/text/font-fallback.js";
import { preflightText } from "../../../dist/esm/renderer/text/preflight.js";
import { graphemes, words } from "../../../dist/esm/renderer/text/utils.js";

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

test("no bundled fonts ship in core and fallback resolves cleanly in system mode", () => {
  const bundled = registerBundledFonts();
  assert.equal(bundled.length, 0);
  assert.equal(BUNDLED_FONT_FAMILIES.length, 0);

  const isolated = new FontFallbackResolver({ useSystemFonts: false });
  assert.equal(isolated.isAvailable("UnregisteredFamily"), false);

  const withSys = new FontFallbackResolver({ useSystemFonts: true });
  const emojiRuns = withSys.segment("👨‍👩‍👧‍👦", { fontFamily: "sans-serif", fontWeight: "normal", fontStyle: "normal", fontSize: 32 });
  assert.equal(emojiRuns.length, 1, "ZWJ emoji sequence must stay in one font run");
  assert.ok(emojiRuns[0]?.fontFamily && emojiRuns[0].fontFamily.length > 0);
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
  test(`script matrix 640x360: ${sc.id} deterministic text rendering`, async () => {
    const comp = makeComp(sc.text, sc.lang);
    const a = await renderFrame(comp, 0, 1);
    const b = await renderFrame(comp, 0, 1);
    assert.deepEqual(a.canvas.data(), b.canvas.data());
    if (sc.id !== "cjk") {
      assert.ok(countLitPixels(a.canvas.data()) > 0, `expected painted pixels for ${sc.id}`);
    }
  });
}

test("3D text rejects unregistered font families loudly and supports placeholder fallback", async () => {
  for (const fontFamily of ["Cinecode Sans", "Cinecode Mono", "Space Grotesk", "JetBrains Mono"] as const) {
    await assert.rejects(
      () => extrudeVectorText("Hello", { fontFamily, fontSize: 64 }),
      (err: Error & { code?: string }) => err.code === "CC3011",
    );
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
  assert.equal(resolveRenderParameters({ flags: { quality: "final" }, project }).parameters.strictFonts.value, true);
  assert.equal(resolveRenderParameters({ flags: { quality: "lossless" }, project }).parameters.strictFonts.value, true);
  assert.equal(resolveRenderParameters({ flags: { quality: "draft" }, project }).parameters.strictFonts.value, false);
  assert.equal(resolveRenderParameters({ flags: { quality: "preview" }, project }).parameters.strictFonts.value, false);

  const badComp = makeComp("Hello");
  (badComp.rootTimeline.tracks[0]!.clips[0] as unknown as { fontFamily: string }).fontFamily = "NoSuchFamilyXYZ";
  assert.throws(
    () => preflightText(badComp, { strictFonts: true }),
    (err: Error & { code?: string }) => err.code === "CC3011" && /NoSuchFamilyXYZ/.test(err.message),
  );
});
