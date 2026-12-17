import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { Canvas } from "@napi-rs/canvas";
import type { Composition, VisualClip } from "../../../dist/esm/core/types/index.js";
import { assertFrameOpaque, renderFrame } from "../../../dist/esm/renderer/engine.js";
import { withTempDir } from "../../helpers/index.ts";

type AnyCanvas = { getContext: (id: "2d") => any; width: number; height: number };

function pixel(canvas: AnyCanvas, x: number, y: number): [number, number, number, number] {
  const data = canvas.getContext("2d").getImageData(x, y, 1, 1).data;
  return [data[0]!, data[1]!, data[2]!, data[3]!];
}

function maxChannel(canvas: AnyCanvas): number {
  const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
  let max = 0;
  for (let i = 0; i < data.length; i += 4) max = Math.max(max, data[i]!);
  return max;
}

function composition(clips: readonly VisualClip[], extra: Partial<Composition> = {}): Composition {
  return {
    name: "visual-correctness",
    width: 100,
    height: 100,
    fps: 30,
    duration: 2,
    background: "#000000",
    audio: {},
    rootTimeline: { tracks: [{ name: "main", kind: "visual", clips }] },
    ...extra,
  };
}

function layers(clips: readonly VisualClip[], extra: Partial<Composition> = {}): Composition {
  return composition([], {
    rootTimeline: {
      tracks: clips.map((clip, index) => ({ name: `layer-${index}`, kind: "visual", clips: [clip] })),
    },
    ...extra,
  });
}

function shape(props: Record<string, unknown>): VisualClip {
  return { type: "shape", shapeType: "rectangle", start: 0, duration: 2, ...props } as unknown as VisualClip;
}

function assertLevel(actual: number, expected: number, label: string): void {
  assert.ok(Math.abs(actual - expected) <= 1, `${label}: got ${actual}, expected ${expected} +/- 1`);
}

const OPACITIES = [0, 0.25, 0.5, 1] as const;

test("opacity applied once for shape and text", async () => {
  for (const opacity of OPACITIES) {
    const shapeResult = await renderFrame(
      composition([shape({ width: 100, height: 100, fill: "#ffffff", opacity })]),
      0,
      0,
    );
    assertLevel(pixel(shapeResult.canvas, 50, 50)[0], Math.round(255 * opacity), `shape opacity ${opacity}`);

    const textResult = await renderFrame(
      composition([
        {
          type: "text",
          content: "M",
          fontFamily: "sans-serif",
          fontSize: 80,
          fill: "#ffffff",
          start: 0,
          duration: 2,
          opacity,
        } as unknown as VisualClip,
      ]),
      0,
      0,
    );
    assertLevel(maxChannel(textResult.canvas), Math.round(255 * opacity), `text opacity ${opacity}`);
  }
});

test("opacity applied once for image and svg", async () => {
  await withTempDir(async (dir) => {
    const imagePath = join(dir, "white.png");
    const image = new Canvas(10, 10);
    const imageCtx = image.getContext("2d");
    imageCtx.fillStyle = "#ffffff";
    imageCtx.fillRect(0, 0, 10, 10);
    await writeFile(imagePath, await image.encode("png"));

    for (const opacity of OPACITIES) {
      const imageResult = await renderFrame(
        composition([
          { type: "image", src: imagePath, width: 100, height: 100, fit: "fill", start: 0, duration: 2, opacity },
        ] as unknown as VisualClip[]),
        0,
        0,
      );
      assertLevel(pixel(imageResult.canvas, 50, 50)[0], Math.round(255 * opacity), `image opacity ${opacity}`);

      const svgResult = await renderFrame(
        composition([
          {
            type: "svg",
            content: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#ffffff"/></svg>',
            width: 100,
            height: 100,
            start: 0,
            duration: 2,
            opacity,
          } as unknown as VisualClip,
        ]),
        0,
        0,
      );
      assertLevel(pixel(svgResult.canvas, 50, 50)[0], Math.round(255 * opacity), `svg opacity ${opacity}`);
    }
  });
});

test("track opacity multiplies clip opacity once", async () => {
  const result = await renderFrame(
    composition([shape({ width: 100, height: 100, fill: "#ffffff", opacity: 0.5 })], {
      rootTimeline: {
        tracks: [{ name: "main", kind: "visual", opacity: 0.5, clips: [shape({ width: 100, height: 100, fill: "#ffffff", opacity: 0.5 })] }],
      },
    }),
    0,
    0,
  );
  assertLevel(pixel(result.canvas, 50, 50)[0], 64, "track x clip opacity");
});

test("composition background paints solid and gradient", async () => {
  const solid = await renderFrame(composition([], { background: "#808080" }), 0, 0);
  assertLevel(pixel(solid.canvas, 50, 50)[0], 128, "solid background");

  const gradient = await renderFrame(
    composition([], {
      background: {
        type: "linear",
        angle: 0,
        stops: [{ color: "#000000", offset: 0 }, { color: "#ffffff", offset: 1 }],
      } as unknown as Composition["background"],
    }),
    0,
    0,
  );
  const left = pixel(gradient.canvas, 2, 50)[0];
  const right = pixel(gradient.canvas, 97, 50)[0];
  assert.ok(left < right, `gradient runs light to dark (${left} -> ${right})`);
  assertLevel(pixel(gradient.canvas, 50, 50)[0], 128, "gradient midpoint");
});

