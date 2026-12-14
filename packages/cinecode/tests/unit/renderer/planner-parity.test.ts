import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { Canvas } from "@napi-rs/canvas";
import type { Composition, VisualClip } from "../../../dist/esm/core/types/index.js";
import { createSeededRng, withTempDir } from "../../helpers/index.ts";
import { generateClip, type VisualClipType } from "../../helpers/clip-fuzz.ts";
import { compositionConversion, renderFrame } from "../../../dist/esm/renderer/engine.js";
import {
  classifyDrawMode,
  getRenderPlanCounts,
  planFrameClips,
  resetRenderPlanCounts,
} from "../../../dist/esm/renderer/render-plan.js";
import { createRenderSession } from "../../../dist/esm/renderer/session.js";

const WIDTH = 320;
const HEIGHT = 180;
const FPS = 30;
const BLENDS = ["normal", "normal", "normal", "multiply", "screen", "add", "darken", "lighten"] as const;
const FUZZ_TYPES: readonly VisualClipType[] = [
  "solid",
  "shape",
  "text",
  "image",
  "svg",
  "group",
  "scene",
  "particle",
  "noise",
  "dataViz",
  "sticker",
  "gradient-mesh",
];

function compareBuffers(
  legacyData: Uint8ClampedArray,
  directData: Uint8ClampedArray,
  width: number,
  height: number,
  maxExceedPercent = 0.01,
  maxAllowedDiff = 255,
): { readonly ok: boolean; readonly maxDiff: number; readonly exceedPercent: number; readonly diffCanvas: Canvas | null } {
  const totalPixels = width * height;
  let maxDiff = 0;
  let exceedCount = 0;
  for (let i = 0; i < legacyData.length; i += 4) {
    const dr = Math.abs(legacyData[i]! - directData[i]!);
    const dg = Math.abs(legacyData[i + 1]! - directData[i + 1]!);
    const db = Math.abs(legacyData[i + 2]! - directData[i + 2]!);
    const da = Math.abs(legacyData[i + 3]! - directData[i + 3]!);
    const pxMax = Math.max(dr, dg, db, da);
    if (pxMax > maxDiff) maxDiff = pxMax;
    if (pxMax > 1) exceedCount += 1;
  }
  const exceedPercent = (exceedCount / totalPixels) * 100;
  if (exceedPercent <= maxExceedPercent && maxDiff <= maxAllowedDiff) {
    return { ok: true, maxDiff, exceedPercent, diffCanvas: null };
  }
  const diffCanvas = new Canvas(width, height);
  const diffCtx = diffCanvas.getContext("2d");
  const img = diffCtx.createImageData(width, height);
  for (let i = 0; i < legacyData.length; i += 4) {
    img.data[i] = Math.min(255, Math.abs(legacyData[i]! - directData[i]!) * 16);
    img.data[i + 1] = Math.min(255, Math.abs(legacyData[i + 1]! - directData[i + 1]!) * 16);
    img.data[i + 2] = Math.min(255, Math.abs(legacyData[i + 2]! - directData[i + 2]!) * 16);
    img.data[i + 3] = 255;
  }
  diffCtx.putImageData(img, 0, 0);
  return { ok: false, maxDiff, exceedPercent, diffCanvas };
}

async function assertParity(
  comp: Composition,
  frame: number,
  seed: number,
  label: string,
  alpha = false,
): Promise<void> {
  const legacySession = createRenderSession(`parity-legacy-${label}`);
  const directSession = createRenderSession(`parity-direct-${label}`);
  const cachedSession = createRenderSession(`parity-cached-${label}`);
  try {
    const legacy = await renderFrame(comp, frame, seed, {
      planner: "legacy",
      session: legacySession,
      alpha,
      cache: { boundedLayers: false, staticLayers: false, frameReuse: false },
    });
    const direct = await renderFrame(comp, frame, seed, {
      planner: "direct",
      session: directSession,
      alpha,
      cache: { boundedLayers: false, staticLayers: false, frameReuse: false },
    });
    const cached = await renderFrame(comp, frame, seed, {
      planner: "direct",
      session: cachedSession,
      alpha,
      cache: { boundedLayers: true, staticLayers: true, frameReuse: true },
    });
    const legacyData = legacy.canvas.getContext("2d").getImageData(0, 0, comp.width, comp.height).data;
    const directData = direct.canvas.getContext("2d").getImageData(0, 0, comp.width, comp.height).data;
    const cachedData = cached.canvas.getContext("2d").getImageData(0, 0, comp.width, comp.height).data;
    for (const [tag, cmp] of [
      ["direct", compareBuffers(legacyData, directData, comp.width, comp.height, 0.01, 255)],
      ["cached", compareBuffers(legacyData, cachedData, comp.width, comp.height, 3.0, 64)],
    ] as const) {
      if (!cmp.ok) {
        await withTempDir(async (dir) => {
          const diffPath = join(dir, `${label}-${tag}-diff.png`);
          if (cmp.diffCanvas) await writeFile(diffPath, await cmp.diffCanvas.encode("png"));
          assert.fail(
            `${label} (${tag}): parity failed (maxDiff=${cmp.maxDiff}, exceed=${cmp.exceedPercent.toFixed(4)}%, diff=${diffPath})\nReproducer: ${JSON.stringify(comp)}`,
          );
        });
      }
    }
  } finally {
    legacySession.dispose();
    directSession.dispose();
    cachedSession.dispose();
  }
}

