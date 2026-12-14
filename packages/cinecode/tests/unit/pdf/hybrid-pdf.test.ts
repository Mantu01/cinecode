import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument, PDFName } from "pdf-lib";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { isVectorPdfClip, renderCompositionToHybridPdf } from "../../../dist/esm/pdf/index.js";

function mixedPdfComposition(): Composition {
  return {
    name: "hybrid-pdf-test",
    width: 600,
    height: 400,
    fps: 10,
    duration: 0.3,
    background: "#0f172a",
    audio: { sampleRate: 48000, channels: 2 },
    rootTimeline: {
      tracks: [
        {
          name: "vector",
          kind: "visual",
          clips: [
            {
              type: "shape",
              shapeType: "rounded-rectangle",
              width: 180,
              height: 90,
              radius: 12,
              fill: "#38bdf8",
              stroke: { color: "#ffffff", width: 2 },
              transform: { x: 40, y: 40 },
              start: 0,
              duration: 0.3,
            },
            {
              type: "text",
              content: "Vector Title",
              fontSize: 28,
              fill: "#f8fafc",
              transform: { x: 260, y: 180 },
              start: 0,
              duration: 0.3,
            },
          ],
        },
        {
          name: "procedural",
          kind: "visual",
          clips: [
            {
              type: "canvas",
              name: "hybrid-canvas",
              width: 600,
              height: 400,
              start: 0,
              duration: 0.3,
              draw: ({ ctx }) => {
                ctx.fillStyle = "#22c55e";
                ctx.fillRect(10, 10, 50, 50);
              },
            },
          ],
        },
      ],
    },
  };
}

test("hybrid PDF separates native vector/text objects from non-vector raster layers across pages", async () => {
  const comp = mixedPdfComposition();
  assert.equal(isVectorPdfClip(comp.rootTimeline.tracks[0]!.clips[0]!), true);
  assert.equal(isVectorPdfClip(comp.rootTimeline.tracks[1]!.clips[0]!), false);

  const built = await renderCompositionToHybridPdf(comp, {
    frames: [0, 1],
    dpi: 150,
    bleedPt: 18,
    cropMarks: true,
    title: "Hybrid Spec",
  });

  assert.equal(built.pages, 2);
  assert.equal(built.vectorLayers, 4);
  assert.equal(built.rasterLayers, 2);
  assert.ok(built.buffer.subarray(0, 4).toString("ascii") === "%PDF");

  const doc = await PDFDocument.load(built.buffer);
  assert.equal(doc.getPageCount(), 2);
  assert.equal(doc.getTitle(), "Hybrid Spec");
  const page0 = doc.getPage(0);
  const { width, height } = page0.getSize();
  assert.equal(width, 600 + 36);
  assert.equal(height, 400 + 36);
  const trimBox = page0.getTrimBox();
  assert.equal(trimBox.x, 18);
  assert.equal(trimBox.width, 600);
  const fonts = page0.node.Resources()?.lookup(PDFName.of("Font"));
  assert.ok(fonts, "PDF page should embed StandardFont dictionary for selectable text");
});
