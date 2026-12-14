import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { compositionToVectorPdf } from "../../../dist/esm/pdf/vector.js";
import { DocumentSink } from "../../../dist/esm/pipeline/strategy-sinks.js";
import { renderVideo } from "../../../dist/esm/pipeline/index.js";
import { buildInteractiveStoryBundle } from "../../../dist/esm/encoder/story-bundler.js";
import { buildStoryPlayerScript } from "../../../dist/esm/encoder/story-script.js";
import { renderSync } from "../../../dist/esm/api/render.js";
import { compose, solid, text } from "../../../dist/esm/authoring/index.js";
import type { Composition } from "../../../dist/esm/core/types/index.js";

function simpleComp(): Composition {
  return {
    name: "phase3-sdk",
    width: 128,
    height: 96,
    fps: 10,
    duration: 0.4,
    background: "#0f172a",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "v",
          kind: "visual",
          clips: [{ type: "solid", color: "#38bdf8", width: 64, height: 48, start: 0, duration: 0.4 }],
        },
      ],
    },
  };
}

test("DocumentSink and renderVideo respect maxPages cap", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-p3-pdfcap-"));
  try {
    const out1 = join(dir, "sink.pdf");
    const sink = new DocumentSink({
      outputPath: out1,
      width: 64,
      height: 48,
      fps: 10,
      overwrite: true,
      maxPages: 2,
    });
    const frameBuf = Buffer.alloc(64 * 48 * 4, 200);
    await sink.addFrame(frameBuf, 0);
    await sink.addFrame(frameBuf, 1);
    await sink.addFrame(frameBuf, 2);
    await sink.addFrame(frameBuf, 3);
    const res = await sink.finish();
    assert.equal(res.success, true);
    const doc = await PDFDocument.load(await readFile(out1));
    assert.equal(doc.getPageCount(), 2);

    const out2 = join(dir, "pipeline.pdf");
    const pRes = await renderVideo({
      composition: simpleComp(),
      outputPath: out2,
      cacheDir: join(dir, "cache"),
      seed: 1,
      concurrency: 1,
      chunkSize: 2,
      format: "pdf",
      maxPages: 2,
      overwrite: true,
      fresh: true,
      noCache: true,
      silent: true,
    });
    assert.equal(pRes.pages, 2);
    const doc2 = await PDFDocument.load(await readFile(out2));
    assert.equal(doc2.getPageCount(), 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("pdf/vector renders Unicode text and filled cubic Bezier paths with opacity", async () => {
  const comp: Composition = {
    name: "unicode-cubic-pdf",
    width: 400,
    height: 300,
    fps: 30,
    duration: 1,
    background: "#0f172a",
    audio: { sampleRate: 48000, channels: 2 },
    rootTimeline: {
      tracks: [
        {
          name: "vec",
          kind: "visual",
          clips: [
            {
              type: "text",
              content: "नमस्ते — 日本語 €",
              fontSize: 28,
              fill: "#ffffff",
              opacity: 0.9,
              transform: { x: 40, y: 60 },
              start: 0,
              duration: 1,
            },
            {
              type: "shape",
              shapeType: "path",
              width: 120,
              height: 100,
              fill: "#38bdf8",
              stroke: { color: "#f8fafc", width: 2 },
              opacity: 0.75,
              path: [
                { command: "move", points: [{ x: 10, y: 10 }] },
                { command: "cubic", points: [{ x: 40, y: 90 }, { x: 80, y: 10 }, { x: 110, y: 80 }] },
                { command: "close", points: [] },
              ],
              transform: { x: 40, y: 120 },
              start: 0,
              duration: 1,
            },
          ],
        },
      ],
    },
  };
  const pdfBuf = await compositionToVectorPdf(comp, 0, { width: 400, height: 300 });
  assert.ok(pdfBuf !== null);
  assert.equal(pdfBuf.subarray(0, 4).toString("ascii"), "%PDF");
  const parsed = await PDFDocument.load(pdfBuf);
  assert.equal(parsed.getPageCount(), 1);
});

test("story-bundler parses frame duration strings and story-script supports multi-mesh GLB", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-p3-story-"));
  try {
    const comp: Composition = {
      ...simpleComp(),
      fps: 30,
      duration: "30f",
      rootTimeline: {
        tracks: [{
          name: "t",
          kind: "visual",
          clips: [{ type: "solid", color: "#22c55e", start: "15f", duration: "15f" }],
        }],
      },
    };
    const bundle = await buildInteractiveStoryBundle(comp, {
      cacheDir: join(dir, "cache"),
      rootDir: dir,
      maxPreviewFrames: 2,
    });
    assert.equal(bundle.frameCount, 2);
    assert.match(bundle.html, /"startSec":0\.5,"endSec":1\b/);
    const script = buildStoryPlayerScript();
    assert.match(script, /OES_element_index_uint/);
    assert.match(script, /drawables\.forEach/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("renderSync accepts in-memory Composition and AirDocument and honors cacheDir and seed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cc-p3-sdk-"));
  try {
    const customCache = join(dir, "custom-cache");
    const out1 = join(dir, "comp-out.png");
    const r1 = await renderSync({
      input: simpleComp(),
      out: out1,
      format: "png",
      from: 0,
      to: 1,
      seed: 42,
      cacheDir: customCache,
      overwrite: true,
    });
    assert.equal(r1.outputPath, out1);
    assert.ok((await stat(out1)).size > 0);
    assert.ok((await stat(customCache)).isDirectory());

    const airDoc = compose({ name: "air-inmem", size: [128, 96], fps: 10, duration: 0.2 }, [
      solid("#6366f1").for(0.2),
      text("AIR SDK", { fontSize: 20, color: "#ffffff" }).for(0.2),
    ]);
    const out2 = join(dir, "air-out.png");
    const r2 = await renderSync({
      air: airDoc,
      output: out2,
      format: "png",
      from: 0,
      to: 1,
      cacheDir: customCache,
      overwrite: true,
    });
    assert.equal(r2.outputPath, out2);
    assert.ok((await stat(out2)).size > 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