function shape(props: Record<string, unknown>): VisualClip {
  return { type: "shape", shapeType: "rectangle", start: 0, duration: 2, ...props } as unknown as VisualClip;
}

function makeComp(tracks: Composition["rootTimeline"]["tracks"], extra: Partial<Composition> = {}): Composition {
  return {
    name: "parity",
    width: WIDTH,
    height: HEIGHT,
    fps: FPS,
    duration: 2,
    background: "#10141d",
    audio: {},
    rootTimeline: { tracks },
    ...extra,
  };
}

function makeLayers(clips: readonly VisualClip[], extra: Partial<Composition> = {}): Composition {
  return makeComp(
    clips.map((c, idx) => ({ name: `layer-${idx}`, kind: "visual", clips: [c] })),
    extra,
  );
}

test("classifyDrawMode enforces direct-draw rules and look-ahead underlying", () => {
  const comp = makeComp([
    {
      name: "seq",
      kind: "visual",
      clips: [
        shape({ name: "first", width: 100, height: 80, fill: "#ef4444", start: 0, duration: 1.5 }),
        shape({
          name: "second",
          width: 100,
          height: 80,
          fill: "#3b82f6",
          start: 0.5,
          duration: 1.5,
          transitionIn: { name: "crossfade", duration: 0.5 },
        }),
      ],
    },
  ]);
  const session = createRenderSession("classify-test");
  try {
    const first = comp.rootTimeline.tracks[0]!.clips[0] as VisualClip;
    const second = comp.rootTimeline.tracks[0]!.clips[1] as VisualClip;
    const context = {
      composition: comp,
      conversion: compositionConversion(comp),
      frame: 20,
      time: 20 / FPS,
      seed: 0,
      width: WIDTH,
      height: HEIGHT,
      background: "#10141d",
      flatten: true,
      session,
    };
    assert.equal(classifyDrawMode(first, comp.rootTimeline.tracks[0], context), "direct");
    assert.equal(classifyDrawMode(second, comp.rootTimeline.tracks[0], context), "layer");
    assert.equal(
      classifyDrawMode(
        { ...first, matte: { kind: "alpha", source: "m" } } as unknown as VisualClip,
        comp.rootTimeline.tracks[0],
        context,
      ),
      "layer",
    );

    const map = new Map<VisualClip, number>([[first, 0], [second, 0]]);
    resetRenderPlanCounts();
    const planned = planFrameClips([first, second], map, comp.rootTimeline.tracks, context, "direct");
    assert.equal(planned[0]!.mode, "layer");
    assert.equal(planned[0]!.reason, "underlying-needed");
    assert.equal(planned[1]!.mode, "layer");
    assert.equal(planned[1]!.reason, "transition");
    assert.equal(getRenderPlanCounts().layer, 2);
  } finally {
    session.dispose();
  }
});