test("alpha output keeps transparency and straight alpha", async () => {
  const result = await renderFrame(
    composition([shape({ width: 40, height: 40, fill: "#ffffff" })], { background: "transparent" }),
    0,
    0,
    { alpha: true },
  );
  assert.equal(pixel(result.canvas, 80, 80)[3], 0, "undrawn pixel stays transparent");
  assert.equal(pixel(result.canvas, 20, 20)[3], 255, "drawn pixel stays opaque");
});

test("non-alpha output is fully opaque", async () => {
  const result = await renderFrame(composition([shape({ width: 40, height: 40, fill: "#ffffff" })], { background: "transparent" }), 0, 0);
  assertFrameOpaque(result.canvas);
});

test("circle edges are anti-aliased over the background", async () => {
  const result = await renderFrame(
    composition(
      [shape({ shapeType: "ellipse", width: 400, height: 400, fill: "#ffffff" })],
      { width: 480, height: 480, background: "#000000" },
    ),
    0,
    0,
  );
  const data = result.canvas.getContext("2d").getImageData(0, 0, 480, 480).data;
  const levels = new Set<number>();
  for (let i = 0; i < data.length; i += 4) {
    const level = data[i]!;
    if (level > 0 && level < 255) levels.add(level);
  }
  assert.ok(levels.size > 100, `expected more than 100 grey levels, got ${levels.size}`);
});

test("group children draw at their position, transform and keyframes", async () => {
  const atPosition = await renderFrame(
    composition([
      {
        type: "group",
        start: 0,
        duration: 2,
        children: [shape({ width: 20, height: 20, fill: "#ffffff", transform: { x: 60, y: 40 } })],
      } as unknown as VisualClip,
    ]),
    0,
    0,
  );
  assertLevel(pixel(atPosition.canvas, 60, 40)[0], 255, "group child position");
  assertLevel(pixel(atPosition.canvas, 10, 10)[0], 0, "outside child stays background");

  const transformed = await renderFrame(
    composition([
      {
        type: "group",
        start: 0,
        duration: 2,
        transform: { x: 20 },
        children: [shape({ width: 20, height: 20, fill: "#ffffff" })],
      } as unknown as VisualClip,
    ]),
    0,
    0,
  );
  assertLevel(pixel(transformed.canvas, 30, 10)[0], 255, "group transform moves child");

  const keyframed = await renderFrame(
    composition([
      {
        type: "group",
        start: 0,
        duration: 2,
        children: [
          {
            ...shape({ width: 20, height: 20, fill: "#ffffff" }),
            keyframes: { transform: [[0, { x: 0, y: 0 }], [2, { x: 120, y: 0 }]] },
          } as unknown as VisualClip,
        ],
      } as unknown as VisualClip,
    ]),
    30,
    0,
  );
  assertLevel(pixel(keyframed.canvas, 60, 10)[0], 255, "group child keyframe position");
});

test("nested groups and group opacity apply once", async () => {
  const nested = await renderFrame(
    composition([
      {
        type: "group",
        start: 0,
        duration: 2,
        transform: { x: 10 },
        children: [
          {
            type: "group",
            start: 0,
            duration: 2,
            transform: { y: 20 },
            children: [shape({ width: 20, height: 20, fill: "#ffffff" })],
          },
        ],
      } as unknown as VisualClip,
    ]),
    0,
    0,
  );
  assertLevel(pixel(nested.canvas, 20, 30)[0], 255, "nested group position");

  const faded = await renderFrame(
    composition([
      {
        type: "group",
        start: 0,
        duration: 2,
        opacity: 0.5,
        children: [shape({ width: 100, height: 100, fill: "#ffffff" })],
      } as unknown as VisualClip,
    ]),
    0,
    0,
  );
  assertLevel(pixel(faded.canvas, 50, 50)[0], 128, "group opacity once");
});

test("multiply and screen blends match known colours", async () => {
  const multiply = await renderFrame(
    layers([shape({ width: 100, height: 100, fill: "#ff0000" }), shape({ width: 100, height: 100, fill: "#00ff00", blend: "multiply" })]),
    0,
    0,
  );
  assertLevel(pixel(multiply.canvas, 50, 50)[0], 0, "multiply red");
  assertLevel(pixel(multiply.canvas, 50, 50)[1], 0, "multiply green");

  const screen = await renderFrame(
    layers([shape({ width: 100, height: 100, fill: "#ff0000" }), shape({ width: 100, height: 100, fill: "#0000ff", blend: "screen" })]),
    0,
    0,
  );
  assertLevel(pixel(screen.canvas, 50, 50)[0], 255, "screen red");
  assertLevel(pixel(screen.canvas, 50, 50)[2], 255, "screen blue");
});
