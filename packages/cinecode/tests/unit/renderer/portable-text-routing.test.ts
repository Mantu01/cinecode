import assert from "node:assert/strict";
import { test } from "node:test";
import { text } from "../../../dist/esm/core/clips/factories.js";
import type { Composition, VisualClip } from "../../../dist/esm/core/types/index.js";
import { getActiveTextRenderer } from "../../../dist/esm/renderer/canvas-init.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";
import { deriveScriptLang, resolveTextLang } from "../../../dist/esm/renderer/text/lang.js";

test("canvas backend initializes portable text renderer", () => {
  assert.equal(getActiveTextRenderer(), "portable");
});

test("deriveScriptLang resolves unambiguous scripts and leaves CJK/Latin undefined", () => {
  assert.equal(deriveScriptLang("नमस्ते दुनिया"), "hi");
  assert.equal(deriveScriptLang("مرحبا بالعالم"), "ar");
  assert.equal(deriveScriptLang("שלום עולם"), "he");
  assert.equal(deriveScriptLang("Hello world"), undefined);
  assert.equal(deriveScriptLang("こんにちは世界"), undefined);
});

test("resolveTextLang honors explicit clip lang, script derivation, composition lang, and default en", () => {
  assert.equal(resolveTextLang("नमस्ते", "mr", "en"), "mr");
  assert.equal(resolveTextLang("नमस्ते", undefined, "fr"), "hi");
  assert.equal(resolveTextLang("こんにちは", undefined, "ja"), "ja");
  assert.equal(resolveTextLang("Hello", undefined, undefined), "en");
});

test("text() clip factory accepts lang and renders deterministically", async () => {
  const clip = text("Hello", 28, { start: 0, duration: 1, lang: "fr", fill: "#ffffff" });
  assert.equal(clip.lang, "fr");

  const comp: Composition = {
    name: "p06-lang-test",
    width: 160,
    height: 90,
    fps: 30,
    duration: 1,
    background: "#10141d",
    lang: "ja",
    audio: {},
    rootTimeline: { tracks: [{ name: "main", kind: "visual", clips: [clip as unknown as VisualClip] }] },
  };

  const a = await renderFrame(comp, 0, 1);
  const b = await renderFrame(comp, 0, 1);
  assert.deepEqual(a.canvas.data(), b.canvas.data());
});