test("parity covers underlying, blend modes, transitions, masks, mattes, opacity, and incremental frames", async () => {
  await withTempDir(async (dir) => {
    const imgPath = join(dir, "tile.png");
    const img = new Canvas(16, 16);
    const ictx = img.getContext("2d");
    ictx.fillStyle = "#38bdf8";
    ictx.fillRect(0, 0, 16, 16);
    await writeFile(imgPath, await img.encode("png"));

    const cases: ReadonlyArray<readonly [string, Composition, number, boolean?]> = [
      ["underlying-transition", makeComp([{
        name: "t0",
        kind: "visual",
        clips: [
          shape({ width: 140, height: 100, fill: "#e11d48", start: 0, duration: 1.5 }),
          shape({ width: 140, height: 100, fill: "#2563eb", start: 0.5, duration: 1.5, transitionIn: { name: "crossfade", duration: 0.5 } }),
        ],
      }]), 22],
      ["transition-out", makeComp([{
        name: "t0",
        kind: "visual",
        clips: [
          shape({ width: 120, height: 90, fill: "#22c55e", start: 0, duration: 1, transitionOut: { name: "fade", duration: 0.5 } }),
        ],
      }]), 24],
      ["blend-modes", makeComp([
        { name: "b0", kind: "visual", clips: [shape({ width: 120, height: 90, fill: "#ef4444" })] },
        { name: "b1", kind: "visual", clips: [shape({ width: 120, height: 90, fill: "#3b82f6", blend: "multiply", transform: { x: 20 } })] },
        { name: "b2", kind: "visual", clips: [shape({ width: 100, height: 80, fill: "#f59e0b", blend: "screen", transform: { x: -20 } })] },
        { name: "b3", kind: "visual", clips: [shape({ width: 90, height: 70, fill: "#a855f7", blend: "overlay", transform: { x: 10 } })] },
      ]), 0],
      ["masks", makeLayers([
        shape({ width: 120, height: 90, fill: "#10b981", mask: { shape: { kind: "rectangle", x: 10, y: 10, width: 60, height: 50 }, invert: false } }),
        shape({ width: 120, height: 90, fill: "#f43f5e", mask: { shape: { kind: "ellipse", cx: 80, cy: 60, radiusX: 30, radiusY: 25 }, invert: true } }),
      ]), 0],
      ["opacity-single-vs-multipart", makeLayers([
        shape({ width: 120, height: 80, fill: "#facc15", opacity: 0.5 }),
        shape({ width: 100, height: 60, fill: "#38bdf8", stroke: { color: "#ffffff", width: 4 }, opacity: 0.45 }),
        shape({ width: 80, height: 50, fill: "#fb7185", dropShadow: { color: "#000000", blur: 6, offsetX: 3, offsetY: 3 }, opacity: 0.6 }),
        { type: "text", content: "Hi", fontSize: 36, fill: "#ffffff", opacity: 0.5, start: 0, duration: 2 } as unknown as VisualClip,
        { type: "image", src: imgPath, width: 60, height: 60, opacity: 0.65, start: 0, duration: 2 } as unknown as VisualClip,
      ]), 0],
      ["alpha-transparent-bg", makeComp([{
        name: "al",
        kind: "visual",
        clips: [shape({ width: 100, height: 80, fill: "#22d3ee", opacity: 0.5 })],
      }], { background: "transparent" }), 0, true],
    ];

    for (const [name, comp, frame, alpha] of cases) {
      await assertParity(comp, frame, 7, name, alpha === true);
    }

    const moving = makeComp([{
      name: "moving",
      kind: "visual",
      clips: [
        shape({
          width: 40,
          height: 40,
          fill: "#38bdf8",
          keyframes: { "transform.x": [[0, -40], [1, 40]] },
        }),
      ],
    }]);
    const legacySession = createRenderSession("inc-legacy");
    const directSession = createRenderSession("inc-direct");
    try {
      for (let f = 0; f < 4; f++) {
        const l = await renderFrame(moving, f, 0, { planner: "legacy", session: legacySession });
        const d = await renderFrame(moving, f, 0, { planner: "direct", session: directSession });
        const ld = l.canvas.getContext("2d").getImageData(0, 0, WIDTH, HEIGHT).data;
        const dd = d.canvas.getContext("2d").getImageData(0, 0, WIDTH, HEIGHT).data;
        const cmp = compareBuffers(ld, dd, WIDTH, HEIGHT);
        assert.equal(cmp.ok, true, `incremental frame ${f}: maxDiff=${cmp.maxDiff}, exceed=${cmp.exceedPercent}%`);
      }
    } finally {
      legacySession.dispose();
      directSession.dispose();
    }
  });
});

test("parity across 1000 seeded random compositions", async () => {
  await withTempDir(async (dir) => {
    const imgPath = join(dir, "fuzz.png");
    const img = new Canvas(16, 16);
    const ictx = img.getContext("2d");
    ictx.fillStyle = "#f97316";
    ictx.fillRect(0, 0, 16, 16);
    await writeFile(imgPath, await img.encode("png"));

    const masterRng = createSeededRng(202611);
    for (let i = 0; i < 1000; i++) {
      const clipCount = masterRng.int(2, 12);
      const tracks: { name: string; kind: "visual"; clips: VisualClip[] }[] = [];

      for (let c = 0; c < clipCount; c++) {
        const type = masterRng.pick(FUZZ_TYPES);
        const clip = generateClip(type, masterRng.int(1, 1_000_000), { imageSrc: imgPath }) as VisualClip & Record<string, unknown>;
        const blend = masterRng.pick(BLENDS);
        const opacity = masterRng.next() < 0.45 ? 1 : masterRng.float(0.25, 0.95);
        const sameTrackTransition = tracks.length > 0 && masterRng.next() < 0.2;
        const withTransition = sameTrackTransition || masterRng.next() < 0.15
          ? { transitionIn: { name: "crossfade", duration: 0.5 } }
          : {};
        const withMask = masterRng.next() < 0.1
          ? { mask: { shape: { kind: "rectangle", x: 5, y: 5, width: 80, height: 60 }, invert: masterRng.next() < 0.5 } }
          : {};
        const modified = {
          ...clip,
          start: sameTrackTransition ? 0.1 : 0,
          duration: 2,
          opacity,
          ...(blend !== "normal" ? { blend } : {}),
          ...withTransition,
          ...withMask,
        } as VisualClip;
        if (sameTrackTransition) {
          tracks[tracks.length - 1]!.clips.push(modified);
        } else {
          tracks.push({ name: `t-${tracks.length}`, kind: "visual", clips: [modified] });
        }
      }

      const comp = makeComp(tracks);
      await assertParity(comp, 5, i, `random-${i}`);
    }
  });
});
