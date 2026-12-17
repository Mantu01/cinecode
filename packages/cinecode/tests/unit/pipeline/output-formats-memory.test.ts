import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Canvas } from "@napi-rs/canvas";
import { encodeGif, encodeApng } from "../../../dist/esm/formats/animated.js";
import { writeSpriteSheet } from "../../../dist/esm/formats/common.js";
import { PdfDocumentBuilder } from "../../../dist/esm/formats/pdf.js";
import { requireFfmpeg } from "../../helpers/helpers.ts";

async function withTemp(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-fmt-mem-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function magic(buf: Buffer, bytes: number[], offset = 0): boolean {
  return bytes.every((value, idx) => buf[offset + idx] === value);
}

function noiseFrames(count: number, size: number): Buffer[] {
  const canvas = new Canvas(size, size);
  const ctx = canvas.getContext("2d");
  const frames: Buffer[] = [];
  let seed = 0x9e3779b9;
  const next = (): number => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let value = seed;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return (value ^ (value >>> 14)) >>> 0;
  };
  for (let index = 0; index < count; index += 1) {
    const image = ctx.createImageData(size, size);
    for (let i = 0; i < size * size; i += 1) {
      const value = next();
      image.data[i * 4] = value & 0xff;
      image.data[i * 4 + 1] = (value >>> 8) & 0xff;
      image.data[i * 4 + 2] = (value >>> 16) & 0xff;
      image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    frames.push(canvas.toBuffer("image/png"));
  }
  return frames;
}

function rssMb(): number {
  return process.memoryUsage().rss / (1024 * 1024);
}

test("sprite sheet batches frames and writes sidecar metadata", async () => {
  await withTemp(async (dir) => {
    const frames = noiseFrames(6, 32);
    const atlas = join(dir, "sheet.png");
    const result = await writeSpriteSheet(frames, atlas, { frameCount: 6, columns: 3, overwrite: true });
    assert.equal(result.success, true, result.error);
    assert.equal(result.frames, 6);
    assert.equal(result.columns, 3);
    assert.equal(result.rows, 2);
    assert.equal(result.cellWidth, 32);
    assert.equal(result.width, 96);
    assert.equal(result.height, 64);
    const meta = JSON.parse(await readFile(result.metadataPath, "utf8")) as {
      width: number;
      height: number;
      frames: { index: number; x: number; y: number; w: number; h: number }[];
    };
    assert.equal(meta.width, 96);
    assert.equal(meta.height, 64);
    assert.deepEqual(meta.frames.map((f) => [f.index, f.x, f.y]), [[0, 0, 0], [1, 32, 0], [2, 64, 0], [3, 0, 32], [4, 32, 32], [5, 64, 32]]);
    assert.ok(magic(await readFile(atlas), [0x89, 0x50, 0x4e, 0x47]));
  });
});

test("long gif and apng encodes keep memory bounded", async (t) => {
  if (!requireFfmpeg(t)) return;
  const size = 320;
  const count = 24;
  const frames = noiseFrames(count, size);
  const inputMb = frames.reduce((total, frame) => total + frame.length, 0) / (1024 * 1024);
  assert.ok(inputMb > 3, `expected a meaningful payload, got ${inputMb.toFixed(1)}MB`);

  await withTemp(async (dir) => {
    const before = rssMb();
    const gif = join(dir, "long.gif");
    const gifResult = await encodeGif(frames, gif, { fps: 10, overwrite: true });
    assert.equal(gifResult.success, true, gifResult.error);
    assert.equal(gifResult.frames, count);
    const afterGif = rssMb();
    assert.ok(afterGif - before < 30, `gif grew rss by ${(afterGif - before).toFixed(1)}MB for ${inputMb.toFixed(1)}MB of frames`);

    const apng = join(dir, "long.apng");
    const apngResult = await encodeApng(frames, apng, { fps: 10, overwrite: true });
    assert.equal(apngResult.success, true, apngResult.error);
    assert.equal(apngResult.frames, count);
    const afterApng = rssMb();
    assert.ok(afterApng - afterGif < 30, `apng grew rss by ${(afterApng - afterGif).toFixed(1)}MB`);
  });
});

test("long pdf assembly keeps memory bounded and reports pages", async () => {
  const size = 256;
  const count = 40;
  const frames = noiseFrames(count, size);
  const inputMb = frames.reduce((total, frame) => total + frame.length, 0) / (1024 * 1024);
  assert.ok(inputMb > 4, `expected a meaningful payload, got ${inputMb.toFixed(1)}MB`);

  await withTemp(async (_dir) => {
    const before = rssMb();
    const builder = await PdfDocumentBuilder.create({ width: size, height: size, title: "long" });
    for (const frame of frames) await builder.addPngFrame(frame);
    const built = await builder.finish();
    assert.equal(built.pages, count);
    const grew = rssMb() - before;
    assert.ok(grew < 30, `pdf assembly grew rss by ${grew.toFixed(1)}MB`);
    assert.ok(built.buffer.length > 0);
  });
});
