import assert from "node:assert/strict";
import { test } from "node:test";
import { parse as parseSvg } from "svg-parser";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { serializeFrameToSvg } from "../../../dist/esm/svg/serializer.js";
import { exportCompositionToSvg } from "../../../dist/esm/svg/exporter.js";

function vectorComposition(): Composition {
  return {
    name: "vector-canonical",
    width: 640,
    height: 360,
    fps: 30,
    duration: 2,
    background: "#0f172a",
    audio: { sampleRate: 48000, channels: 2 },
    rootTimeline: {
      tracks: [
        {
          name: "shapes",
          kind: "visual",
          clips: [
            {
              type: "solid",
              start: 0,
              duration: 2,
              color: {
                type: "linear",
                angle: 90,
                stops: [
                  { offset: 0, color: "#0ea5e9" },
                  { offset: 1, color: "#1e1b4b" },
                ],
              },
            },
            {
              type: "shape",
              shapeType: "rounded-rectangle",
              width: 240,
              height: 120,
              radius: 16,
              fill: "#38bdf8",
              stroke: { color: "#ffffff", width: 2 },
              transform: { x: 40, y: 40 },
              start: 0,
              duration: 2,
            },
            {
              type: "shape",
              shapeType: "ellipse",
              width: 80,
              height: 80,
              fill: "#f43f5e",
              transform: { x: 320, y: 80 },
              start: 0,
              duration: 2,
            },
            {
              type: "shape",
              shapeType: "path",
              points: [
                { x: 10, y: 10 },
                { x: 80, y: 10 },
                { x: 45, y: 70 },
              ],
              fill: "#22c55e",
              start: 0,
              duration: 2,
            },
            {
              type: "text",
              content: "Cinecode Vector",
              fontSize: 36,
              fill: "#f8fafc",
              transform: { x: 320, y: 260 },
              start: 0,
              duration: 2,
            },
            {
              type: "svg",
              content: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="#eab308"/></svg>',
              transform: { x: 16, y: 16 },
              start: 0,
              duration: 2,
            },
          ],
        },
      ],
    },
  };
}

test("canonical clips serialize into clean parseable SVG DOM with gradients and shapes", () => {
  const svg = serializeFrameToSvg(vectorComposition(), 0, { optimize: false });
  assert.match(svg, /^<svg\b/);
  assert.match(svg, /<linearGradient\b/);
  assert.match(svg, /<rect\b/);
  assert.match(svg, /rx="16"/);
  assert.match(svg, /<ellipse\b/);
  assert.match(svg, /<path\b/);
  assert.match(svg, /<text\b[^>]*>Cinecode Vector<\/text>/);
  assert.match(svg, /<circle\b/);

  const ast = parseSvg(svg);
  assert.equal(ast.type, "root");
  const root = ast.children?.[0];
  assert.ok(root && root.type === "element" && root.tagName === "svg");
});

test("SVGO optimization and non-vector hybrid raster fallback preserve vector geometry", async () => {
  const comp: Composition = {
    ...vectorComposition(),
    rootTimeline: {
      tracks: [
        ...vectorComposition().rootTimeline.tracks,
        {
          name: "procedural",
          kind: "visual",
          clips: [
            {
              type: "canvas",
              name: "custom-canvas-badge",
              width: 640,
              height: 360,
              start: 0,
              duration: 2,
              draw: ({ ctx }) => {
                ctx.fillStyle = "#f59e0b";
                ctx.fillRect(20, 20, 40, 40);
              },
            },
          ],
        },
      ],
    },
  };

  const result = await exportCompositionToSvg(comp, 0, { optimize: true });
  assert.deepEqual(result.hybridClips, ["custom-canvas-badge"]);
  assert.match(result.svg, /<image\b[^>]*href="data:image\/png;base64,/);
  assert.match(result.svg, /<text\b[^>]*>Cinecode Vector<\/text>/);
  const ast = parseSvg(result.svg);
  const root = ast.children?.[0];
  assert.ok(root && root.type === "element" && root.tagName === "svg");
});
