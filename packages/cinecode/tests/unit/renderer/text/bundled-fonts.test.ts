import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  BUNDLED_FONT_FAMILIES,
  getBundledFontPath,
  getRegisteredBundledFonts,
  registerBundledFonts,
} from "../../../../dist/esm/renderer/text/bundled-fonts.js";
import { FontFallbackResolver } from "../../../../dist/esm/renderer/text/font-fallback.js";
import { registerProjectFonts } from "../../../../dist/esm/renderer/text/fonts.js";

test("registerBundledFonts loads JetBrains Mono and Space Grotesk from package assets", () => {
  const registered = registerBundledFonts();
  assert.ok(registered.length >= 10, `expected bundled records + aliases, got ${registered.length}`);

  for (const family of BUNDLED_FONT_FAMILIES) {
    assert.ok(getBundledFontPath(family), `missing bundled path for ${family}`);
  }
  assert.ok(getBundledFontPath("Space Grotesk")?.endsWith("SpaceGrotesk-Medium.ttf"));
  assert.ok(getBundledFontPath("JetBrains Mono")?.endsWith("JetBrainsMono-Regular.ttf"));
  assert.ok(getRegisteredBundledFonts().every((r) => r.pack === "cinecode/assets/fonts"));
});

test("FontFallbackResolver defaults to deterministic mode (useSystemFonts: false) and discovers project font dirs", () => {
  const deterministic = new FontFallbackResolver({ useSystemFonts: false });
  assert.equal(deterministic.isAvailable("Space Grotesk"), true);
  assert.equal(deterministic.isAvailable("JetBrains Mono"), true);
  assert.equal(deterministic.isAvailable("Cinecode Sans"), true);
  assert.equal(deterministic.isAvailable("Cinecode Mono"), true);
  assert.equal(deterministic.isAvailable("Times New Roman"), false);

  const root = realpathSync(mkdtempSync(join(tmpdir(), "cinecode-fonts-dir-")));
  try {
    mkdirSync(join(root, "media", "fonts"), { recursive: true });
    mkdirSync(join(root, ".cinecode", "fonts"), { recursive: true });
    copyFileSync(getBundledFontPath("Space Grotesk")!, join(root, "media", "fonts", "MediaDisplay.ttf"));
    copyFileSync(getBundledFontPath("JetBrains Mono")!, join(root, ".cinecode", "fonts", "DotBrandMono.ttf"));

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
