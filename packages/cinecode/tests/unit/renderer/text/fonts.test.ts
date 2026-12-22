import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { Canvas } from "@napi-rs/canvas";
import type { FontEntry } from "../../../../dist/esm/core/types/index.js";
import {
  BUNDLED_FONT_FAMILIES,
  bundledFonts,
  registerBundledFonts,
} from "../../../../dist/esm/renderer/text/bundled-fonts.js";
import { FontFallbackResolver } from "../../../../dist/esm/renderer/text/font-fallback.js";
import { describeRegisteredFonts, registerProjectFonts } from "../../../../dist/esm/renderer/text/fonts.js";
import { layoutTextLetters, measureTextWidth } from "../../../../dist/esm/renderer/text/utils.js";

const SYSTEM_FONT = [
  "C:\\Windows\\Fonts\\arial.ttf",
  "C:\\Windows\\Fonts\\calibri.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
  "/System/Library/Fonts/Supplemental/Arial.ttf",
].find((p) => existsSync(p));

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const mediaDir = "media";
const family = "Cinecode Test Font";
const source = "TestFont.ttf";
const fontSrc = `${mediaDir}/${source}`;
const STYLE = { fontFamily: "Arial", fontWeight: "normal", fontStyle: "normal", fontSize: 48 };

function withTempFontProject(fn: (root: string, entries: FontEntry[]) => void | Promise<void>): Promise<void> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "cinecode-font-proj-")));
  mkdirSync(join(root, mediaDir), { recursive: true });
  if (SYSTEM_FONT) copyFileSync(SYSTEM_FONT, join(root, mediaDir, source));
  return Promise.resolve(fn(root, [{ family, src: fontSrc }])).finally(() => rmSync(root, { recursive: true, force: true }));
}

function widthFor(fontFamily: string): number {
  const ctx = new Canvas(8, 8).getContext("2d");
  ctx.font = `16px "${fontFamily}"`;
  return ctx.measureText("Hello World").width;
}

test("a configured font file changes measured glyph metrics", async (t) => {
  if (!SYSTEM_FONT) { t.skip("no system TTF available"); return; }
  await withTempFontProject((root, entries) => {
    const result = registerProjectFonts(entries, { projectRoot: root, mediaDir });
    assert.deepEqual(result.errors, []);
    assert.equal(result.fonts[0]?.kind, "file");
    const custom = widthFor(family);
    const fallback = widthFor("Cinecode Missing Family");
    assert.ok(Number.isFinite(custom) && custom > 0);
    assert.notEqual(custom, fallback);
    assert.ok(describeRegisteredFonts().families.includes(family));
  });
});

test("missing font files fail with family and path", () => {
  const result = registerProjectFonts(
    [{ family: "Missing Font", src: "missing-font.ttf" }],
    { projectRoot, mediaDir },
  );
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0]?.code, "CC2001");
  assert.equal(result.errors[0]?.family, "Missing Font");
  assert.match(result.errors[0]?.path ?? "", /missing-font\.ttf$/);
});

test("web font formats are rejected clearly", () => {
  const result = registerProjectFonts(
    [{ family: "Web Font", src: "web-font.woff2" }],
    { projectRoot, mediaDir },
  );
  assert.equal(result.errors[0]?.code, "CC1003");
  assert.match(result.errors[0]?.message ?? "", /unsupported web format/);
});

test("fonts must live inside the media root", (t) => {
  if (!SYSTEM_FONT) { t.skip("no system TTF available"); return; }
  const root = mkdtempSync(resolve(tmpdir(), "cinecode-font-outside-"));
  try {
    mkdirSync(resolve(root, "media"), { recursive: true });
    copyFileSync(SYSTEM_FONT, resolve(root, "outside.ttf"));
    const result = registerProjectFonts([{ family: "Outside Font", src: "outside.ttf" }], {
      projectRoot: root,
      mediaDir: "media",
    });
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0]?.message ?? "", /media root/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("duplicate families resolve deterministically to the first configured face", async (t) => {
  if (!SYSTEM_FONT) { t.skip("no system TTF available"); return; }
  await withTempFontProject((root) => {
    copyFileSync(SYSTEM_FONT, join(root, mediaDir, "Alt.ttf"));
    const result = registerProjectFonts(
      [
        { family: "Duplicate Font", src: `${mediaDir}/${source}` },
        { family: "Duplicate Font", src: `${mediaDir}/Alt.ttf` },
      ],
      { projectRoot: root, mediaDir },
    );
    assert.equal(result.fonts.length, 1);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0]?.message ?? "", /first configured face/);
  });
});

