import assert from "node:assert/strict";
import { test } from "node:test";
import {
  component,
  compose,
  group,
  parallel,
  sequence,
  solid,
  text,
} from "../../../dist/esm/authoring/index.js";
import { defineComponent } from "../../../dist/esm/core/define/index.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";
import { resolveClipKeyframes } from "../../../dist/esm/core/keyframes/engine.js";
import { expandRenderTargets } from "../../../dist/esm/cli/pipeline/render-outputs.js";
import { getDefaultRenderRuntime } from "../../../dist/esm/renderer/runtime.js";

test("keyframes handle bare numeric >60s and string times via .animate() without fps multiplication bug", () => {
  const doc = compose({ name: "kf-phase3", size: [320, 180], fps: 30, duration: 70 }, [
    solid("#38bdf8")
      .position(0, 0)
      .animate("x", [
        { at: "0f", value: 0 },
        { at: "2s", value: 400 },
        { at: 61, value: 900 },
      ])
      .enter({ from: { opacity: 0 }, to: { opacity: 1 }, over: 1 })
      .exit({ from: { opacity: 1 }, to: { opacity: 0 }, over: 1 })
      .for(70),
  ]);
  const comp = compileAir(doc);
  const clip = comp.rootTimeline.tracks[0]!.clips[0]!;

  const at0 = resolveClipKeyframes(clip as never, 0, 30) as { transform?: { x?: number }; opacity?: number };
  const at30 = resolveClipKeyframes(clip as never, 30, 30) as { transform?: { x?: number }; opacity?: number };
  const at60 = resolveClipKeyframes(clip as never, 60, 30) as { transform?: { x?: number } };
  const at61s = resolveClipKeyframes(clip as never, 61 * 30, 30) as { transform?: { x?: number } };

  assert.equal(at0.transform?.x, 0);
  assert.ok(Math.abs((at0.opacity ?? 1) - 0) < 0.05);
  assert.ok(Math.abs((at30.opacity ?? 0) - 1) < 0.05);
  assert.ok(Math.abs((at60.transform?.x ?? 0) - 400) < 1e-3);
  assert.ok(Math.abs((at61s.transform?.x ?? 0) - 900) < 1e-3);

  const direct = resolveClipKeyframes(
    { start: 0, keyframes: { x: [[61, 500]] } },
    61 * 30,
    30,
  ) as { transform?: { x?: number } };
  assert.equal(direct.transform?.x, 500);
});

test("recursive nested containers compile cleanly", () => {
  const doc = compose({ name: "nested-phase3", size: [320, 180], fps: 30, duration: 4 }, [
    parallel([
      sequence([
        group([text("Inner", { fontSize: 24 }).for(2)], { opacity: 0.5 }).at(0).for(2),
      ]),
    ]),
  ]);
  const comp = compileAir(doc);
  assert.equal(comp.rootTimeline.tracks[0]?.clips.length, 1);
  const outer = comp.rootTimeline.tracks[0]!.clips[0]!;
  assert.equal(outer.type, "group");
});

test("defineComponent and component() expand cleanly and built-in effect subsystems register", () => {
  const card = defineComponent<{ readonly label: string }>("Phase3Badge", (props) => ({
    tracks: [
      {
        name: "badge",
        kind: "visual",
        clips: [
          { type: "solid", color: "#0ea5e9", width: 120, height: 40, start: 0, duration: 2 },
          { type: "text", content: props.label, fontSize: 18, color: "#ffffff", start: 0, duration: 2 },
        ],
      },
    ],
  }));

  const doc = compose({ name: "comp-test", size: [320, 180], fps: 30, duration: 2 }, [
    component(card, { label: "LIVE" }).for(2),
  ]);
  const comp = compileAir(doc);
  const clip = comp.rootTimeline.tracks[0]?.clips[0];
  assert.ok(clip && (clip.type === "group" || clip.type === "component"));

  const runtime = getDefaultRenderRuntime();
  assert.ok(runtime.resolveEffect("typography"), "typography registered");
  assert.ok(runtime.resolveEffect("procedural-texture"), "procedural-texture registered");
  assert.ok(runtime.resolveEffect("ui-overlay"), "ui-overlay registered");
});

test("compose({ outputs }) compiles through AIR and expands into multi-output CLI targets", () => {
  const doc = compose(
    {
      name: "multi-out",
      size: [320, 180],
      fps: 30,
      duration: 2,
      outputs: [
        { path: "./output/video.mp4", format: "mp4", quality: "final", crf: 18 },
        { path: "./output/poster.png", format: "png" },
        { path: "./output/deck.pdf", format: "pdf" },
      ],
    },
    [solid("#22c55e").for(2)],
  );
  const comp = compileAir(doc);
  assert.equal(comp.outputs?.length, 3);
  assert.equal(comp.outputs?.[0]?.format, "mp4");

  const targets = expandRenderTargets(
    [{ id: comp.name, kind: "composition", composition: comp }],
    { all: false, preview: false, noCache: false, fresh: false, resume: false, overwrite: false, dryRun: false },
    "/project",
  );
  assert.equal(targets.length, 3);
  assert.equal(targets[0]?.format, "mp4");
  assert.equal(targets[0]?.crf, 18);
  assert.equal(targets[1]?.format, "png");
  assert.equal(targets[1]?.defaultSingleFrame, true);
  assert.equal(targets[2]?.format, "pdf");
  assert.equal(targets[2]?.defaultMaxPages, 1);
});
