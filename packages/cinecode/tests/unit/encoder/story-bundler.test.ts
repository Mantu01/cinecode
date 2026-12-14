import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { box3d, createScene3d } from "../../../dist/esm/model-3d/scene-builder.js";
import { buildInteractiveStoryBundle, bundleStoryHtml } from "../../../dist/esm/encoder/story-bundler.js";

function storyComposition(): Composition {
  const scene = createScene3d("story-box");
  const mat = scene.addMaterial({ name: "blue", baseColor: [0.2, 0.6, 0.95, 1] });
  const mesh = scene.addMesh("cube", box3d(1, 1, 1), mat);
  scene.addNode({ name: "hero", meshIndex: mesh });

  const toneLength = 4410;
  const data = new Float32Array(toneLength);
  for (let i = 0; i < toneLength; i += 1) data[i] = Math.sin((2 * Math.PI * 330 * i) / 22050) * 0.35;

  return {
    name: "interactive-story",
    width: 160,
    height: 90,
    fps: 10,
    duration: 0.2,
    background: "#0f172a",
    audio: { sampleRate: 22050, channels: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "bg-shape",
          kind: "visual",
          clips: [
            { type: "shape", shapeType: "rectangle", width: 80, height: 40, fill: "#38bdf8", transform: { x: 20, y: 20 }, start: 0, duration: 0.2 },
          ],
        },
        {
          name: "bg-text",
          kind: "visual",
          clips: [
            { type: "text", content: "Story Title", fontSize: 18, fill: "#ffffff", transform: { x: 80, y: 45 }, start: 0, duration: 0.2 },
          ],
        },
        {
          name: "hero-3d",
          kind: "visual",
          clips: [
            { type: "model3d", src: "procedural://box.glb", scene3d: scene.build(), backend: "software", width: 160, height: 90, start: 0, duration: 0.2 },
          ],
        },
        {
          name: "audio",
          kind: "audio",
          clips: [{ type: "sound", ref: "tone", buffer: { sampleRate: 22050, channels: 1, length: toneLength, data }, start: 0, duration: 0.2 } as never],
        },
      ],
    },
  };
}

test("bundleStoryHtml emits layer-aware player without legacy Frame placeholder text", () => {
  const html = bundleStoryHtml(storyComposition(), { title: "Review Deck", watermark: true });
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /<title>Review Deck<\/title>/);
  assert.doesNotMatch(html, /ctx\.fillText\("Frame "\s*\+/);
  assert.match(html, /id="cinecode-story-data"/);
});

test("buildInteractiveStoryBundle embeds PNG keyframes, synced WAV audio, and base64 GLB 3D viewer", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-story-"));
  try {
    const res = await buildInteractiveStoryBundle(storyComposition(), {
      cacheDir: join(dir, "cache"),
      rootDir: dir,
      maxPreviewFrames: 2,
    });
    assert.equal(res.frameCount, 2);
    assert.equal(res.hasAudio, true);
    assert.equal(res.has3d, true);
    assert.match(res.html, /data:image\/png;base64,/);
    assert.match(res.html, /data:audio\/wav;base64,/);
    assert.match(res.html, /scene3dGlbBase64/);
    assert.match(res.html, /<audio id="storyAudio"/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