test("a worker process registers the same configured font", async (t) => {
  if (!SYSTEM_FONT) { t.skip("no system TTF available"); return; }
  await withTempFontProject(async (root, entries) => {
    registerProjectFonts(entries, { projectRoot: root, mediaDir });
    const local = widthFor(family);
    const result = await new Promise<{
      errors: number;
      width: number;
      registered: { count: number; families: string[] };
    }>((resolvePromise, reject) => {
      const worker = new Worker(new URL("../../../helpers/workers/font-worker.ts", import.meta.url), {
        workerData: { fonts: entries, projectRoot: root, mediaDir, family },
      });
      worker.once("message", (message) => {
        void worker.terminate();
        resolvePromise(message);
      });
      worker.once("error", reject);
    });
    assert.equal(result.errors, 0);
    assert.equal(result.width, local);
    assert.ok(result.registered.families.includes(family));
  });
});

test("core ships zero bundled fonts", () => {
  assert.equal(registerBundledFonts().length, 0);
  assert.equal(BUNDLED_FONT_FAMILIES.length, 0);
  assert.equal(bundledFonts().length, 0);
});

test("FontFallbackResolver defaults to deterministic mode (useSystemFonts: false) and discovers project font dirs", (t) => {
  if (!SYSTEM_FONT) { t.skip("no system TTF available"); return; }
  const deterministic = new FontFallbackResolver({ useSystemFonts: false });
  assert.equal(deterministic.isAvailable("Space Grotesk"), false);
  assert.equal(deterministic.isAvailable("Times New Roman"), false);

  const root = realpathSync(mkdtempSync(join(tmpdir(), "cinecode-fonts-dir-")));
  try {
    mkdirSync(join(root, "media", "fonts"), { recursive: true });
    mkdirSync(join(root, ".cinecode", "fonts"), { recursive: true });
    copyFileSync(SYSTEM_FONT, join(root, "media", "fonts", "MediaDisplay.ttf"));
    copyFileSync(SYSTEM_FONT, join(root, ".cinecode", "fonts", "DotBrandMono.ttf"));

    const res = registerProjectFonts([], { projectRoot: root, mediaDir: "media" });
    assert.deepEqual(res.errors, []);
    const families = res.fonts.map((f) => f.family);
    assert.ok(families.includes("MediaDisplay"));
    assert.ok(families.includes("DotBrandMono"));

    const after = new FontFallbackResolver({ useSystemFonts: false });
    assert.equal(after.isAvailable("MediaDisplay"), true);
    assert.equal(after.isAvailable("DotBrandMono"), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("empty text measures to zero width", () => {
  assert.equal(measureTextWidth("", STYLE), 0);
});

test("wider fonts produce wider text", () => {
  const narrow = measureTextWidth("HELLO", { ...STYLE, fontSize: 24 });
  const wide = measureTextWidth("HELLO", { ...STYLE, fontSize: 96 });
  assert.ok(wide > narrow * 1.9, `expected ~2x scaling, got ${narrow} -> ${wide}`);
});

test("letter spacing accumulates between characters only", () => {
  const plain = measureTextWidth("ABC", STYLE);
  const spaced = measureTextWidth("ABC", { ...STYLE, letterSpacing: 10 });
  assert.ok(Math.abs(spaced - (plain + 20)) < 1e-6, `expected +20 for 2 gaps, got ${spaced - plain}`);
});

test("layout positions letters left to right with exact advances", () => {
  const layout = layoutTextLetters("ABC", { ...STYLE, letterSpacing: 4 });
  assert.equal(layout.letters.length, 3);
  const first = layout.letters[0];
  assert.ok(first);
  assert.equal(first.x, 0);
  for (let i = 1; i < layout.letters.length; i += 1) {
    const prev = layout.letters[i - 1];
    const cur = layout.letters[i];
    assert.ok(prev && cur);
    assert.ok(Math.abs(cur.x - (prev.x + prev.width + 4)) < 1e-6, `gap mismatch at index ${i}`);
  }
  const last = layout.letters[2];
  assert.ok(last);
  assert.ok(Math.abs(layout.totalWidth - (last.x + last.width)) < 1e-6);
});

test("letter centers sit at the midpoint of each advance", () => {
  const layout = layoutTextLetters("AB", STYLE);
  for (const letter of layout.letters) {
    assert.ok(Math.abs(letter.center - (letter.x + letter.width / 2)) < 1e-6);
  }
});

test("layout letters match per-character width measurement", () => {
  const style = { ...STYLE, letterSpacing: 3 };
  const layout = layoutTextLetters("CINECODE", style);
  const total = measureTextWidth("CINECODE", style);
  assert.ok(Math.abs(layout.totalWidth - total) < 1e-6, `${layout.totalWidth} vs ${total}`);
});
