import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Canvas } from "@napi-rs/canvas";
import type { Composition, VisualClip } from "../../../dist/esm/core/types/index.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";
import { createRenderSession, getFallbackSession } from "../../../dist/esm/renderer/session.js";
import { measureClipBounds } from "../../../dist/esm/renderer/bounds/index.js";
import { FontFallbackResolver } from "../../../dist/esm/renderer/text/font-fallback.js";
import { getFontRegistryVersion, getRegisteredBundledFonts, registerBundledFonts, registerProjectFonts } from "../../../dist/esm/renderer/text/fonts.js";
import { clearTextLayoutCache, getTextLayoutCacheStats, prepareText } from "../../../dist/esm/renderer/text/engine.js";
import { clearSubtitleCache, getSubtitleData } from "../../../dist/esm/subtitles/cache.js";

test("precomputed assetDigests avoid per-frame disk reads for static layers", async () => {
  const missingVirtualPath = join(tmpdir(), "never-touched-on-disk-phase4.png");
  const c = new Canvas(32, 32);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#10b981";
  ctx.fillRect(0, 0, 32, 32);

  const comp: Composition = {
    name: "o1-digest",
    width: 64,
    height: 64,
    fps: 10,
    duration: 0.4,
    background: "#000000",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "v",
          kind: "visual",
          clips: [{ type: "image", src: missingVirtualPath, width: 32, height: 32, start: 0, duration: 0.4 } as unknown as VisualClip],
        },
      ],
    },
  };

  const digests = new Map<string, string>([[missingVirtualPath, "precomputed-sha256-digest"]]);
  const session = createRenderSession({ id: "p4-o1", assetDigests: digests });
  try {
    session.imageCache.set(missingVirtualPath, c);
    await renderFrame(comp, 0, 0, { session, cache: { staticLayers: true, frameReuse: false } });
    await renderFrame(comp, 1, 0, { session, cache: { staticLayers: true, frameReuse: false } });
    assert.equal(session.staticLayerCache.size, 1);
  } finally {
    session.dispose();
  }
});

test("font registration clears textLayoutCache and fallback differentiates font weights", async () => {
  registerBundledFonts();
  clearTextLayoutCache();
  const baseStyle = {
    fontFamily: "Cinecode Sans",
    fontWeight: 400,
    fontStyle: "normal",
    fontSize: 24,
    lineHeight: 1.2,
    letterSpacing: 0,
    align: "left" as const,
  };
  prepareText({ style: baseStyle, text: "Cache Check", lineAccess: false });
  assert.ok(getTextLayoutCacheStats().size >= 1);

  const dir = await mkdtemp(join(tmpdir(), "cc-p4-fonts-"));
  try {
    const fontsDir = join(dir, "media");
    await mkdir(fontsDir, { recursive: true });
    const bundled = getRegisteredBundledFonts()[0]!;
    const copiedFont = join(fontsDir, "CustomTest.ttf");
    const fontBytes = await import("node:fs/promises").then((fs) => fs.readFile(bundled.path));
    await writeFile(copiedFont, fontBytes);
    const prevVersion = getFontRegistryVersion();
    const reg = registerProjectFonts(
      [{ family: "CustomTest", src: "./media/CustomTest.ttf" }],
      { projectRoot: dir, mediaDir: "media" },
    );
    assert.equal(reg.errors.length, 0);
    assert.ok(getFontRegistryVersion() > prevVersion);
    assert.equal(getTextLayoutCacheStats().size, 0, "registerProjectFonts must clear textLayoutCache");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  const resolver = new FontFallbackResolver();
  const f1 = resolver.resolveFamily({ fontFamily: "Cinecode Sans", fontWeight: 400, fontStyle: "normal", fontSize: 20 }, "A");
  const f2 = resolver.resolveFamily({ fontFamily: "Cinecode Sans", fontWeight: 700, fontStyle: "italic", fontSize: 20 }, "A");
  assert.equal(f1, "Cinecode Sans");
  assert.equal(f2, "Cinecode Sans");
});

test("subtitleCache invalidates on file change and recovers after ENOENT without poisoning", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-p4-sub-cache-"));
  clearSubtitleCache();
  try {
    const vttPath = join(dir, "captions.vtt");
    await assert.rejects(() => getSubtitleData(vttPath));

    await writeFile(vttPath, "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nFirst line\n");
    const s1 = await getSubtitleData(vttPath);
    assert.equal(s1.entries[0]?.text, "First line");

    await new Promise((r) => setTimeout(r, 20));
    await writeFile(vttPath, "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nUpdated second line\n");
    const s2 = await getSubtitleData(vttPath);
    assert.equal(s2.entries[0]?.text, "Updated second line");
  } finally {
    clearSubtitleCache();
    await rm(dir, { recursive: true, force: true });
  }
});

test("measureClipBounds does not permanently cache null before image loads into session", () => {
  const session = getFallbackSession();
  const src = "deferred-load-bounds.png";
  session.imageCache.delete(src);
  const clip = {
    type: "image",
    src,
    width: 100,
    height: 80,
    start: 0,
    duration: 1,
  } as unknown as VisualClip;

  const beforeLoad = measureClipBounds(clip, { width: 320, height: 180, frame: 0, time: 0, session });
  assert.equal(beforeLoad, null);

  session.imageCache.set(src, new Canvas(50, 40));
  const afterLoad = measureClipBounds(clip, { width: 320, height: 180, frame: 0, time: 0, session });
  assert.ok(afterLoad !== null, "bounds must compute cleanly once image finishes loading");
  assert.equal(afterLoad.width, 100);
  assert.equal(afterLoad.height, 80);
  session.imageCache.delete(src);
});
