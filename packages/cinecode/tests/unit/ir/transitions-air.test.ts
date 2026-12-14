import assert from "node:assert/strict";
import test from "node:test";
import type { VisualClip } from "../../../dist/esm/core/types/index.js";
import { listTransitions } from "../../../dist/esm/extensions/index.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";
import { compileAir, parseAir } from "../../../dist/esm/ir/index.js";

test("Overlap formula: B starts at end(A) - d and sequence total equals sum(children) - sum(overlaps)", () => {
  for (const fps of [30, 29.97]) {
    const parsed = parseAir({
      ir: "1",
      size: { width: 320, height: 180 },
      fps,
      tracks: [
        {
          id: "main",
          clips: [
            {
              type: "sequence",
              children: [
                { type: "solid", id: "a", color: "#ff0000", for: 3 },
                { type: "transition", name: "crossfade", duration: 0.5 },
                { type: "solid", id: "b", color: "#00ff00", for: 4 },
                { type: "transition", name: "wipe", duration: 1 },
                { type: "solid", id: "c", color: "#0000ff", for: 2 },
              ],
            },
          ],
        },
      ],
    });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) continue;
    const comp = compileAir(parsed.air);
    const clips = comp.rootTimeline.tracks[0]!.clips as readonly VisualClip[];
    assert.equal(clips.length, 3);
    assert.equal(clips[0]!.start, 0);
    assert.ok(Math.abs((clips[1]!.start as number) - 2.5) < 0.05);
    assert.ok(Math.abs((clips[2]!.start as number) - 5.5) < 0.05);
    assert.ok(Math.abs((comp.duration as number) - (3 + 4 + 2 - 0.5 - 1)) < 0.05);
    assert.equal(clips[1]!.transitionIn?.name, "crossfade");
    assert.equal(clips[2]!.transitionIn?.name, "wipe");
  }
});

test("Transition edge cases fail loudly with CC1305", () => {
  const badDocs: unknown[] = [
    {
      ir: "1",
      size: { width: 320, height: 180 },
      tracks: [{ id: "t", clips: [{ type: "sequence", children: [{ type: "transition", name: "crossfade", duration: 0.5 }, { type: "solid", color: "#000", for: 2 }] }] }],
    },
    {
      ir: "1",
      size: { width: 320, height: 180 },
      tracks: [{ id: "t", clips: [{ type: "sequence", children: [{ type: "solid", color: "#000", for: 2 }, { type: "transition", name: "crossfade", duration: 0.5 }] }] }],
    },
    {
      ir: "1",
      size: { width: 320, height: 180 },
      tracks: [{ id: "t", clips: [{ type: "sequence", children: [{ type: "solid", color: "#000", for: 2 }, { type: "transition", name: "crossfade", duration: 0.5 }, { type: "transition", name: "wipe", duration: 0.5 }, { type: "solid", color: "#fff", for: 2 }] }] }],
    },
    {
      ir: "1",
      size: { width: 320, height: 180 },
      tracks: [{ id: "t", clips: [{ type: "sequence", children: [{ type: "solid", color: "#000", for: 1 }, { type: "transition", name: "crossfade", duration: 1.5 }, { type: "solid", color: "#fff", for: 2 }] }] }],
    },
    {
      ir: "1",
      size: { width: 320, height: 180 },
      tracks: [{ id: "t", clips: [{ type: "sequence", children: [{ type: "solid", color: "#000", for: 2 }, { type: "transition", name: "crossfade", duration: 0.6 }, { type: "solid", color: "#0f0", for: 1 }, { type: "transition", name: "crossfade", duration: 0.6 }, { type: "solid", color: "#00f", for: 2 }] }] }],
    },
    {
      ir: "1",
      size: { width: 320, height: 180 },
      tracks: [{ id: "t", clips: [{ type: "transition", name: "crossfade", duration: 0.5 }] }],
    },
    {
      ir: "1",
      size: { width: 320, height: 180 },
      tracks: [{ id: "t", clips: [{ type: "sequence", children: [{ type: "solid", color: "#000", for: 2 }, { type: "transition", name: "unknown_fx", duration: 0.5 }, { type: "solid", color: "#fff", for: 2 }] }] }],
    },
  ];

  for (const doc of badDocs) {
    const parsed = parseAir(doc);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.throws(() => compileAir(parsed.air), (e: { code?: string }) => e.code === "CC1305");
    }
  }
});

test("Every engine transition renders 0%, 50%, and 100% frames in a sequence", async () => {
  for (const name of listTransitions()) {
    const parsed = parseAir({
      ir: "1",
      size: { width: 64, height: 64 },
      fps: 30,
      tracks: [
        {
          id: "main",
          clips: [
            {
              type: "sequence",
              children: [
                { type: "solid", color: "#ff0000", for: 1 },
                { type: "transition", name, duration: 0.4 },
                { type: "solid", color: "#0000ff", for: 1 },
              ],
            },
          ],
        },
      ],
    });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) continue;
    const comp = compileAir(parsed.air);
    assert.ok(Math.abs((comp.duration as number) - 1.6) < 1e-6);

    const f0 = await renderFrame(comp, 18, 0.5);
    const buf0 = Buffer.from(f0.canvas.getContext("2d").getImageData(0, 0, 64, 64).data);
    const f50 = await renderFrame(comp, 24, 0.5);
    const buf50 = Buffer.from(f50.canvas.getContext("2d").getImageData(0, 0, 64, 64).data);
    const f100 = await renderFrame(comp, 30, 0.5);
    const buf100 = Buffer.from(f100.canvas.getContext("2d").getImageData(0, 0, 64, 64).data);

    assert.notDeepEqual(buf0, buf100, `${name}: 0% and 100% frames must differ`);
    assert.notDeepEqual(buf50, buf100, `${name}: 50% and 100% frames must differ`);
    assert.equal(buf100[0], 0, `${name}: 100% frame R should be 0`);
    assert.equal(buf100[2], 255, `${name}: 100% frame B should be 255`);
  }
});
